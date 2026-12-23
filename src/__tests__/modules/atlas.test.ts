/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  atlas,
  createImage,
  createMapProjection,
  createMapCamera,
  attachHomeNavigator,
  type AtlasViewer,
  CanvasRenderer,
  World,
  WorldObject,
} from '../../standalone';
import { createPath } from '../../paths';
import { easingFunctions } from '../../utility/easing-functions';

const viewers: AtlasViewer[] = [];
let context: CanvasRenderingContext2D;
let getContext: ReturnType<typeof vi.fn>;
let observed: ResizeObserverCallback;
const disconnect = vi.fn();

beforeEach(() => {
  context = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  getContext = vi.fn(() => context);
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const element = createElement(tag);
    if (tag === 'canvas') Object.assign(element, { getContext, width: 300, height: 150 });
    return element;
  });
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(123);
  vi.spyOn(window, 'cancelAnimationFrame');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        observed = callback;
      }
      observe() {}
      disconnect = disconnect;
    }
  );
});

afterEach(() => {
  viewers.splice(0).forEach((viewer) => viewer.destroy());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  disconnect.mockClear();
  document.body.innerHTML = '';
});

function host(width = 400, height = 300, tag = 'div') {
  const element = document.createElement(tag);
  document.body.appendChild(element);
  vi.spyOn(element, 'getBoundingClientRect').mockImplementation(() => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON() {},
  }));
  return element;
}

function create(...args: Parameters<typeof atlas>) {
  const viewer = atlas(...args);
  viewers.push(viewer);
  return viewer;
}

test('creates an interactive viewer, fits added content, and releases its resources', () => {
  const element = host();
  const sibling = element.appendChild(document.createElement('button'));
  const world = new World();
  const subscriber = vi.fn();
  const unsubscribe = world.addLayoutSubscriber(subscriber);
  const viewer = create(element, { world, label: 'Painting', rendererOptions: { dpi: 2 } });
  expect(viewer.canvas.width).toBe(800);
  expect(viewer.canvas.height).toBe(600);
  expect(context.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
  expect(viewer.canvas.getAttribute('aria-label')).toBe('Painting');
  expect(viewer.canvas.tabIndex).toBe(0);
  expect(viewer.runtime.controllersRunning).toBe(true);
  expect(viewer.runtime.controllers).toHaveLength(1);
  expect(viewer.em?.listening).toBe(true);

  const object = WorldObject.createWithProps({ id: 'page', width: 1000, height: 500 });
  world.appendChild(object);
  viewer.runtime.render(performance.now() + 16);
  expect(world.width).toBe(1000);
  expect(world.height).toBe(500);
  expect(viewer.runtime.getViewport()).toEqual({ x: 0, y: -125, width: 1000, height: 750 });
  world.removeChild(object);
  viewer.runtime.render(performance.now() + 32);
  expect(world.width).toBe(0);
  expect(Number.isFinite(viewer.runtime.width)).toBe(true);

  const reset = vi.spyOn(viewer.renderer, 'reset');
  const removeListener = vi.spyOn(viewer.canvas, 'removeEventListener');
  viewer.destroy();
  viewer.destroy();
  expect(reset).toHaveBeenCalledTimes(1);
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(window.cancelAnimationFrame).toHaveBeenCalledWith(123);
  expect(viewer.runtime.controllersRunning).toBe(false);
  expect(viewer.em?.listening).toBe(false);
  expect(removeListener).toHaveBeenCalledWith('contextmenu', expect.any(Function));
  expect(world.subscriptions).toEqual([subscriber]);
  expect(element.children).toHaveLength(1);
  expect(element.firstChild).toBe(sibling);
  unsubscribe();
});

test('uses an existing canvas without input handlers and preserves a host-controlled camera on resize', () => {
  const canvas = host(400, 300, 'canvas') as HTMLCanvasElement;
  canvas.style.width = '100%';
  canvas.setAttribute('aria-label', 'Original');
  const originalStyle = canvas.getAttribute('style');
  const camera = { x: 20, y: 30, width: 1000, height: 750 };
  const viewer = create(canvas, {
    interactive: false,
    autoResize: false,
    viewport: camera,
    background: 'transparent',
    label: 'Changed',
    rendererOptions: { dpi: 1 },
  });
  expect(viewer.em).toBeUndefined();
  expect(viewer.runtime.controllers).toHaveLength(0);
  const wheel = new WheelEvent('wheel', { cancelable: true });
  canvas.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(false);
  viewer.world.appendChild(WorldObject.createWithProps({ id: 'page', width: 5000, height: 4000 }));
  viewer.runtime.render(performance.now() + 16);
  viewer.resize(800, 600);
  expect(viewer.runtime.getViewport()).toEqual(camera);
  expect(canvas.width).toBe(800);
  viewer.destroy();
  expect(canvas.isConnected).toBe(true);
  expect(canvas.getAttribute('style')).toBe(originalStyle);
  expect(canvas.getAttribute('aria-label')).toBe('Original');
  expect(canvas.hasAttribute('data-background')).toBe(false);
  expect(canvas.width).toBe(300);
  expect(canvas.height).toBe(150);
});

test('waits for a hidden container to have a size and ignores callbacks after destroy', () => {
  const element = host(0, 0);
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'page', width: 1000, height: 500 }));
  const viewer = create(element, { world, interactive: false, rendererOptions: { dpi: 1 } });
  expect(viewer.canvas.width).toBe(1);
  vi.mocked(element.getBoundingClientRect).mockReturnValue({ width: 640, height: 480 } as DOMRect);
  observed([], {} as ResizeObserver);
  expect(viewer.canvas.width).toBe(640);
  expect(viewer.canvas.height).toBe(480);
  expect(viewer.runtime.getViewport()).toEqual({ x: 0, y: -125, width: 1000, height: 750 });
  viewer.destroy();
  observed([], {} as ResizeObserver);
  viewer.resize(20, 20);
  expect(viewer.canvas.width).toBe(640);
});

