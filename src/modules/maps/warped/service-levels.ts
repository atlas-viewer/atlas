import { TiledImage } from '../../../spacial-content/tiled-image';
import type { WarpedImageTile } from '../../../spacial-content/warped-image';

export type MapWarpedImageService = {
  /** Image service id (without `/info.json`). */
  id: string;
  width: number;
  height: number;
  tiles?: Array<{ width: number; height?: number; scaleFactors: number[] }>;
  /** IIIF Image API 3 services use `w,h` sizes in tile requests. */
  version3?: boolean;
  format?: string;
};

export type Level = {
  key: string;
  scaleFactor: number;
  tiles: WarpedImageTile[];
};

export function buildServiceLevels(service: MapWarpedImageService): Level[] {
  const levels: Level[] = [];
  const tiles = service.tiles || [];
  for (const tile of tiles) {
    if (
      !Array.isArray(tile.scaleFactors) ||
      ![tile.width, tile.height ?? tile.width, ...tile.scaleFactors].every((n) => Number.isFinite(n) && n > 0)
    )
      throw new Error('Invalid IIIF tile dimensions or scale factors');
  }
  const tileCount = tiles.reduce(
    (sum, tile) =>
      sum +
      (tile.scaleFactors || []).reduce(
        (n, scale) =>
          n +
          Math.ceil(service.width / (tile.width * scale)) *
            Math.ceil(service.height / ((tile.height ?? tile.width) * scale)),
        0
      ),
    0
  );
  if (!Number.isFinite(tileCount) || tileCount > 30000)
    throw new Error('Warped image services support at most 30,000 tile meshes');
  for (const tile of tiles) {
    for (const scaleFactor of tile.scaleFactors || []) {
      const tiled = TiledImage.fromTile(
        service.id,
        { width: service.width, height: service.height },
        tile,
        scaleFactor,
        undefined,
        service.format,
        undefined,
        service.version3
      );
      const count = tiled.columns * tiled.rows;
      const levelTiles: WarpedImageTile[] = [];
      for (let i = 0; i < count; i++) {
        // Large TiledImages allocate only visible windows; descriptors must not read their buffers.
        const x1 = (i % tiled.columns) * tiled.tileWidth * scaleFactor;
        const y1 = Math.floor(i / tiled.columns) * tiled.tileHeight * scaleFactor;
        const x2 = Math.min(service.width, x1 + tiled.tileWidth * scaleFactor);
        const y2 = Math.min(service.height, y1 + tiled.tileHeight * scaleFactor);
        levelTiles.push({
          x1,
          y1,
          x2,
          y2,
          pixelWidth: Math.ceil((x2 - x1) / scaleFactor),
          pixelHeight: Math.ceil((y2 - y1) / scaleFactor),
          url: tiled.getImageUrl(i),
        });
      }
      levels.push({
        key: `${tile.width}x${tile.height || tile.width}-${scaleFactor}`,
        scaleFactor,
        tiles: levelTiles,
      });
    }
  }
  return levels;
}
