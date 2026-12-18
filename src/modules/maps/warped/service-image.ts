import type { ImageService } from '@iiif/presentation-3';
import { CompositeResource, type CompositeResourceProps } from '../../../spacial-content/composite-resource';
import { WarpedImage } from '../../../spacial-content/warped-image';
import type { MapProjection } from '../types';
import { buildServiceLevels, type MapWarpedImageService } from './service-levels';
import { createWarpTransformer } from './transformer';
import type { WarpControlPoint, WarpTransformationType } from './types';
import type { WarpMeshOptions } from './mesh';

export type WarpedImageOptions = {
  id?: string;
  service: MapWarpedImageService | ImageService;
  controlPoints: readonly WarpControlPoint[];
  resourceMask?: WarpMeshOptions['resourceMask'];
  transformationType?: WarpTransformationType;
  resolution?: number;
  opacity?: number;
  visible?: boolean;
  renderOptions?: CompositeResourceProps;
};

export function createServiceImage(
  options: WarpedImageOptions,
  projection: MapProjection,
  width: number,
  height: number
) {
  const { service, controlPoints, transformationType, resourceMask, resolution } = options;
  const { width: imageWidth, height: imageHeight } = service;
  const metadata = service as ImageService;
  const id = service.id ?? metadata['@id'];
  if (!id || !imageWidth || !imageHeight || ![imageWidth, imageHeight].every((n) => Number.isFinite(n) && n > 0))
    throw new Error('Warped images require an image service id and positive dimensions');
  const version3 =
    ('version3' in service && service.version3) ||
    metadata.type === 'ImageService3' ||
    !!metadata['@context']?.includes('http://iiif.io/api/image/3/context.json');
  const format = ('format' in service ? service.format : undefined) ?? 'jpg';
  const base = id.replace(/\/(?:info\.json)?$/, '');
  const levels = buildServiceLevels({
    id: base,
    width: imageWidth,
    height: imageHeight,
    tiles: service.tiles,
    version3,
    format,
  });
  if (!levels.length) {
    const sizes = metadata.sizes?.length ? metadata.sizes : [undefined];
    for (const size of sizes) {
      const pixelWidth = size?.width ?? imageWidth,
        pixelHeight = size?.height ?? imageHeight;
      const parameter = size
        ? version3
          ? pixelWidth + ',' + pixelHeight
          : pixelWidth + ','
        : version3
        ? 'max'
        : 'full';
      levels.push({
        key: parameter,
        scaleFactor: imageWidth / pixelWidth,
        tiles: [
          {
            x1: 0,
            y1: 0,
            x2: imageWidth,
            y2: imageHeight,
            pixelWidth,
            pixelHeight,
            url: base + '/full/' + parameter + '/0/default.' + format,
          },
        ],
      });
    }
  }
  const transformer = createWarpTransformer([...controlPoints], transformationType);
  const images = levels.map(
    (level) =>
      new WarpedImage({
        id: (options.id ?? base) + '-' + level.key,
        tiles: level.tiles,
        scaleFactor: level.scaleFactor,
        imageWidth,
        imageHeight,
        resourceMask,
        resolution,
        transformer,
        transformationType: transformer.type,
        lngLatToWorld: projection.lngLatToWorld,
      })
  );
  const composite = new CompositeResource({
    id: options.id ?? base,
    width,
    height,
    images,
    renderOptions: { minScaleGap: 0, ...options.renderOptions },
  });
  function opacity(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new RangeError('Opacity must be between 0 and 1');
    for (const image of images) image.style.opacity = value;
  }
  opacity(options.opacity ?? 1);
  return { composite, opacity };
}