test('uses the host camera on the first painted frame of an already populated world', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'page', width: 5000, height: 4000 }));
  const frames: number[][] = [];
  const beforeFrame = CanvasRenderer.prototype.beforeFrame;
  vi.spyOn(CanvasRenderer.prototype, 'beforeFrame').mockImplementation(function (this: CanvasRenderer, ...args) {
    frames.push(Array.from(args[2]));
    return beforeFrame.apply(this, args);
  });
  create(host(), { world, viewport: { x: 20, y: 30, width: 1000, height: 750 }, interactive: false });
  expect(frames[0].slice(1)).toEqual([20, 30, 1020, 780]);
});

test('keeps the home fit after resizing a populated world', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'page', width: 1000, height: 500 }));
  const viewer = create(host(), { world, interactive: false, rendererOptions: { dpi: 1 } });
  viewer.resize(600, 300);
  const viewport = viewer.runtime.getViewport();
  expect(viewport.width / viewport.height).toBeCloseTo(2);
  expect(viewer.canvas.width).toBe(600);
});

test('rejects invalid dimensions and leaves the DOM intact if canvas setup fails', () => {
  const element = host();
  expect(() => atlas(element, { rendererOptions: { dpi: 0 } })).toThrow(RangeError);
  expect(() => atlas(element, { width: NaN })).toThrow(RangeError);
  expect(() => atlas(element, { viewport: { x: 0, y: 0, width: 0, height: 1 } })).toThrow(RangeError);
  getContext.mockReturnValue(null);
  expect(() => atlas(element)).toThrow('Canvas 2D context unavailable');
  expect(element.children).toHaveLength(0);
  expect(window.requestAnimationFrame).not.toHaveBeenCalled();
});

test('releases the animation loop and world subscription if the first render throws', () => {
  const element = host();
  const world = new World();
  expect(() =>
    atlas(element, {
      world,
      rendererOptions: {
        beforeFrame() {
          throw new Error('Render failed');
        },
      },
    })
  ).toThrow('Render failed');
  expect(world.subscriptions).toHaveLength(0);
  expect(window.cancelAnimationFrame).toHaveBeenCalledWith(123);
  expect(element.children).toHaveLength(0);
});

function mockImage() {
  const images: Array<{
    src: string;
    crossOrigin?: string;
    naturalWidth: number;
    naturalHeight: number;
    onload?: (() => void) | null;
    onerror?: (() => void) | null;
    removeAttribute: ReturnType<typeof vi.fn>;
  }> = [];
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      naturalWidth = 1200;
      naturalHeight = 800;
      removeAttribute = vi.fn();
      constructor() {
        images.push(this);
      }
    }
  );
  return images;
}

function service(version = 2) {
  return {
    '@context': `http://iiif.io/api/image/${version}/context.json`,
    ...(version === 2
      ? { '@id': 'https://images.example/page' }
      : { id: 'https://images.example/page', type: 'ImageService3' }),
    profile: version === 2 ? ['http://iiif.io/api/image/2/level0.json'] : 'level0',
    width: 1200,
    height: 800,
    tiles: [{ width: 256, scaleFactors: [1, 2, 4] }],
  };
}

