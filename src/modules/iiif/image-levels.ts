import { createImageServiceRequest, imageServiceRequestToString } from '@atlas-viewer/iiif-image-api';
import type { ImageService } from '@iiif/presentation-3';

/** Plan advertised levels without fetching pixels. Fixed sizes are the fallback for non-tiled services. */
export function planImageLevels(service: ImageService, { format = 'jpg', includeSizes = false } = {}) {
  const id = service.id || service['@id'];
  if (!id) throw new Error('IIIF image service requires an id');
  const base = id.replace(/\/(?:info\.json)?$/, '');
  const contexts = Array.isArray(service['@context']) ? service['@context'] : [service['@context']];
  const version3 = service.type === 'ImageService3' || contexts.includes('http://iiif.io/api/image/3/context.json');
  const tiles = (service.tiles ?? []).flatMap((tile) => {
    if (
      !Number.isFinite(tile.width) ||
      tile.width <= 0 ||
      (tile.height !== undefined && (!Number.isFinite(tile.height) || tile.height <= 0)) ||
      !Array.isArray(tile.scaleFactors)
    )
      throw new Error('Invalid IIIF tile dimensions or scale factors');
    return tile.scaleFactors.map((factor) => {
      if (!Number.isFinite(factor) || factor <= 0) throw new Error('Invalid IIIF tile scale factor');
      return { tile, factor };
    });
  });
  const sizes = (includeSizes || !tiles.length ? service.sizes ?? [] : []).map((display) => {
    if (
      !Number.isFinite(display.width) ||
      !Number.isFinite(display.height) ||
      display.width <= 0 ||
      display.height <= 0
    )
      throw new Error('Invalid IIIF image size');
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
