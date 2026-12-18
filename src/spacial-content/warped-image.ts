import { dna } from '../utility/precise-dna';
import type { Projection } from '../types';
import {
  buildWarpMesh,
  meshUnitsPerImagePixel,
  type WarpMeshTile,
  type WarpSourceTile,
  type WarpMeshOptions,
} from '../modules/maps/warped/mesh';
import type { WarpTransformationType, WarpTransformer } from '../modules/maps/warped/types';
import { TiledImage } from './tiled-image';

export type WarpedImageTile = WarpSourceTile & {
  url: string;
};

export type WarpedImageProps = {
  resourceMask?: WarpMeshOptions['resourceMask'];
  id?: string;
  /** Tiles of one level of the image. A plain image is a single tile covering the whole image. */
  tiles: WarpedImageTile[];
  /** Full resolution image size; control points and tile coordinates refer to it. */
  imageWidth: number;
  imageHeight: number;
  /** Full resolution pixels per tile pixel at this level (1 for the full resolution level). */
  scaleFactor?: number;
  transformer: WarpTransformer;
  /** Projection from lng/lat into the frame that contains this image (usually a MapObject). */
  lngLatToWorld: (lng: number, lat: number) => { x: number; y: number };
  transformationType?: WarpTransformationType | 'custom';
  /** Mesh cells along the longest image side. See `defaultWarpResolution`. */
  resolution?: number;
  format?: string;
};

function containsMaskPoint(mask: Float32Array, x: number, y: number): boolean {
  // Match the even-odd fill rule used for masks in the canvas renderer.
  let inside = false;
  for (let i = 0, j = mask.length - 2; i < mask.length; j = i, i += 2) {
    const x1 = mask[j];
    const y1 = mask[j + 1];
    const x2 = mask[i];
    const y2 = mask[i + 1];
    const cross = (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1);
    const tolerance = 1e-8;
    if (
      Math.abs(cross) <= tolerance * Math.hypot(x2 - x1, y2 - y1) &&
      x >= Math.min(x1, x2) - tolerance &&
      x <= Math.max(x1, x2) + tolerance &&
      y >= Math.min(y1, y2) - tolerance &&
      y <= Math.max(y1, y2) + tolerance
    ) {
      return true;
    }
    if (y1 > y !== y2 > y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) inside = !inside;
  }
  return inside;
}

function containsTilePoint(tile: WarpMeshTile, x: number, y: number): boolean {
  if (tile.destinationMask && !containsMaskPoint(tile.destinationMask, x, y)) return false;
  const { dst, src, indices, resourceMask } = tile;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 2;
    const b = indices[i + 1] * 2;
    const c = indices[i + 2] * 2;
    const abX = dst[b] - dst[a];
    const abY = dst[b + 1] - dst[a + 1];
    const acX = dst[c] - dst[a];
    const acY = dst[c + 1] - dst[a + 1];
    const det = abX * acY - abY * acX;
    if (!det) continue;

    const ax = x - dst[a];
    const ay = y - dst[a + 1];
    const u = (ax * acY - ay * acX) / det;
    const v = (abX * ay - abY * ax) / det;
    if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) continue;
    if (!resourceMask) return true;

    // Map the hit back into the same source triangle before checking the texture-space mask.
    const sourceX = src[a] + u * (src[b] - src[a]) + v * (src[c] - src[a]);
    const sourceY = src[a + 1] + u * (src[b + 1] - src[a + 1]) + v * (src[c + 1] - src[a + 1]);
    if (containsMaskPoint(resourceMask, sourceX, sourceY)) return true;
  }
  return false;
}

/**
 * An image (single or tiled) drawn through a georeferencing transformation, rather than as
 * axis-aligned rectangles.
 *
 * It is a `TiledImage` for everything that selects and loads tiles. The canvas renderer draws each
 * tile as a textured triangle mesh (see `getWarpTile`); the WebGL fast path ignores warped images
 * so they are drawn by the canvas renderer in the WebGL preset.
 */