function mockService(info: unknown, status = 200) {
  const fetch = vi.fn().mockResolvedValue({ ok: status === 200, status, json: async () => info });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

test('opens a plain image without dimensions and honours CORS and viewer options', async () => {
  const images = mockImage();
  const element = host();
  const opening = atlas.image(element, '/painting.jpg', {
    interactive: false,
    label: 'Painting',
    rendererOptions: { dpi: 2, crossOrigin: true },
  });
  expect(element.children).toHaveLength(0);
  expect(images[0].crossOrigin).toBe('anonymous');
  images[0].onload!();
  const viewer = await opening;
  viewers.push(viewer);
  expect(viewer.world.width).toBe(1200);
  expect(viewer.world.height).toBe(800);
  expect(viewer.world.getObjects()[0]!.layers[0]).toMatchObject({ uri: '/painting.jpg' });
  expect(viewer.canvas.width).toBe(800);
  expect(viewer.canvas.getAttribute('aria-label')).toBe('Painting');
  expect(viewer.em).toBeUndefined();
});

test('rejects failed and cancelled plain images without creating a canvas', async () => {
  const images = mockImage();
  const element = host();
  const failed = atlas.image(element, '/missing.jpg');
  images[0].onerror!();
  await expect(failed).rejects.toThrow('Could not load image');
  const controller = new AbortController();
  const pending = atlas.image(element, '/painting.jpg', { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(images[1].removeAttribute).toHaveBeenCalledWith('src');
  expect(images[1].onload).toBeNull();
  await expect(atlas.image(element, '/painting.jpg', { signal: controller.signal })).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(images).toHaveLength(2);
  expect(element.children).toHaveLength(0);
});

test.each([2, 3])('opens an IIIF v%i service and generates version-specific tile URLs', async (version) => {
  const fetch = mockService(service(version));
  const input = version === 2 ? 'https://images.example/page/' : 'https://images.example/page/info.json';
  const viewer = await atlas.iiif(host(), input, { interactive: false, format: 'png', renderOptions: { fadeInMs: 0 } });
  viewers.push(viewer);
  expect(fetch).toHaveBeenCalledWith('https://images.example/page/info.json', { signal: undefined });
  expect(viewer.world.width).toBe(1200);
  const composite = viewer.world.getObjects()[0]!.layers[0] as import('../../standalone').CompositeResource;
  expect(composite.allImages).toHaveLength(3);
  const tile = composite.allImages.find((image) => image.display.scale === 1)! as import('../../standalone').TiledImage;
  expect(tile.getImageUrl(0)).toBe(
    `https://images.example/page/0,0,256,256/256,${version === 3 ? '256' : ''}/0/default.png`
  );
  expect(composite.renderOptions.fadeInMs).toBe(0);
});

test.each([2, 3])('uses advertised fixed sizes for a non-tiled IIIF v%i service', async (version) => {
  mockService({ ...service(version), tiles: undefined, sizes: [{ width: 600, height: 400 }] });
  const viewer = await atlas.iiif(host(), 'https://images.example/page', { interactive: false });
  viewers.push(viewer);
  const composite = viewer.world.getObjects()[0]!.layers[0] as import('../../standalone').CompositeResource;
  expect(composite.allImages[0]).toMatchObject({
    uri: `https://images.example/page/full/600,${version === 3 ? '400' : ''}/0/default.jpg`,
    display: { width: 600, height: 400 },
  });
});

test.each([2, 3])('loads the full image for an IIIF v%i service with no tiles or sizes', async (version) => {
  const images = mockImage();
  mockService({ ...service(version), tiles: undefined });
  const pending = atlas.iiif(host(), 'https://images.example/page', { interactive: false });
  await vi.waitFor(() => expect(images).toHaveLength(1));
  expect(images[0].src).toBe(`https://images.example/page/full/${version === 3 ? 'max' : 'full'}/0/default.jpg`);
  images[0].onload!();
  const viewer = await pending;
  viewers.push(viewer);
  expect(viewer.world.width).toBe(1200);
});

test('rejects HTTP failures, manifests, invalid dimensions, and invalid tiles', async () => {
  const element = host();
  mockService({}, 404);
  await expect(atlas.iiif(element, 'https://images.example/page')).rejects.toThrow('HTTP 404');
  mockService({ id: 'https://example.org/manifest', type: 'Manifest' });
  await expect(atlas.iiif(element, 'https://images.example/page')).rejects.toThrow('not a manifest');
  mockService({ ...service(), width: 0 });
  await expect(atlas.iiif(element, 'https://images.example/page')).rejects.toThrow('positive width');
  mockService({ ...service(), tiles: [{ width: 256, scaleFactors: [0] }] });
  await expect(atlas.iiif(element, 'https://images.example/page')).rejects.toThrow('scale factor');
  expect(element.children).toHaveLength(0);
});

test('does not mount after an IIIF request is cancelled, even if its response arrives', async () => {
  const element = host();
  const controller = new AbortController();
  const fetch = mockService(service());
  const pending = atlas.iiif(element, 'https://images.example/page', { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledWith('https://images.example/page/info.json', { signal: controller.signal });
  expect(element.children).toHaveLength(0);
});

test('camera snapshots, relative zoom and point conversion survive rotation and high DPI', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const { camera, runtime, invalidate } = create(host(), { world, interactive: false, rendererOptions: { dpi: 2 } });
  const initial = camera.read();
  camera.zoomBy(2, { duration: 0 });
  expect(camera.read().scaleFactor).toBeCloseTo(initial.scaleFactor * 2);
  expect(initial.viewport.width).toBe(1600);
  camera.rotateBy(37, { duration: 0 });
  const point = { x: 124, y: 97 };
  const projected = camera.toScreen(camera.toWorld(point));
  expect(projected.x).toBeCloseTo(point.x);
  expect(projected.y).toBeCloseTo(point.y);
  expect(() => camera.zoomBy(0)).toThrow(RangeError);
  expect(() => camera.fit({ x: 0, y: 0, width: -1, height: 1 })).toThrow(RangeError);
  camera.rotateBy(-37, { duration: 0 });
  camera.home({ duration: 0 });
  expect(camera.read().viewport).toEqual(initial.viewport);
  runtime.pendingUpdate = false;
  invalidate();
  expect(runtime.pendingUpdate).toBe(true);
});

test('animated button presses accumulate and rotation preserves the zoomed center', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const { camera, runtime } = create(host(), { world, interactive: false, runtimeOptions: { maxOverZoom: 5 } });
  const initial = camera.read();
  camera.zoomBy(2, undefined, { duration: 300 });
  camera.zoomBy(2, undefined, { duration: 300 });
  expect(camera.read()).toEqual(initial);
  runtime.transitionManager.runTransition(runtime.target, 150);
  expect(camera.read().scaleFactor).toBeGreaterThan(initial.scaleFactor);
  expect(camera.read().scaleFactor).toBeLessThan(1);
  runtime.transitionManager.runTransition(runtime.target, 150);
  expect(camera.read().scaleFactor).toBeCloseTo(1);
  camera.zoomBy(2, { x: 760, y: 565 }, { duration: 0 });
  const zoomed = camera.read();
  camera.rotateBy(35, { duration: 0 });
  expect(camera.read().center).toEqual(zoomed.center);
  expect(camera.read().scaleFactor).toBeCloseTo(2);
  camera.home({ duration: 500 });
  runtime.transitionManager.runTransition(runtime.target, 500);
  expect(camera.read().rotation).toBe(35);
  expect(camera.read().viewport).toEqual(runtime.getHomeTarget());
});

test('overview uses its own CSS scale and keeps the grab point while dragging', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const viewer = create(host(), { world, interactive: false });
  viewer.camera.zoomBy(4, { duration: 0 });
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: 400, height: 300, setPointerCapture: vi.fn() });
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30, width: 200, height: 150 } as DOMRect);
  const detach = attachHomeNavigator(viewer, canvas);
  const point = (type: string, x: number, y: number) =>
    canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1 }));
  point('pointerdown', 110, 110);
  expect(viewer.camera.read().center).toEqual({ x: 800, y: 600 });
  point('pointermove', 130, 120);
  expect(viewer.camera.read().center).toEqual({ x: 960, y: 680 });
  point('pointercancel', 130, 120);
  point('pointermove', 140, 130);
  expect(viewer.camera.read().center).toEqual({ x: 960, y: 680 });
  point('pointerdown', 70, 70);
  expect(viewer.camera.read().center).toEqual({ x: 400, y: 320 });
  point('pointerup', 70, 70);
  detach();
  point('pointerdown', 120, 105);
  expect(viewer.camera.read().center).toEqual({ x: 400, y: 320 });
});

