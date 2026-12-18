import { expect, test } from 'vitest';
import { AtlasContainer, WorldObject, createSceneGeometry } from '../../scene';

function scene(width = 100, height = 100) {
  const canvas = document.createElement('div');
  canvas.getBoundingClientRect = () => ({ left: 15, top: 30, width, height } as DOMRect);
  const pass = ({ x, y }: { x: number; y: number }) => ({ x, y });
  const camera = { toScreen: pass, toWorld: pass };
  const geometry = createSceneGeometry({ camera, canvas });
  return { geometry, camera };
}

test('client coordinates include the current host offset, nested placement, scale and pivot', () => {
  const parent = new AtlasContainer({ x: 100, y: 30, rotation: 90, scale: 2 });
  const frame = new AtlasContainer({ x: 10, y: 5, width: 30, height: 30, clip: true });
  parent.appendChild(frame);
  const { geometry } = scene();
  const screen = geometry.localToScreen(frame, { x: 5, y: 10 });
  expect(screen.x).toBeCloseTo(70);
  expect(screen.y).toBeCloseTo(60);
  const p = geometry.clientToLocal(frame, { clientX: 85, clientY: 90 });
  expect(p.x).toBeCloseTo(5);
  expect(p.y).toBeCloseTo(10);
  frame.update({ x: 12 });
  expect(geometry.screenToLocal(frame, screen).x).toBeCloseTo(3);
});

test('clips the viewport through a cropped parent before returning frame coordinates', () => {
  const parent = new AtlasContainer({ x: 20, y: 10, crop: { x: 15, y: 10, width: 80, height: 50 } });
  const frame = new AtlasContainer({ x: 5, y: 5, width: 100, height: 100, clip: true });
  parent.appendChild(frame);
  const { geometry } = scene();
  expect(geometry.visibleRegion(frame)?.bounds).toEqual({ x: 10, y: 5, width: 65, height: 50 });
  parent.update({ visible: false });
  expect(geometry.visibleRegion(frame)).toBeUndefined();
  parent.update({ visible: true, x: 200 });
  expect(geometry.visibleRegion(frame)).toBeUndefined();
});

test('the visible polygon retains diagonal edges for rotated, reflected views', () => {
  const { geometry, camera } = scene();
  camera.toWorld = ({ x, y }) => ({ x: 100 - (x + y), y: x - y + 50 });
  const frame = new AtlasContainer({ width: 100, height: 100, clip: true });
  const region = geometry.visibleRegion(frame)!;
  expect(region.polygon).toHaveLength(5);
  expect(region.bounds).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  expect(region.polygon).toContainEqual({ x: 100, y: 50 });
});

test('scaled world objects use unscaled page coordinates', () => {
  const page = WorldObject.createWithProps({ id: 'page', x: 10, y: 0, width: 80, height: 50, scale: 2 });
  const { geometry } = scene();
  expect(geometry.visibleRegion(page)?.bounds).toEqual({ x: 0, y: 0, width: 45, height: 50 });
  expect(geometry.localToScreen(page, { x: 12, y: 10 })).toEqual({ x: 34, y: 20 });
});