export class WarpedImage extends TiledImage {
  readonly isWarped = true;
  readonly compositeOpacity = true;
  readonly sourceTiles: WarpedImageTile[];
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly levelScale: number;
  mesh: WarpMeshTile[];
  private meshResolution?: number;
  private meshType?: WarpTransformationType | 'custom';
  private currentTransformer: WarpTransformer;
  private currentProjection: WarpedImageProps['lngLatToWorld'];
  private resourceMask?: WarpedImageProps['resourceMask'];

  constructor(props: WarpedImageProps) {
    const levelScale = props.scaleFactor || 1;
    const mesh = buildWarpMesh({
      resourceMask: props.resourceMask,
      tiles: props.tiles,
      imageWidth: props.imageWidth,
      imageHeight: props.imageHeight,
      transformer: props.transformer,
      lngLatToWorld: props.lngLatToWorld,
      type: props.transformationType,
      resolution: props.resolution,
    });
    const unitsPerImagePixel = meshUnitsPerImagePixel(mesh, props.tiles) || 1;
    const scaleFactor = levelScale * unitsPerImagePixel;

    const pixelPoints: number[] = [];
    const worldPoints: number[] = [];
    props.tiles.forEach((tile, index) => {
      const w = tile.pixelWidth ?? tile.x2 - tile.x1;
      const h = tile.pixelHeight ?? tile.y2 - tile.y1;
      const x = tile.x1 / levelScale;
      const y = tile.y1 / levelScale;
      pixelPoints.push(1, x, y, x + w, y + h);
      const bounds = mesh[index].bounds;
      const visible = mesh[index].indices.length > 0;
      worldPoints.push(visible ? 1 : 0, bounds.x1, bounds.y1, bounds.x2, bounds.y2);
    });

    super({
      id: props.id || `warped-${props.tiles[0]?.url || 'image'}`,
      url: 'warped://image',
      scaleFactor,
      points: dna(pixelPoints.length ? pixelPoints : [0, 0, 0, 0, 0]),
      displayPoints: dna(worldPoints.length ? worldPoints : [0, 0, 0, 0, 0]),
      tileWidth: Math.max(1, ...props.tiles.map((tile) => tile.pixelWidth ?? tile.x2 - tile.x1)),
      tileHeight: Math.max(1, ...props.tiles.map((tile) => tile.pixelHeight ?? tile.y2 - tile.y1)),
      width: props.imageWidth * unitsPerImagePixel,
      height: props.imageHeight * unitsPerImagePixel,
      columns: props.tiles.length,
      rows: 1,
      format: props.format || 'jpg',
      version3: false,
    });

    this.sourceTiles = props.tiles;
    this.imageWidth = props.imageWidth;
    this.imageHeight = props.imageHeight;
    this.levelScale = levelScale;
    this.mesh = mesh;
    this.meshResolution = props.resolution;
    this.meshType = props.transformationType;
    this.currentTransformer = props.transformer;
    this.currentProjection = props.lngLatToWorld;
    this.resourceMask = props.resourceMask;
  }

  getImageUrl(index: number): string {
    return this.sourceTiles[index]?.url || '';
  }

  getWarpTile(index: number): WarpMeshTile | undefined {
    return this.mesh[index];
  }

  private cachedBounds?: { points: TiledImage['points']; revision: number; rect?: Projection };