test('camera fit eases by default, preserves explicit timing, and applies duration zero immediately', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const { runtime, camera } = create(host(), { world, interactive: false });
  const region = { x: 500, y: 300, width: 400, height: 300 };
  camera.fit(region);
  expect(runtime.transitionManager.getPendingTransition().timingFunction).toBe(easingFunctions.easeInOutSine);
  runtime.transitionManager.runTransition(runtime.target, 500);
  expect(runtime.width).toBeCloseTo(1000);
  const customEasing = (t: number) => t * t;
  camera.fit(region, { transition: { duration: 200, easing: customEasing } });
  expect(runtime.transitionManager.getPendingTransition().timingFunction).toBe(customEasing);
  camera.fit(region, { transition: { duration: 0 } });
  expect(runtime.width).toBeCloseTo(400);
  expect(runtime.transitionManager.hasPending()).toBe(false);
});

test('camera fit keeps intentional edge padding without a completion correction', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'first', width: 1600, height: 1200 }));
  world.appendChild(WorldObject.createWithProps({ id: 'second', x: 1660, width: 1600, height: 1200 }));
  const { runtime, camera } = create(host(), { world, interactive: false });
  const region = { x: 0, y: 0, width: 1600, height: 1200 };
  camera.fit(region, { padding: 28, transition: { duration: 100 } });
  const destination = runtime.transitionManager.getPendingTransition().to;
  const expected = { x: destination[1], width: destination[3] - destination[1] };
  runtime.transitionManager.runTransition(runtime.target, 100);
  expect(runtime.transitionManager.hasPending()).toBe(false);
  expect(camera.read().viewport.x).toBeCloseTo(expected.x);
  expect(camera.read().viewport.width).toBeCloseTo(expected.width);
});

