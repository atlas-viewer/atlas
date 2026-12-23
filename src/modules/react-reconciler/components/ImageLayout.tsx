import React, { Children, cloneElement, isValidElement, useCallback } from 'react';
import { fitImage, layoutImages, needsImageSize, type ImageLayoutOptions } from '../../../image-layout';
import { loadImageResource } from '../../iiif/image-resource';
import { useImageResource } from '../hooks/use-image-resource';
import { AtlasImage, type AtlasImageProps } from './AtlasImage';

export type ImageLayoutProps = ImageLayoutOptions & { children: React.ReactNode; onError?: (error: Error) => void };

/** Lay out direct AtlasImage children in their original order, including asynchronously sized images. */
export function ImageLayout({ children, onError, ...options }: ImageLayoutProps) {
  const images = Children.toArray(children).map((child) => {
    if (!isValidElement<AtlasImageProps>(child) || child.type !== AtlasImage)
      throw new TypeError('ImageLayout expects AtlasImage children');
    return child;
  });
  // Keep discovery stable across layout edits and new React element identities.
  const urls = new Set(images.filter((child) => needsImageSize(child.props)).map((child) => child.props.src));
  const key = JSON.stringify([...urls]);
  const discover = useCallback(
    async (signal: AbortSignal) => {
      const sources: string[] = JSON.parse(key);
      return new Map(
        await Promise.all(sources.map(async (src) => [src, await loadImageResource(src, { signal })] as const))
      );
    },
    [key]
  );
  const resources = useImageResource(urls.size ? discover : undefined, onError);
  if (urls.size && !resources) return null;
  const sizes = images.map(({ props }) => {
    const { width, height, display } = fitImage(props, needsImageSize(props) ? resources?.get(props.src) : undefined);
    const scale = props.scale ?? 1;
    return { width: width * scale, height: height * scale, display };
  });
  const points = layoutImages(sizes, options);
  return (
    <>
      {images.map((child, index) =>
        cloneElement(child, {
          x: points[index].x + (child.props.x ?? 0),
          y: points[index].y + (child.props.y ?? 0),
          sourceWidth: sizes[index].display.width,
          sourceHeight: sizes[index].display.height,
        })
      )}
    </>
  );
}
