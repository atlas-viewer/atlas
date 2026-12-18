import React, { useCallback } from 'react';
import type { ImageService as Service } from '@iiif/presentation-3';
import { TileSet } from './TileSet';
import { getTileFromImageService } from '../../iiif/get-tiles';
import { loadIIIFImageResource } from '../../iiif/image-resource';
import { CompositeResource, type CompositeResourceProps } from '../../../spacial-content/composite-resource';
import { SingleImage } from '../../../spacial-content/single-image';
import { useImageResource } from '../hooks/use-image-resource';
import { AtlasImage, type AtlasImageProps } from './AtlasImage';

export type ImageServiceProps = Omit<
  AtlasImageProps,
  'src' | 'fit' | 'position' | 'sourceWidth' | 'sourceHeight' | 'crop'
> &
  ({ id: string; service?: never } | { service: Service; id?: never }) & {
    /** Maximum metadata wait in milliseconds. */
    timeout?: number;
    /** URL of a plain image to use if discovery fails. */
    fallback?: string;
    /** Full size of the source when the fallback URL is a reduced preview. */
    fallbackSourceSize?: { width: number; height: number };
    crop?: import('../../../types').Projection;
    enableSizes?: boolean;
    enableThumbnail?: boolean;
    renderOptions?: CompositeResourceProps;
  };

export function ImageService(props: ImageServiceProps) {
  const {
    id,
    service,
    width,
    height,
    timeout,
    fallback,
    onError,
    crop,
    children,
    x = 0,
    y = 0,
    scale = 1,
    rotation = 0,
    renderOptions,
  } = props;
  // Preserve the existing vault-backed loader for explicitly sized URLs.
  const legacy =
    id !== undefined && width !== undefined && height !== undefined && timeout === undefined && fallback === undefined;
  const getTiles = useCallback(() => getTileFromImageService(id!, width!, height!), [id, width, height]);
  const discover = useCallback(
    (signal: AbortSignal) => loadIIIFImageResource(service ?? id!, { signal, timeout, fallback }),
    [service, id, timeout, fallback]
  );
  const tiles = useImageResource(legacy ? getTiles : undefined, onError);
  const image = useImageResource(legacy ? undefined : discover, onError);
  if (!legacy && !image) return null;

  const placement = { x, y, scale, rotation };
  const w = crop?.width ?? width ?? (height === undefined ? image!.width : (height * image!.width) / image!.height);
  const h = crop?.height ?? height ?? (width === undefined ? image!.height : (width * image!.height) / image!.width);
  if (image?.content instanceof SingleImage) {
    // Express the crop in preview pixels. Independent ratios allow for rounding
    // when the server generates a thumbnail with an odd aspect ratio.
    const original = props.fallbackSourceSize ?? service;
    const sx = image.width / (original?.width || image.width);
    const sy = image.height / (original?.height || image.height);
    const previewCrop = crop && {
      x: crop.x * sx,
      y: crop.y * sy,
      width: crop.width * sx,
      height: crop.height * sy,
    };
    return (
      <AtlasImage
        {...placement}
        src={image.content.uri}
        width={w}
        height={h}
        sourceWidth={image.width}
        sourceHeight={image.height}
        crop={previewCrop}
      >
        {children}
      </AtlasImage>
    );
  }
  // Only rebuild tile layers when the JSX-specific crop or extra sizes are needed.
  const tileSet =
    tiles ??
    ((crop || props.enableSizes) && image?.service
      ? {
          id: image.content.id,
          width: image.width,
          height: image.height,
          imageService: image.service,
        }
      : undefined);
  return (
    <world-object {...placement} width={w} height={h}>
      {tileSet ? (
        <TileSet
          tiles={tileSet}
          width={w}
          height={h}
          crop={crop}
          enableSizes={props.enableSizes}
          enableThumbnail={props.enableThumbnail}
          renderOptions={renderOptions}
        />
      ) : image?.content instanceof CompositeResource ? (
        <world-object width={image.width} height={image.height} scale={w / image.width}>
          <composite-image
            key={image.content.id}
            id={image.content.id}
            width={image.width}
            height={image.height}
            images={image.content.allImages}
            renderOptions={renderOptions}
          />
        </world-object>
      ) : null}
      {children}
    </world-object>
  );
}