test('camera home padding updates fit and pan policy without moving the current viewport', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const { runtime, camera } = create(host(), { world, interactive: false });
  const before = camera.read().viewport;
  camera.setHomePadding({ left: 240, right: 20, top: 10, bottom: 30 });
  expect(camera.read().viewport).toEqual(before);
  expect(runtime.getHomePaddingPx()).toEqual({ left: 240, right: 20, top: 10, bottom: 30 });
  expect(runtime.getHomeTarget().x).not.toBe(before.x);
});

test('focused keyboard controls follow rotation, respect browser shortcuts and detach on destroy', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const viewer = create(host(), { world });
  const { camera, canvas, runtime } = viewer;
  const press = (key: string, ctrlKey = false) =>
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, cancelable: true }));
  expect(press('+', true)).toBe(true);
  expect(runtime.transitionManager.hasPending()).toBe(false);
  expect(press('+')).toBe(false);
  runtime.transitionManager.runTransition(runtime.target, 400);
  expect(camera.read().scaleFactor).toBeCloseTo(0.35);
  camera.zoomBy(2, { duration: 0 });
  camera.rotateBy(90, { duration: 0 });
  const previous = camera.read().center;
  expect(press('ArrowRight')).toBe(false);
  runtime.transitionManager.runTransition(runtime.target, 250);
  const next = camera.read().center;
  expect(next.x).toBeCloseTo(previous.x);
  expect(next.y).toBeCloseTo(previous.y - 64 / 0.7);
  expect(press('Home')).toBe(false);
  runtime.transitionManager.runTransition(runtime.target, 600);
  expect(camera.read().viewport.width).toBeCloseTo(runtime.getHomeTarget().width);
  viewer.destroy();
  expect(press('+')).toBe(true);
  const manual = create(host(), { world, keyboard: false });
  expect(manual.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: '-', cancelable: true }))).toBe(true);
});
test('the built-in navigator tracks the world and cleans up its host', () => {
  const element = host();
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1200, height: 800 }));
  const viewer = create(element, { world, navigator: true });
  const overview = element.querySelector<HTMLCanvasElement>('[data-atlas-navigator]')!;
  expect(overview.width / overview.height).toBeCloseTo(1.5, 2);
  expect(element.style.position).toBe('relative');
  viewer.destroy();
  expect(element.querySelector('canvas')).toBeNull();
  expect(element.style.position).toBe('');
  expect(() => atlas(document.createElement('canvas'), { navigator: true })).toThrow(/container/);
});

test('zooming out to a padded home preserves the caption inset even with a pointer origin', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const { camera, runtime } = create(host(), { world, homePaddingPx: { bottom: 90 }, interactive: false });
  expect(camera.isHome()).toBe(true);
  const scale = camera.read().scaleFactor;
  camera.zoomBy(0.5, { duration: 0 });
  expect(camera.read().scaleFactor).toBeCloseTo(scale, 3);
  camera.zoomBy(2, { duration: 0 });
  expect(camera.isHome()).toBe(false);
  camera.zoomBy(0.25, { x: 0, y: 0 }, { duration: 0 });
  expect(camera.isHome()).toBe(true);
  expect(camera.toScreen({ x: 800, y: 1200 }).y).toBeCloseTo(210);
  const oversized = runtime.target.slice();
  oversized[3] *= 2;
  oversized[4] *= 2;
  const [, bounded] = runtime.constrainTarget(oversized);
  expect(bounded[1]).toBeCloseTo(runtime.target[1]);
  expect(bounded[4]).toBeCloseTo(runtime.target[4]);
});

