import React, { useCallback } from 'react';
import { loadImageResource } from '../../iiif/image-resource';
import { fitImage, needsImageSize, type ImageFitOptions } from '../../../image-layout';
import { useImageResource } from '../hooks/use-image-resource';

export type AtlasImageProps = ImageFitOptions & {
  src: string;
  x?: number;
  y?: number;
  rotation?: number;
  scale?: number;
  children?: React.ReactNode;
  onError?: (error: Error) => void;
};

/** Omit both dimensions for natural size, or one to preserve aspect ratio. */
export function AtlasImage(props: AtlasImageProps) {
  const { src, x = 0, y = 0, rotation = 0, scale = 1, children, onError } = props;
  const request = useCallback((signal: AbortSignal) => loadImageResource(src, { signal }), [src]);
  const discover = needsImageSize(props);
  const image = useImageResource(discover ? request : undefined, onError);
  if (discover && !image) return null;
  const { width, height, ...geometry } = fitImage(props, image);
  return (
    <world-object x={x} y={y} width={width} height={height} rotation={rotation} scale={scale}>
      <world-image key={src} uri={src} {...geometry} />
      {children}
    </world-object>
  );
}
