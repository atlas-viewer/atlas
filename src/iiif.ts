export { planImageLevels } from './modules/iiif/image-levels';
export * from './modules/iiif/standalone';
export * from './modules/iiif/shared';
export * from './modules/iiif/preload';
export * from './modules/iiif/image-resource';

// Manifest helpers require the optional @iiif/helpers peer only when called.
import type { GetTile } from './modules/iiif/shared';
type ResourceReference = { id: string; type: string };
type NormalizedResource = ResourceReference & { items: readonly ResourceReference[] };

export async function getTileFromCanvas(
  canvas: NormalizedResource & { width: number; height: number },
  thumbnailSize?: number
): Promise<GetTile[]> {
  const helpers = await import('./modules/iiif/get-tiles');
  return helpers.getTileFromCanvas(canvas as Parameters<typeof helpers.getTileFromCanvas>[0], thumbnailSize);
}
export async function getTilesFromManifest(manifest: NormalizedResource): Promise<GetTile[]> {
  const helpers = await import('./modules/iiif/get-tiles');
  return helpers.getTilesFromManifest(manifest as Parameters<typeof helpers.getTilesFromManifest>[0]);
}
export async function getTiles(manifestId: string): Promise<GetTile[]> {
  return (await import('./modules/iiif/get-tiles')).getTiles(manifestId);
}
