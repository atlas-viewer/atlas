/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'vitest';
import { createMap, addMap } from '../../map';
import { Box } from '../../objects/box';
import { Geometry } from '../../objects/geometry';

const bounds = { west: -1, east: 1, south: -1, north: 1 };
const maps: ReturnType<typeof createMap>[] = [];
function setup(tiles = false) {
  const host = document.body.appendChild(document.createElement('div'));
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const node = create(tag);
    if (tag === 'canvas') Object.assign(node, { getContext: () => new Proxy({}, { get: () => vi.fn() }) });
    return node;
  });
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 200, left: 0, top: 0 } as DOMRect);
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const map = createMap(host, {
    width: 4000,
    height: 2000,
    bounds,
    tiles: tiles ? { maxZoom: 4 } : false,
    scaleBar: true,
    viewerOptions: { interactive: false },
  });
  maps.push(map);
  expect(map.viewer.renderer.options).toMatchObject({ box: true, polygon: true });
  return { map, host };
}
afterEach(() => {
  maps.splice(0).forEach((m) => m.destroy());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
test('fits the tile frame, owns attribution and scale, supports independent attachment', () => {
  const { host, map } = setup(true);
  expect(map.tiles?.staticMaxZoom).toBe(4);
  expect(map.mapRect.x).toBeGreaterThan(900);
  expect(map.camera.toScreen({ lng: 0, lat: 0 }).x).toBeCloseTo(200);
  expect(host.querySelector('a')?.textContent).toContain('OpenStreetMap');
  expect(host.querySelector('.atlas-map-scale')?.textContent).toContain('km');
  const other = addMap(map.viewer, { bounds, tiles: false });
  expect(map.viewer.world.getObjects()).toContain(other.object);
  other.destroy();
  expect(map.viewer.world.getObjects()).not.toContain(other.object);
  map.destroy();
  expect(host.children.length).toBe(0);
});
test('screen-sized markers and line styling follow zoom and visibility controls hit testing', () => {
  const { map } = setup();
  const { runtime, world, camera } = map.viewer;
  const onFeatureClick = vi.fn();
  const marker = map.addGeoJSON(
    { type: 'Feature', id: 0, geometry: { type: 'Point', coordinates: [0, 0] } },
    { markerSize: 16, markerStyle: (f) => ({ backgroundColor: f?.id === 0 ? 'red' : 'blue' }), onFeatureClick }
  );
  const line = map.addGeoJSON(
    {
      type: 'LineString',
      coordinates: [
        [-1, -1],
        [1, 1],
      ],
    },
    { lineStyle: { borderWidth: '4', borderColor: 'red' } }
  );
  const shape = line.object.layers[0] as Geometry;
  expect(shape.props.relativeStyle).toBe(true);
  const box = marker.object.layers[0] as Box;
  expect(box.props.style?.backgroundColor).toBe('red');
  const click = () => world.propagatePointerEvent('onClick', {} as PointerEvent, 2000, 1000);
  click();
  expect(onFeatureClick.mock.calls[0][0].id).toBe(0);
  marker.setVisible(false);
  click();
  expect(onFeatureClick).toHaveBeenCalledTimes(1);
  marker.setVisible(true);
  click();
  expect(onFeatureClick).toHaveBeenCalledTimes(2);
  camera.zoomBy(2);
  runtime.render(performance.now() + 16);
  expect(box.display.width * runtime.getScaleFactor()).toBeCloseTo(16);
});
const controlPoints = [
  { image: { x: 0, y: 0 }, map: { lng: -1, lat: 1 } },
  { image: { x: 512, y: 0 }, map: { lng: 1, lat: 1 } },
  { image: { x: 0, y: 512 }, map: { lng: -1, lat: -1 } },
];
const service = {
  id: 'https://example.org/chart',
  type: 'ImageService3' as const,
  width: 512,
  height: 512,
  tiles: [{ width: 256, scaleFactors: [1, 2, 4] }],
};
test('adds every IIIF level, applies opacity and supports remote metadata', async () => {
  const { map } = setup();
  const layer = map.addWarpedImage({
    service,
    controlPoints,
    resourceMask: [
      [0, 0],
      [500, 0],
      [500, 500],
      [0, 500],
    ],
  });
  expect(layer.composite.allImages).toHaveLength(3);
  layer.setOpacity(0.45);
  expect(layer.composite.allImages.every((image) => image.style?.opacity === 0.45)).toBe(true);
  expect(layer.composite.allImages[0].getImageUrl?.(0)).toContain('default.jpg');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...service, profile: 'level2' }) })
  );
  const remote = await map.addWarpedImage({ service: service.id, controlPoints });
  expect(remote.composite.allImages).toHaveLength(3);
  const pending = map.addWarpedImage({ service: service.id, controlPoints });
  map.destroy();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});
