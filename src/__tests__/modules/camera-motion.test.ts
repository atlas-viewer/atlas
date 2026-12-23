/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'vitest';
import { atlas, type AtlasViewer, World, WorldObject } from '../../standalone';
import type { CameraMotion } from '../../camera-motion';

let viewer: AtlasViewer;
function scene(motion?: CameraMotion, empty = false) {
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const world = new World();
  if (!empty) world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const canvas = document.createElement('canvas');
  Object.assign(canvas, {
    getContext: () => ({
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      rotate: vi.fn(),
    }),
  });
  viewer = atlas(canvas, {
    width: 400,
    height: 300,
    world,
    frameMode: 'demand',
    maxOverZoom: 5,
    interactive: false,
    runtimeOptions: { motion },
  });
  const { runtime, camera } = viewer;
  const tick = (ms: number) => runtime.transitionManager.runTransition(runtime.target, ms);
  return { runtime, camera, tick };
}

afterEach(() => {
  viewer?.destroy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('camera commands animate by default without viewer motion settings', async () => {
  const { camera, tick } = scene();
  const zoom = camera.zoomBy(2);
  expect(camera.read().zoom).toBeCloseTo(1);
  tick(160);
  expect(camera.read().zoom).toBeGreaterThan(1);
  expect(camera.read().zoom).toBeLessThan(2);
  tick(160);
  expect(await zoom).toBe(true);
  expect(camera.read().zoom).toBeCloseTo(2);

  const pan = camera.panBy(25, 0);
  tick(125);
  expect(camera.read().center.x).toBeCloseTo(825);
  tick(125);
  expect(await pan).toBe(true);

  const rotation = camera.rotateBy(90);
  tick(125);
  expect(camera.read().rotation).toBeCloseTo(45);
  tick(125);
  expect(await rotation).toBe(true);

  const home = camera.home();
  tick(300);
  expect(camera.isHome()).toBe(false);
  tick(300);
  expect(await home).toBe(true);
  expect(camera.isHome()).toBe(true);
});

test('absolute zoom uses the fitted scale and animated pan uses world coordinates', async () => {
  const { camera, tick } = scene({ zoom: 100, easing: 'linear' });
  const first = camera.zoomTo(2);
  tick(50);
  expect(camera.read().viewport.width).toBeCloseTo(1200);
  tick(50);
  expect(await first).toBe(true);
  expect(camera.read().zoom).toBeCloseTo(2);
  await camera.zoomTo(3, { duration: 0 });
  expect(camera.read().zoom).toBeCloseTo(3);
  const pan = camera.panTo({ x: 950, y: 650 }, { duration: 200 });
  tick(100);
  expect(camera.read().center.x).toBeCloseTo(875);
  tick(100);
  expect(await pan).toBe(true);
  expect(camera.read().center.x).toBeCloseTo(950);
});

test('rotation follows a world pivot, then pans along rotated screen axes', async () => {
  const { camera, tick } = scene();
  const origin = { x: 760, y: 565 };
  await camera.zoomBy(2, { origin, duration: 0 });
  const initial = camera.toScreen(origin);
  const rotation = camera.rotateTo(90, { duration: 400, origin, easing: 'linear' });
  tick(200);
  expect(camera.read().rotation).toBe(45);
  expect(camera.toScreen(origin).x).toBeCloseTo(initial.x);
  tick(200);
  expect(await rotation).toBe(true);
  expect(camera.toScreen(origin).y).toBeCloseTo(initial.y);
  const before = camera.read().center;
  const movement = camera.panBy(25, 0, { duration: 100 });
  tick(100);
  expect(await movement).toBe(true);
  expect(camera.read().center.y).toBeCloseTo(before.y - 50);
});

test('replacement, explicit stop, gesture takeover and disposal settle interrupted commands', async () => {
  const { camera, runtime, tick } = scene({});
  const zoom = camera.zoomBy(2, undefined, { duration: 500 });
  tick(100);
  const rotation = camera.rotateBy(20);
  expect(await zoom).toBe(false);
  camera.stop();
  expect(await rotation).toBe(false);
  const home = camera.home();
  runtime.transitionManager.customTransition((t) => {
    t.done = true;
  });
  expect(await home).toBe(false);
  const fit = camera.fit({ x: 300, y: 300, width: 200, height: 200 }, { duration: 350 });
  viewer.destroy();
  expect(await fit).toBe(false);
  expect(await camera.home()).toBe(false);
});

test('Home retains completion after retargeting and resize', async () => {
  const { camera, runtime, tick } = scene({ home: 500 });
  await camera.zoomBy(2, { duration: 0 });
  const home = camera.home();
  tick(100);
  camera.setHomePadding(20);
  tick(100);
  runtime.resize(400, 600, 300, 450);
  tick(300);
  expect(await home).toBe(true);
  expect(camera.isHome()).toBe(true);
});

test('reduced motion is checked at command time and respects an explicit opt out', async () => {
  const { camera, runtime, tick } = scene({});
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  expect(await camera.zoomBy(2, { duration: 100 })).toBe(true);
  expect(camera.read().zoom).toBeCloseTo(2);
  runtime.motion = { reducedMotion: 'never' };
  const home = camera.home({ duration: 120 });
  expect(runtime.transitionManager.hasPending()).toBe(true);
  tick(120);
  expect(await home).toBe(true);
  runtime.motion = false;
  expect(await camera.rotateBy(90, { duration: 200 })).toBe(true);
  expect(camera.read().rotation).toBe(90);
});

test('empty viewers keep a finite camera before their first image loads', async () => {
  const { camera, tick } = scene(undefined, true);
  await camera.zoomTo(2, { duration: 0 });
  expect(camera.read().zoom).toBeCloseTo(2);
  await camera.zoomBy(0.25, { duration: 0 });
  expect(camera.read().zoom).toBeCloseTo(1);
  const home = camera.home({ duration: 100 });
  tick(100);
  await home;
  expect(camera.read().viewport.width).toBeGreaterThan(0);
});

test('camera subscribers receive zoom changes from home padding in demand mode', () => {
  const { runtime, camera } = scene();
  runtime.render(performance.now() + 16);
  const changed = vi.fn();
  camera.subscribe(changed);
  camera.setHomePadding(30);
  runtime.render(performance.now() + 32);
  expect(changed).toHaveBeenCalledWith(expect.objectContaining({ zoom: 1.25, isHome: false }));
});

test('camera snapshots include flip and transition destinations are independent', async () => {
  const { camera, runtime, tick } = scene({ zoom: 100, easing: 'linear' });
  expect(camera.read().flip).toBe(false);
  runtime.viewFlip = true;
  runtime.render(performance.now() + 16);
  expect(camera.read().flip).toBe(true);

  const zoom = camera.zoomBy(2, undefined, { duration: 100 });
  const destination = camera.destination();
  expect(destination).toEqual({ x: 400, y: 300, width: 800, height: 600 });
  expect(destination).not.toBe(runtime.transitionManager.getPendingTransition().to);
  destination!.x = -1;
  expect(camera.destination()).toEqual({ x: 400, y: 300, width: 800, height: 600 });
  tick(100);
  expect(await zoom).toBe(true);
  expect(camera.destination()).toBeUndefined();
});

test('chained zoom destinations accumulate and interruption clears the destination', async () => {
  const { camera, runtime, tick } = scene({ zoom: 100, easing: 'linear' });
  const first = camera.zoomBy(2, undefined, { duration: 200 });
  tick(50);
  const second = camera.zoomBy(2, undefined, { duration: 200 });
  expect(camera.destination()!.width).toBeCloseTo(400);
  runtime.transitionManager.stopTransition();
  expect(await first).toBe(false);
  expect(await second).toBe(false);
  expect(camera.destination()).toBeUndefined();
});

test('a new listener sees a return to a viewport rendered before it subscribed', () => {
  const { runtime } = scene();
  const render = (x: number) => {
    runtime.setViewport({ x, y: 200, width: 400, height: 300 });
    runtime.updateNextFrame();
    runtime.render(performance.now());
  };
  const remove = runtime.addViewportChangeListener(() => {});
  render(100);
  remove();
  render(200);
  const positions: number[] = [];
  runtime.addViewportChangeListener(({ viewport }) => positions.push(viewport.x));
  render(100);
  render(100);
  expect(positions).toEqual([100]);
});

test('a v3 stop can resume the last region but an explicit cancellation cannot', async () => {
  const { camera, runtime, tick } = scene();
  const manager = runtime.transitionManager;
  const move = camera.fit({ x: 350, y: 240, width: 400, height: 300 }, { duration: 500 });
  const destination = camera.destination();
  expect(destination).toBeDefined();
  tick(100);
  manager.stopTransition();
  expect(await move).toBe(false);
  manager.resumeTransition();
  expect(camera.destination()).toEqual(destination);
  manager.stopTransition({ preserveResume: false });
  manager.resumeTransition();
  expect(camera.destination()).toBeUndefined();
});
