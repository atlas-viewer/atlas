import { createFittedMapProjection, createMapCamera, distanceMetres, fitMapBoundsToRect } from '../../../modules/maps';

const bounds = { west: -1, east: 1, south: -1, north: 1 };
const frame = { bounds, width: 2000, height: 1000 };

test('distance follows the shortest arc, including across the date line', () => {
  expect(distanceMetres({ lng: 179.5, lat: 0 }, { lng: -179.5, lat: 0 })).toBeCloseTo(111195.08, 1);
  expect(distanceMetres({ lng: 43, lat: 80 }, { lng: 43, lat: 80 })).toBe(0);
});

test('geographic camera accounts for letterboxing and a rotated view', () => {
  const { projection, mapRect } = createFittedMapProjection(frame);
  const fit = vi.fn();
  const camera = createMapCamera(
    {
      read: () => ({
        viewport: { x: 0, y: 0, width: 2000, height: 1000 },
        center: { x: 1000, y: 500 },
        rotation: 90,
        scaleFactor: 2,
      }),
      toWorld: ({ x, y }) => ({ x: y / 2, y: 1000 - x / 2 }),
      toScreen: ({ x, y }) => ({ x: 2000 - y * 2, y: x * 2 }),
      fit,
    },
    projection
  );
  const point = { lng: -0.5, lat: 0.6 };
  const result = camera.toLngLat(camera.toScreen(point));
  expect(result.lng).toBeCloseTo(point.lng);
  expect(result.lat).toBeCloseTo(point.lat);
  expect(camera.center().lng).toBeCloseTo(0);
  expect(camera.center().lat).toBeCloseTo(0);
  camera.fitBounds(bounds, { padding: 8 });
  expect(fit).toHaveBeenCalledWith(mapRect, { padding: 8 });
  const bar = camera.scaleBar(96)!;
  expect(bar.metres).toBe(10000);
  expect(bar.width).toBeCloseTo(89.93, 1);
  expect(() => camera.scaleBar(0)).toThrow(RangeError);
});

test.each([true, false])('validates the fitted frame before use (preserve aspect ratio %s)', (preserveAspectRatio) => {
  expect(() => fitMapBoundsToRect({ ...frame, preserveAspectRatio, width: 0 })).toThrow();
  expect(() =>
    fitMapBoundsToRect({ ...frame, preserveAspectRatio, bounds: { ...bounds, south: 87, north: 89 } })
  ).toThrow();
});

test('focus uses local ground distance and GeoJSON fit honors transitions and degenerate axes', () => {
  const { projection } = createFittedMapProjection(frame);
  const fit = vi.fn(() => Promise.resolve(true));
  const point = { lng: 0, lat: 0 };
  const camera = createMapCamera(
    { read: () => ({ center: { x: 0, y: 0 } }), toWorld: (p) => p, toScreen: (p) => p, fit },
    projection
  );
  const transition = { duration: 125 };
  camera.focus(point, { spanMetres: 11119.508, transition });
  expect(fit).toHaveBeenCalledWith(expect.objectContaining({ width: expect.closeTo(50, 1) }), { transition });
  expect(() => camera.focus(point, { spanMetres: 0 })).toThrow();
  camera.fit(
    {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-1, 0] } },
        {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 0],
            ],
          },
        },
      ],
    },
    { padding: 18 }
  );
  expect(fit).toHaveBeenLastCalledWith(
    expect.objectContaining({ width: expect.closeTo(1000, 0), height: expect.any(Number) }),
    { padding: 18 }
  );
  expect(() => camera.fit({ type: 'FeatureCollection', features: [] })).toThrow(/non-empty/);
});