test('instant Home, animated Home, and animated zoom-out share the exact padded scale', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const { camera, runtime } = create(host(), {
    world,
    homePaddingPx: { left: 17, right: 23, top: 11, bottom: 91 },
    interactive: false,
  });
  const expected = runtime.getHomeTarget();
  const expectHome = () => {
    const viewport = camera.read().viewport;
    expect(viewport.x).toBeCloseTo(expected.x, 10);
    expect(viewport.y).toBeCloseTo(expected.y, 10);
    expect(viewport.width).toBeCloseTo(expected.width, 10);
    expect(viewport.height).toBeCloseTo(expected.height, 10);
  };

  expectHome();
  const homeScale = camera.read().scaleFactor;
  camera.zoomBy(2, { duration: 0 });
  camera.home({ duration: 0 });
  expectHome();
  expect(camera.read().scaleFactor).toBeCloseTo(homeScale, 12);

  camera.zoomBy(2, { duration: 0 });
  camera.home({ duration: 300 });
  runtime.transitionManager.runTransition(runtime.target, 300);
  expectHome();
  expect(camera.read().scaleFactor).toBeCloseTo(homeScale, 12);

  camera.zoomBy(2, { duration: 0 });
  camera.zoomBy(0.1, undefined, { duration: 300 });
  runtime.transitionManager.runTransition(runtime.target, 300);
  expectHome();
  expect(camera.read().scaleFactor).toBeCloseTo(homeScale, 12);
});

test('an animated Home retargets after caption and viewport resizes', () => {
  const world = new World();
  world.appendChild(WorldObject.createWithProps({ id: 'sheet', width: 1600, height: 1200 }));
  const viewer = create(host(), { world, homePaddingPx: { bottom: 70 }, interactive: false });
  const { camera, runtime } = viewer;
  camera.zoomBy(2, { duration: 0 });
  camera.home({ duration: 400 });
  runtime.transitionManager.runTransition(runtime.target, 100);

  camera.setHomePadding({ left: 19, right: 31, top: 13, bottom: 117 });
  runtime.transitionManager.runTransition(runtime.target, 300);
  expect(camera.isHome()).toBe(true);
  expect(camera.read().scaleFactor).toBeCloseTo(
    runtime.renderer.getScale(runtime.getHomeTarget().width, runtime.getHomeTarget().height),
    12
  );

  camera.zoomBy(2, { duration: 0 });
  camera.home({ duration: 400 });
  runtime.transitionManager.runTransition(runtime.target, 100);
  viewer.resize(600, 360);
  runtime.transitionManager.runTransition(runtime.target, 300);
  expect(camera.isHome()).toBe(true);
});

