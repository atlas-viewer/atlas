import type { AtlasCamera, CameraFitOptions, CameraTour, TourOptions } from '../../viewport-camera';
import type { GeoJSONLineString, LngLatPoint, MapBounds, MapGeoJSONInput, MapProjection, WorldPoint } from './types';

/** Mean spherical distance along the shortest arc, in metres. */
export function distanceMetres(a: LngLatPoint, b: LngLatPoint) {
  const radians = Math.PI / 180;
  const dLat = (b.lat - a.lat) * radians;
  const dLng = (b.lng - a.lng) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export type MapCamera = ReturnType<typeof createMapCamera>;
export type MapFocusOptions = CameraFitOptions & { spanMetres?: number };

export function formatMapDistance(metres: number) {
  return metres >= 1000 ? `${metres / 1000} km` : `${Number(metres.toPrecision(8))} m`;
}

function visit(input: MapGeoJSONInput, include: (pair: [number, number]) => void) {
  switch (input.type) {
    case 'FeatureCollection':
      return input.features.forEach((item) => visit(item, include));
    case 'Feature':
      if (input.geometry) visit(input.geometry, include);
      return;
    case 'GeometryCollection':
      return input.geometries.forEach((item) => visit(item, include));
    case 'Point':
      return include(input.coordinates);
    case 'LineString':
    case 'MultiPoint':
      return input.coordinates.forEach(include);
    case 'MultiLineString':
    case 'Polygon':
      return input.coordinates.forEach((line) => line.forEach(include));
    case 'MultiPolygon':
      return input.coordinates.forEach((poly) => poly.forEach((line) => line.forEach(include)));
  }
}

/**
 * Geographic operations for a projection expressed in Atlas world coordinates.
 * Use a fitted projection for an origin-aligned MapObject with letterboxing.
 */
export function createMapCamera(
  camera: Pick<AtlasCamera, 'toWorld' | 'toScreen'> & {
    read(): { center: WorldPoint };
    fit(...args: Parameters<AtlasCamera['fit']>): void | Promise<boolean>;
  } & Partial<Pick<AtlasCamera, 'tour' | 'subscribe'>>,
  projection: MapProjection
) {
  const toLngLat = (screen: WorldPoint) => {
    const { x, y } = camera.toWorld(screen);
    return projection.worldToLngLat(x, y);
  };
  function frame({ lng, lat }: LngLatPoint, spanMetres = 1500) {
    if (!(spanMetres > 0 && Number.isFinite(spanMetres))) throw new RangeError('Map span must be positive and finite');
    const { x, y } = projection.lngLatToWorld(lng, lat);
    const sample = projection.lngLatToWorld(lng + 0.001, lat);
    const metres = distanceMetres({ lng, lat }, { lng: lng + 0.001, lat });
    const width = (spanMetres * Math.hypot(sample.x - x, sample.y - y)) / metres;
    return { x: x - width / 2, y: y - width / 4, width, height: width / 2 };
  }
  function focus(point: LngLatPoint, { spanMetres, ...options }: MapFocusOptions = {}) {
    return camera.fit(frame(point, spanMetres), options);
  }
  return {
    toLngLat,
    focus,
    subscribe(listener: () => void) {
      return camera.subscribe?.(listener) ?? (() => {});
    },
    /** Fit projected geometry. A single location uses the same horizontal span as focus. */
    fit(input: MapGeoJSONInput, { spanMetres, ...options }: MapFocusOptions = {}) {
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      visit(input, ([lng, lat]) => {
        const { x, y } = projection.lngLatToWorld(lng, lat);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      });
      if (!Number.isFinite(left)) throw new RangeError('Expected non-empty map geometry');
      if (left === right && top === bottom)
        return focus(projection.worldToLngLat(left, top), { spanMetres, ...options });
      const minimum = Math.max(right - left, bottom - top) * 1e-6;
      const width = Math.max(right - left, minimum),
        height = Math.max(bottom - top, minimum);
      return camera.fit({ x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height }, options);
    },
    /** Follow a LineString without adding it to the scene. spanMetres is the approximate horizontal field of view. */
    route(
      line: GeoJSONLineString,
      { spanMetres = 1500, padding }: { spanMetres?: number; padding?: TourOptions['padding'] } = {}
    ): CameraTour {
      if (!camera.tour) throw new TypeError('Route playback requires an Atlas camera with tour support');
      const frames = line.coordinates.map(([lng, lat]) => frame({ lng, lat }, spanMetres));
      return camera.tour(frames, { interpolation: 'path', padding });
    },
    toScreen({ lng, lat }: LngLatPoint) {
      return camera.toScreen(projection.lngLatToWorld(lng, lat));
    },
    fitBounds(bounds: MapBounds, options?: Parameters<AtlasCamera['fit']>[1]) {
      return camera.fit(projection.lngLatBoundsToWorldRect(bounds), options);
    },
    center() {
      const { x, y } = camera.read().center;
      return projection.worldToLngLat(x, y);
    },
    /** A 1, 2 or 5 × power-of-ten scale at the view centre, in metres and CSS pixels. */
    scaleBar(maxWidth = 100) {
      if (!(maxWidth > 0 && Number.isFinite(maxWidth)))
        throw new RangeError('Scale bar width must be positive and finite');
      const { x, y } = camera.toScreen(camera.read().center);
      const perPixel = distanceMetres(toLngLat({ x: x - 0.5, y }), toLngLat({ x: x + 0.5, y }));
      const limit = perPixel * maxWidth;
      if (!(limit > 0 && Number.isFinite(limit))) return null;
      const unit = 10 ** Math.floor(Math.log10(limit));
      const metres = (limit >= 5 * unit ? 5 : limit >= 2 * unit ? 2 : 1) * unit;
      return { metres, width: metres / perPixel };
    },
  };
}
