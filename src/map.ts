import { atlas, type AtlasOptions, type AtlasViewer } from './atlas';
import { World } from './world';
import type { Paintable } from './world-objects/paint';

import { WorldObject } from './world-objects/world-object';
import { MapTilePyramid, type MapTilePyramidProps } from './spacial-content/map-tile-pyramid';
import type { MapBounds, MapGeoJSONInput, MapTileSource } from './modules/maps/types';
import { createFittedMapProjection } from './modules/maps/projection';
import { createMapCamera, formatMapDistance, type MapCamera } from './modules/maps/map-camera';
import { DEFAULT_OSM_TILE_TEMPLATE, OSM_ATTRIBUTION } from './modules/maps/tile-source';
import { positionHost } from './modules/shared/positioned-host';
import { populateGeoJSON, type GeoJSONLayerOptions } from './modules/maps/geojson-layer';
import { createServiceImage, type WarpedImageOptions } from './modules/maps/warped/service-image';
import { loadIIIFImageResource } from './modules/iiif/image-resource';

export * from './modules/maps';
export { projectMapGeoJSON } from './modules/maps/project-geojson';
export type { GeoJSONLayerOptions, WarpedImageOptions };
export type { MapWarpedImageService } from './modules/maps/warped/service-levels';

// The scene renderer and hit tester support nested world objects, as used by MapTileLayer.
// The legacy Paintable union still only declares leaf nodes.
function nested(node: WorldObject) {
  return node as unknown as Paintable;
}

type TileOptions = Omit<MapTilePyramidProps, 'id' | 'bounds' | 'worldWidth' | 'worldHeight'>;
export type MapOptions = {
  bounds: MapBounds;
  /** Map frame in world units, independent of the viewer's CSS dimensions. */
  width?: number;
  height?: number;
  preserveAspectRatio?: boolean;
  tiles?: false | MapTileSource | TileOptions;
  attribution?: boolean | string | { text: string; href?: string };
  scaleBar?: boolean;
};
export type CreateMapOptions = MapOptions & { viewerOptions?: Omit<AtlasOptions, 'world'> };
export type RemoteWarpedImageOptions = Omit<WarpedImageOptions, 'service'> & {
  service: string;
  signal?: AbortSignal;
  timeout?: number;
};

function prepare(options: MapOptions) {
  const { bounds, width = 10000, height = width, preserveAspectRatio } = options;
  const { projection, mapRect } = createFittedMapProjection({ bounds, width, height, preserveAspectRatio });
  const frame = { x: 0, y: 0, width, height };
  const object = WorldObject.createWithProps({ id: 'map', ...frame });
  const settings = typeof options.tiles === 'object' ? options.tiles : { tileSource: options.tiles || undefined };
  const source = settings.tileSource ?? settings.tileUrlTemplate ?? DEFAULT_OSM_TILE_TEMPLATE;
  let tiles: MapTilePyramid | undefined;
  if (options.tiles !== false) {
    tiles = new MapTilePyramid({
      ...settings,
      id: 'map-tiles',
      bounds,
      worldWidth: mapRect.width,
      worldHeight: mapRect.height,
      tileSource: source,
    });
    const base = WorldObject.createWithProps({ id: 'map-base', ...mapRect });
    base.appendChild(tiles);
    object.appendChild(nested(base));
  }
  const attribution = options.attribution ?? (!!tiles && source === DEFAULT_OSM_TILE_TEMPLATE);
  return { projection, mapRect, frame, object, tiles, attribution };
}

function controls(viewer: AtlasViewer, camera: MapCamera, attribution: MapOptions['attribution'], scaleBar?: boolean) {
  const host = viewer.canvas.parentElement;
  if (!host || (!attribution && !scaleBar)) return () => {};
  const release = positionHost(host);
  const doc = host.ownerDocument;
  const footer = doc.createElement('div');
  footer.className = 'atlas-map-controls';
  footer.style.cssText =
    'position:absolute;inset:auto 0 0;display:flex;align-items:end;pointer-events:none;font:12px sans-serif;color:#222';
  let unsubscribe: (() => void) | undefined;
  if (scaleBar) {
    const scale = doc.createElement('span');
    scale.className = 'atlas-map-scale';
    scale.style.cssText =
      'text-align:center;background:#fffd;border:solid currentColor;border-width:0 1px 2px;box-sizing:border-box';
    const update = () => {
      const measurement = camera.scaleBar();
      scale.hidden = !measurement;
      if (measurement) {
        scale.style.width = measurement.width + 'px';
        scale.textContent = formatMapDistance(measurement.metres);
      }
    };
    update();
    unsubscribe = camera.subscribe(update);
    footer.appendChild(scale);
  }
  if (attribution) {
    const credit =
      attribution === true ? OSM_ATTRIBUTION : typeof attribution === 'string' ? { text: attribution } : attribution;
    const element = doc.createElement(credit.href ? 'a' : 'span');
    if (credit.href) element.setAttribute('href', credit.href);
    element.textContent = credit.text;
    element.style.cssText = 'margin-left:auto;padding:3px;background:#fffd;pointer-events:auto';
    footer.appendChild(element);
  }
  host.appendChild(footer);
  return () => {
    unsubscribe?.();
    footer.remove();
    release();
  };
}

