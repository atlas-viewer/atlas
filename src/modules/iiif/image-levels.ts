import { createImageServiceRequest, imageServiceRequestToString } from '@atlas-viewer/iiif-image-api';
import type { ImageService } from '@iiif/presentation-3';

type LevelOptions = { format?: string; includeSizes?: boolean };

/** Plan advertised levels without fetching pixels. Fixed sizes are the fallback for non-tiled services. */
export function planImageLevels(service: ImageService, options: LevelOptions = {}) {
  return planLevels(service, options, false);
}

// Legacy JSX accepts partially populated service records. A malformed level
// must not take down sibling images in the same React tree.
export function planTileSetLevels(service: ImageService, options: LevelOptions) {
  return planLevels(service, options, true);
}

function planLevels(
  service: ImageService,
  { format = 'jpg', includeSizes = false }: LevelOptions,
  skipInvalid: boolean
) {
  const id = service.id || service['@id'];
  if (!id) throw new Error('IIIF image service requires an id');
  const base = id.replace(/\/(?:info\.json)?$/, '');
  const contexts = Array.isArray(service['@context']) ? service['@context'] : [service['@context']];
  const version3 = service.type === 'ImageService3' || contexts.includes('http://iiif.io/api/image/3/context.json');
  const tiles = (skipInvalid && !Array.isArray(service.tiles) ? [] : service.tiles ?? []).flatMap((tile) => {
    if (
      !tile ||
      !Number.isFinite(tile.width) ||
      tile.width <= 0 ||
      (tile.height !== undefined && (!Number.isFinite(tile.height) || tile.height <= 0)) ||
      !Array.isArray(tile.scaleFactors)
    ) {
      if (skipInvalid) return [];
      throw new Error('Invalid IIIF tile dimensions or scale factors');
    }
    return tile.scaleFactors.flatMap((factor) => {
      if (!Number.isFinite(factor) || factor <= 0) {
        if (skipInvalid) return [];
        throw new Error('Invalid IIIF tile scale factor');
      }
      return { tile, factor };
    });
  });
  const availableSizes = skipInvalid && !Array.isArray(service.sizes) ? [] : service.sizes ?? [];
  const sizes = (includeSizes || !tiles.length ? availableSizes : []).flatMap((display) => {
    if (
      !display ||
      !Number.isFinite(display.width) ||
      !Number.isFinite(display.height) ||
      display.width <= 0 ||
      display.height <= 0
    ) {
      if (skipInvalid) return [];
      throw new Error('Invalid IIIF image size');
    }
    const parameter = version3 ? `${display.width},${display.height}` : `${display.width},`;
    return { display, uri: `${base}/full/${parameter}/0/default.${format}` };
  });
  let fallback: string | undefined;
  if (!tiles.length && !sizes.length) {
    const request = createImageServiceRequest({ ...service, id: base });
    if (request.type !== 'image') throw new Error('Could not construct an IIIF image request');
    request.format = format;
    fallback = imageServiceRequestToString(request, service);
  }
  return { base, version3, tiles, sizes, fallback };
}
