import { createCamera } from '../../viewport-camera';
import { expect, test } from 'vitest';
import { World, AtlasContainer, SingleImage, sceneBounds } from '../../scene';
test('named and direct fits use the visible part of a rotated frame', () => {
  const world = new World();
  const frame = new AtlasContainer({ id: 'frame', x: 120, y: 30, width: 100, height: 60, rotation: 90, clip: true });
  const image = new SingleImage({ id: 'detail', uri: 'image.jpg', x: 80, y: 20, width: 80, height: 50 });
  frame.appendChild(image);
  world.appendChild(frame);
  const visible = sceneBounds(world, image);
  expect(visible.x).toBeCloseTo(60);
  expect(visible.y).toBeCloseTo(110);
  expect(visible.width).toBeCloseTo(40);
  expect(visible.height).toBeCloseTo(20);
  expect(sceneBounds(world, 'detail')).toEqual(visible);
  expect(() => sceneBounds(world, 'missing')).toThrow();
});

test('a local fit clips before rotating and skips hidden targets without moving', async () => {
  const world = new World();
  const frame = new AtlasContainer({ x: 120, y: 30, width: 100, height: 60, rotation: 90, clip: true });
  const node = new AtlasContainer({ id: 'page', x: 80, y: 20, width: 80, height: 50, clip: true, scale: 2 });
  frame.appendChild(node);
  world.appendChild(frame);
  const region = { x: 5, y: 5, width: 20, height: 20 };
  const visible = sceneBounds(world, { node, region });
  expect(sceneBounds(world, { node: node.id, region })).toEqual(visible);
  expect(visible.x).toBeCloseTo(60);
  expect(visible.y).toBeCloseTo(120);
  expect(visible.width).toBeCloseTo(30);
  expect(visible.height).toBeCloseTo(10);
  const camera = createCamera({ world } as any);
  await expect(camera.fit({ node, region: { ...region, x: 15 } })).resolves.toBe(false);
  expect(camera.isMounted(node)).toBe(true);
  expect(() => camera.fit({ node, region: { ...region, width: -1 } })).toThrow(RangeError);
  world.removeChild(frame);
  expect(camera.isMounted(node)).toBe(false);
  await expect(camera.fit({ node, region })).resolves.toBe(false);
});