describe('camera tours', () => {
  function scene() {
    const world = new World();
    world.appendChild(WorldObject.createWithProps({ id: 'image', width: 1600, height: 1200 }));
    return create(host(), { world, interactive: false, runtimeOptions: { frameMode: 'demand' } });
  }
  const detail = { x: 400, y: 200, width: 320, height: 240 };

  test('follow uses path distance and keeps its marker in world coordinates with asymmetric padding', async () => {
    const { camera, runtime, destroy } = scene();
    const path = createPath([{ x: 400, y: 400 }, { x: 500, y: 400 }, { x: 500, y: 700 }]);
    const tour = camera.follow(path, { width: 200, duration: 1000, padding: { left: 80 } });
    expect(tour.read()).toBe(tour.read());
    const playing = tour.play();
    runtime.transitionManager.runTransition(runtime.target, 500);
    expect(tour.position).toEqual(path.pointAt(0.5));
    expect(tour.read()).toMatchObject({ index: 1, playing: true, progress: 0.5 });
    tour.previous();
    expect(await playing).toBe(false);
    expect(tour.progress).toBe(0);
    tour.next();
    expect(tour.position).toEqual(path.points[1]);
    destroy();
  });

  test('named chapters select their typed data on arrival, including after holds', () => {
    const { camera, destroy } = scene();
    const tour = camera.tour([
      { region: detail, id: 'a', hold: 50, data: { note: 'Start' } },
      { region: { ...detail, x: 800 }, id: 'b', duration: 100, hold: 50, data: { note: 'End' } },
    ], { interpolation: 'path' });
    tour.seek(0.7);
    expect(tour.read().chapter.data?.note).toBe('Start');
    tour.goTo('b');
    expect(tour.read().chapter.data?.note).toBe('End');
    expect(tour.progress).toBe(0.75);
    expect(() => tour.goTo('missing')).toThrow(RangeError);
    expect(() => camera.tour([{ region: detail, id: 'a' }, { region: detail, id: 'a' }])).toThrow(RangeError);
    const cut = camera.tour([detail, { region: detail, id: 'cut', duration: 0 }, 'home']);
    cut.goTo('cut');
    expect(cut.read().index).toBe(1);
    const smooth = camera.tour([detail, { ...detail, x: 800 }]);
    smooth.seek(0.5);
    expect(smooth.position).toEqual({ x: 760, y: 320 });
    destroy();
  });

  test('timed chapters hold the same frame while scrubbing and playing',async()=>{
    const {camera,runtime,destroy}=scene();
    const tour=camera.tour(['home',{region:detail,title:'Cup',duration:400,hold:200},{region:'home',duration:400}]);
    const listener=vi.fn();
    const detach=tour.subscribe(listener);
    const playing=tour.play();
    runtime.transitionManager.runTransition(runtime.target,500);
    expect(tour.read()).toMatchObject({playing:true,progress:0.5,index:1,chapter:{title:'Cup'}});
    const frame=camera.read().viewport;
    tour.seek(0.58);
    expect(await playing).toBe(false);
    expect(camera.read().viewport).toEqual(frame);
    expect(listener).toHaveBeenCalled();
    detach();
    destroy();
  });

  test('seek is reversible, uses the current framing and passes through adjacent regions continuously', () => {
    const { camera, runtime } = scene();
    const tour = camera.tour(['home', detail, { ...detail, x: 800 }, 'home']);
    tour.seek(1 / 3);
    expect(camera.read().center).toEqual({ x: 560, y: 320 });
    tour.seek(0.5);
    const midpoint = camera.read().viewport;
    tour.seek(1);
    expect(camera.isHome()).toBe(true);
    tour.seek(0.5);
    expect(camera.read().viewport).toEqual(midpoint);
    camera.setHomePadding({ left: 90, right: 10 });
    tour.seek(1 / 3);
    expect(camera.toScreen({ x: 560, y: 320 }).x).toBeCloseTo(240);
    runtime.setHomePosition({ x: 200, y: 100, width: 800, height: 600 });
    tour.seek(0);
    expect(camera.isHome()).toBe(true);
    expect(camera.read().center.x).toBeLessThan(600);
    expect(() => tour.seek(NaN)).toThrow();
    expect(() => camera.tour([detail])).toThrow();
  });

  test('play, pause and resume share the transition clock and yield to other camera operations', async () => {
    const { camera, runtime, destroy } = scene();
    const tour = camera.tour(['home', detail]);
    const play = tour.play({ duration: 1000 });
    runtime.transitionManager.runTransition(runtime.target, 250);
    expect(tour.progress).toBe(0.25);
    tour.pause();
    expect(await play).toBe(false);
    const resume = tour.play({ duration: 1000, approach: 200 });
    runtime.transitionManager.runTransition(runtime.target, 750);
    expect(await resume).toBe(true);
    expect(camera.read().center).toEqual({ x: 560, y: 320 });
    const replay = tour.play();
    camera.home({ duration: 500 });
    expect(await replay).toBe(false);
    tour.pause();
    expect(runtime.transitionManager.hasPending()).toBe(true);
    const interrupted = tour.play();
    destroy();
    expect(await interrupted).toBe(false);
  });

  test('a hidden LineString travels by projected distance, including repeated vertices', async () => {
    const { camera, runtime } = scene();
    const projection = createMapProjection({
      width: 1600,
      height: 1200,
      bounds: { west: 0, east: 4, south: -1, north: 1 },
    });
    const map = createMapCamera(camera, projection);
    const route = map.route(
      {
        type: 'LineString',
        coordinates: [
          [0, 0],
          [1, 0],
          [1, 0],
          [4, 0],
        ],
      },
      { spanMetres: 10000 }
    );
    const running = route.play({ duration: 1000, approach: 200 });
    runtime.transitionManager.runTransition(runtime.target, 100);
    expect(route.progress).toBe(0);
    camera.read();
    runtime.transitionManager.runTransition(runtime.target, 100);
    expect(map.center().lng).toBeCloseTo(0);
    runtime.transitionManager.runTransition(runtime.target, 500);
    expect(map.center().lng).toBeCloseTo(2);
    route.seek(0.25);
    expect(await running).toBe(false);
    expect(map.center().lng).toBeCloseTo(1);
    expect(await route.play({ duration: 0 })).toBe(true);
    expect(map.center().lng).toBeCloseTo(4);
    expect(() =>
      map.route({
        type: 'LineString',
        coordinates: [
          [0, 0],
          [0, 0],
        ],
      })
    ).toThrow();
  });
});