  /** Conservative bounds of visible tiles in the image's containing frame. */
  getWarpBounds(): Projection | undefined {
    const points = this.crop ?? this.points;
    const cached = this.cachedBounds;
    if (cached && cached.points === points && cached.revision === this.__revision) return cached.rect;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < points.length; i += 5) {
      if (!points[i] || points[i + 1] >= points[i + 3] || points[i + 2] >= points[i + 4]) continue;
      left = Math.min(left, points[i + 1]);
      top = Math.min(top, points[i + 2]);
      right = Math.max(right, points[i + 3]);
      bottom = Math.max(bottom, points[i + 4]);
    }
    const rect =
      left < right && top < bottom
        ? Object.freeze({ x: left, y: top, width: right - left, height: bottom - top })
        : undefined;
    this.cachedBounds = { points, revision: this.__revision, rect };
    return rect;
  }

  /** Hit-test the mesh in its containing frame, including the source resource mask. */
  containsWarpPoint(x: number, y: number): boolean {
    if (this.style.opacity <= 0) return false;
    const points = this.crop ?? this.points;
    for (let index = 0; index < this.mesh.length; index++) {
      const i = index * 5;
      const width = points[i + 3] - points[i + 1];
      const height = points[i + 4] - points[i + 2];
      const dx = x - points[i + 1];
      const dy = y - points[i + 2];
      if (!points[i] || width <= 0 || height <= 0 || dx < 0 || dy < 0 || dx > width || dy > height) continue;

      const tile = this.mesh[index];
      const localX = dx * ((tile.bounds.x2 - tile.bounds.x1) / width);
      const localY = dy * ((tile.bounds.y2 - tile.bounds.y1) / height);
      if (containsTilePoint(tile, localX, localY)) return true;
    }
    return false;
  }

  /**
   * Re-fit the mesh in place, e.g. after control points changed. Tile images stay loaded.
   */
  setTransform(config: {
    transformer: WarpTransformer;
    lngLatToWorld: (lng: number, lat: number) => { x: number; y: number };
    transformationType?: WarpTransformationType | 'custom';
    resolution?: number;
    resourceMask?: WarpedImageProps['resourceMask'];
  }) {
    const resourceMask = 'resourceMask' in config ? config.resourceMask : this.resourceMask;
    const resolution = 'resolution' in config ? config.resolution : this.meshResolution;
    const type = config.transformationType ?? this.meshType;
    const mesh = buildWarpMesh({
      resourceMask,
      tiles: this.sourceTiles,
      imageWidth: this.imageWidth,
      imageHeight: this.imageHeight,
      transformer: config.transformer,
      lngLatToWorld: config.lngLatToWorld,
      type,
      resolution,
    });

    this.resourceMask = resourceMask;
    this.meshResolution = resolution;
    this.meshType = type;
    this.currentTransformer = config.transformer;
    this.currentProjection = config.lngLatToWorld;
    this.mesh = mesh;

    this.mesh.forEach((tile, index) => {
      const n = index * 5;
      this.points[n] = tile.indices.length > 0 ? 1 : 0;
      this.points[n + 1] = tile.bounds.x1;
      this.points[n + 2] = tile.bounds.y1;
      this.points[n + 3] = tile.bounds.x2;
      this.points[n + 4] = tile.bounds.y2;
    });

    const units = meshUnitsPerImagePixel(this.mesh, this.sourceTiles) || 1;
    this.display.scale = this.levelScale * units;
    this.display.width = this.imageWidth / this.levelScale;
    this.display.height = this.imageHeight / this.levelScale;
    this.__parent?.sortByScales();
    this.__revision++;
    const owner = this.__owner.value;
    if (owner?.isContainer && 'invalidateGeometry' in owner && typeof owner.invalidateGeometry === 'function') {
      owner.invalidateGeometry();
    } else owner?.invalidatePaint();
  }

  update({opacity}:{opacity:number}) {
    if(!Number.isFinite(opacity))throw new RangeError('Opacity must be finite');
    this.style.opacity=Math.max(0,Math.min(1,opacity));
    this.__revision++;
    this.__owner.value?.invalidatePaint();
  }

  applyProps(props: any) {
    super.applyProps(props);
    if (!props || !props.transformer || !props.lngLatToWorld) {
      return;
    }
    const resolutionChanged = props.resolution !== this.meshResolution;
    if (
      props.transformer !== this.currentTransformer ||
      props.lngLatToWorld !== this.currentProjection ||
      props.resourceMask !== this.resourceMask ||
      resolutionChanged ||
      props.transformationType !== this.meshType
    ) {
      this.setTransform({
        transformer: props.transformer,
        lngLatToWorld: props.lngLatToWorld,
        transformationType: props.transformationType,
        resolution: props.resolution,
        resourceMask: props.resourceMask,
      });
    }
  }
}

export function isWarpedImage(value: unknown): value is TiledImage & {
  compositeOpacity?: boolean;
  getWarpTile(index: number): WarpMeshTile | undefined;
} {
  return !!value && (value as WarpedImage).isWarped === true;
}