function connect(viewer: AtlasViewer, scene: ReturnType<typeof prepare>, options: MapOptions) {
  const { projection, mapRect, frame, object, tiles, attribution } = scene;
  const camera = createMapCamera(viewer.camera, projection);
  const cleanup = controls(viewer, camera, attribution, options.scaleBar);
  const lifetime = new AbortController();
  const layers = new Set<() => void>();
  const destroy = viewer.onDestroy(() => {
    lifetime.abort();
    cleanup();
    for (const remove of layers) remove();
    viewer.world.removeChild(object);
  });

  function mount(node: WorldObject, visible = true, release?: () => void) {
    const slot = WorldObject.createWithProps({ ...frame, id: node.id + '-slot' });
    object.appendChild(nested(slot));
    if (visible) slot.appendChild(nested(node));
    viewer.invalidate();
    function remove() {
      if (!layers.delete(remove)) return;
      release?.();
      object.removeChild(nested(slot));
      viewer.invalidate();
    }
    layers.add(remove);
    return {
      object: node,
      get visible() {
        return visible && layers.has(remove);
      },
      setVisible(next: boolean) {
        if (!layers.has(remove) || visible === next) return;
        visible = next;
        if (next) slot.appendChild(nested(node));
        else slot.removeChild(nested(node));
        viewer.invalidate();
      },
      destroy: remove,
    };
  }

  function addGeoJSON(data: MapGeoJSONInput, options: GeoJSONLayerOptions = {}) {
    lifetime.signal.throwIfAborted();
    const node = WorldObject.createWithProps({ ...frame, id: options.id ?? 'geojson' });
    const release = populateGeoJSON(viewer.runtime, node, projection, frame, data, options);
    return mount(node, options.visible, release);
  }

  function addService(options: WarpedImageOptions) {
    lifetime.signal.throwIfAborted();
    const { composite, opacity } = createServiceImage(options, projection, frame.width, frame.height);
    const node = WorldObject.createWithProps({ ...frame, id: composite.id });
    node.appendChild(composite);
    return Object.assign(mount(node, options.visible), {
      composite,
      setOpacity(value: number) {
        opacity(value);
        viewer.invalidate();
      },
    });
  }

  function addWarpedImage(options: WarpedImageOptions): ReturnType<typeof addService>;
  function addWarpedImage(options: RemoteWarpedImageOptions): Promise<ReturnType<typeof addService>>;
  function addWarpedImage(options: WarpedImageOptions | RemoteWarpedImageOptions) {
    const { service, ...rest } = options;
    if (typeof service !== 'string') return addService({ ...rest, service });
    const { signal: external, timeout } = options as RemoteWarpedImageOptions;
    const signal = external ? AbortSignal.any([external, lifetime.signal]) : lifetime.signal;
    return loadIIIFImageResource(service, { signal, timeout, baseUrl: viewer.canvas.ownerDocument.baseURI }).then(
      (resource) => {
        signal.throwIfAborted();
        return addService({ ...rest, service: resource.service! });
      }
    );
  }
  return { viewer, camera, projection, mapRect, object, tiles, addGeoJSON, addWarpedImage, destroy };
}

/** Attach a map to an existing scene. Destroying the map leaves the viewer intact. */
export function addMap(viewer: AtlasViewer, options: MapOptions) {
  if (viewer.runtime.isDisposed) throw new Error('Viewer is disposed');
  const scene = prepare(options);
  viewer.world.appendChild(scene.object);
  return connect(viewer, scene, options);
}

/** Create a viewer fitted to a map. The returned map owns the viewer. */
export function createMap(element: HTMLElement, options: CreateMapOptions) {
  const scene = prepare(options);
  const world = new World();
  world.appendChild(scene.object);
  const viewer = atlas(element, { ...options.viewerOptions, world });
  try {
    return { ...connect(viewer, scene, options), destroy: viewer.destroy };
  } catch (error) {
    viewer.destroy();
    throw error;
  }
}