test('creates unattached images and batches synchronous viewer edits', async () => {
  const images = mockImage();
  const descriptor = { src: '/art.jpg', x: 40, y: 50, width: 200, height: 100 };
  const image = createImage(descriptor);
  expect(Array.from(image.points)).toEqual([1, 40, 50, 240, 150]);
  expect(Array.from(image.layers[0].points)).toEqual([1, 0, 0, 200, 100]);
  expect(images).toHaveLength(0);
  const viewer = create(host(), {
    dpi: 2,
    rendererOptions: { dpi: 1 },
    frameMode: 'demand',
    maxOverZoom: 4,
    homePadding: 12,
  });
  expect(viewer.canvas.width).toBe(800);
  expect(viewer.runtime.options).toMatchObject({ maxOverZoom: 4, frameMode: 'demand' });
  expect(viewer.runtime.homePaddingPx).toBe(12);
  const added = viewer.batch(() => viewer.addImage(descriptor));
  expect(viewer.world.getObjects()).toContain(added);
  viewer.remove(added);
  expect(viewer.world.getObjects()).not.toContain(added);
  const pending = viewer.addImage('/large.jpg', { x: 20, id: 'large' });
  images[0].onload!();
  const large = await pending;
  expect(large.id).toBe('large');
  expect(Array.from(large.points)).toEqual([1, 20, 0, 1220, 800]);
  expect(viewer.world.getObjects()).toContain(large);
});

test('cancels pending additions on disposal or external abort', async () => {
  const images = mockImage();
  const viewer = create(host());
  const controller = new AbortController();
  const pending = viewer.addImage('/art.jpg', { signal: controller.signal });
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  const next = viewer.addImage('/second.jpg');
  viewer.destroy();
  await expect(next).rejects.toMatchObject({ name: 'AbortError' });
  expect(images.every((image) => image.onload === null)).toBe(true);
  expect(viewer.world.getObjects()).toHaveLength(0);
});

test('mounts and adds inline metadata without fetching info.json', async () => {
  const info = service(3) as import('@iiif/presentation-3').ImageService;
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const viewer = await atlas.iiif(host(), info);
  viewers.push(viewer);
  expect(viewer.image).toBe(viewer.world.getObjects()[0]);
  const copy = await viewer.addIIIF(info, { x: 1200, id: 'copy' });
  expect(copy.points[1]).toBe(1200);
  expect(viewer.world.getObjects()).toContain(copy);
  expect(fetch).not.toHaveBeenCalled();
});

test('falls back on IIIF timeout but never on caller cancellation', async () => {
  const images = mockImage();
  vi.stubGlobal(
    'fetch',
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  );
  const controller = new AbortController();
  const settings = { timeout: 10, fallback: '/preview.jpg' };
  const cancelled = atlas.iiif(host(), '/service', { ...settings, signal: controller.signal });
  const reason = new Error('cancelled');
  controller.abort(reason);
  await expect(cancelled).rejects.toBe(reason);
  expect(images).toHaveLength(0);
  const pending = atlas.iiif(host(), '/service', settings);
  await vi.waitFor(() => expect(images[0]?.src).toBe('/preview.jpg'));
  images[0].onload!();
  const viewer = await pending;
  viewers.push(viewer);
  expect(viewer.image.layers[0]).toMatchObject({ uri: '/preview.jpg' });
});

test('addImages lays out mixed sources in order and appends only after successful discovery', async () => {
  const images = mockImage();
  const viewer = create(host());
  const descriptor = { src: '/known.jpg', width: 120, height: 100 };
  const result = viewer.addImages([descriptor, '/unknown.jpg'], { gap: 20, align: 'center' });
  expect(viewer.world.getObjects()).toHaveLength(0);
  images[0].onload!();
  const [first, second] = await result;
  expect(Array.from(first.points)).toEqual([1, 0, 350, 120, 450]);
  expect(Array.from(second.points)).toEqual([1, 140, 0, 1340, 800]);
  const failed = viewer.addImages([descriptor, '/broken.jpg']);
  images[1].onerror!();
  await expect(failed).rejects.toThrow();
  expect(viewer.world.getObjects()).toHaveLength(2);
});

test('viewer popups and anchors restore caller DOM order and styles on teardown', () => {
  const container = host();
  const viewer = create(container);
  const parent = document.createElement('div');
  const button = document.createElement('button');
  const next = document.createElement('span');
  parent.append(button, next);
  button.style.position = 'fixed';
  const popup = viewer.popup({ element: button, region: { x: 20, y: 30, width: 20, height: 20 } });
  const label = document.createElement('div');
  const anchor = viewer.anchor(label, { point: { x: 20, y: 30 } });
  expect(button.parentNode).toBe(container);
  expect(label.parentNode).toBe(container);
  popup.destroy();
  expect(button.parentNode).toBe(parent);
  expect(button.nextSibling).toBe(next);
  expect(button.style.position).toBe('fixed');
  expect(container.style.position).toBe('relative');
  viewer.destroy();
  expect(label.parentNode).toBeNull();
  expect(container.style.position).toBe('');
  anchor.destroy();
  expect(() => viewer.anchor(label, { point: { x: 0, y: 0 } })).toThrow(/disposed/);
});
