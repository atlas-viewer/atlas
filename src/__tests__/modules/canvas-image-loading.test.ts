import { MapTilePyramid } from '../../spacial-content/map-tile-pyramid';
import { WarpedImage } from '../../spacial-content/warped-image';
import { createImageRegistration } from '../../modules/maps/warped/transformer';
import { WarpedMapResource } from '../../spacial-content/warped-map-layer';
import { mercatorXToLongitude, mercatorYToLatitude } from '../../modules/maps/projection';
import { World } from '../../world';
import { WorldObject } from '../../world-objects/world-object';
/** @vitest-environment happy-dom */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { CanvasRenderer } from '../../modules/canvas-renderer/canvas-renderer';
import { Runtime } from '../../renderer/runtime';
import { resolveImageLoadingConfig } from '../../modules/shared/image-loading-config';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';

afterEach(() => vi.restoreAllMocks());

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const defaultHookOptions = {
  filters: {
    grayscale: 0,
    contrast: 0,
    brightness: 0,
    saturate: 0,
    sepia: 0,
    invert: 0,
    hueRotate: 0,
    blur: 0,
  },
  enableFilters: false,
};

function createMockContext() {
  return {
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    filter: 'none',
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    transform: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    drawImage: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    strokeRect: vi.fn(),
  } as any;
}

function createRenderer(options?: ConstructorParameters<typeof CanvasRenderer>[1]) {
  const context = createMockContext();
  const canvas = {
    width: 256,
    height: 256,
    style: { transition: '', opacity: '1' },
    dataset: {},
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 256, height: 256 }),
    getContext: vi.fn(() => context),
  } as any as HTMLCanvasElement;
  return { renderer: new CanvasRenderer(canvas, options), context };
}

function createImage(id: string, rotation?: number, opacity = 1) {
  const image = new SingleImage();
  image.applyProps({
    id,
    uri: `https://example.org/${id}.jpg`,
    target: { width: 100, height: 100 },
    display: { width: 100, height: 100, rotation },
    style: { opacity },
  } as any);
  return image;
}

function setCompositeState(
  image: SingleImage | TiledImage,
  active: boolean,
  options: Partial<{
    layerPolicy: 'fallback-only' | 'always-blend' | 'active-only';
    loadingBias: 'balanced' | 'speed' | 'data';
    prefetchRadius: number;
    fadeInMs: number;
    fadeFallbackTiles: boolean;
    fadeOnLayerChange: boolean;
    clipToBounds: boolean;
    activatedAt: number;
  }> = {}
) {
  const { activatedAt, ...renderOptions } = options;
  image.__parent = {
    renderOptions: {
      layerPolicy: 'fallback-only',
      loadingBias: 'balanced',
      prefetchRadius: 1,
      fadeInMs: 0,
      fadeFallbackTiles: false,
      fadeOnLayerChange: false,
      clipToBounds: false,
      ...renderOptions,
    },
    isImageActive: () => active,
    getImageActivatedAt: () => (active && typeof activatedAt === 'number' ? activatedAt : undefined),
  } as any;
}

describe('Canvas image loading behavior', () => {
  test('fills only available slots and sleeps while waiting for the network', async () => {
    const { renderer } = createRenderer();
    const interval = vi.spyOn(globalThis, 'setInterval');
    const pending = deferred<void>();
    const task = vi.fn(() => pending.promise);
    renderer.parallelTasks = 2;
    for (let i = 0; i < 3; i++) renderer.loadingQueue.push({ task } as any);
    renderer.doOffscreenWork();
    renderer.doOffscreenWork();
    expect(task).toHaveBeenCalledTimes(2);
    expect(interval).not.toHaveBeenCalled();
    pending.resolve();
    await renderer.currentTask;
    renderer.doOffscreenWork();
    expect(task).toHaveBeenCalledTimes(3);
    await renderer.currentTask;
    expect(renderer.tasksRunning).toBe(0);
    interval.mockRestore();
  });

  test('refitting a visible warp keeps its in-flight download and uses projected tile priority', async () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const world = new World(256, 256);
    const fit = (size: number) => createImageRegistration([
      { source: [0, 0], target: [0, 0] },
      { source: [100, 0], target: [size, 0] },
      { source: [0, 100], target: [0, size] },
    ]);
    const image = new WarpedImage({
      ...fit(100), imageWidth: 100, imageHeight: 100,
      tiles: [{ x1: 0, y1: 0, x2: 100, y2: 100, url: '/refit.jpg' }],
    });
    const request = deferred<HTMLImageElement>();
    const release = vi.fn();
    const acquire = vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'refit', release, promise: request.promise,
    });
    const paint = (size: number) => {
      renderer.beforeFrame(world, 16, image.points, defaultHookOptions);
      renderer.prepareLayer(image, image.points, {
        composition: { transform: [1, 0, 0, 1, 78, 78], clips: [], opacity: 1 },
      });
      renderer.paint(image, 0, 0, 0, size, size);
      renderer.finishLayer();
    };
    paint(100);
    expect(renderer.loadingQueue[0].distance).toBe(0);
    renderer.afterFrame(world);
    expect(acquire).toHaveBeenCalledOnce();
    image.setTransform(fit(150));
    paint(150);
    renderer.afterFrame(world);
    expect(release).not.toHaveBeenCalled();
    expect(acquire).toHaveBeenCalledOnce();
    request.resolve({ naturalWidth: 100, naturalHeight: 100 } as HTMLImageElement);
    await renderer.currentTask;
    expect(release).toHaveBeenCalledOnce();
    renderer.reset();
  });

  test('wakes a demand runtime when an in-flight tile can be decoded and presented', async () => {
    const { renderer, context } = createRenderer({ readiness: 'immediate' });
    const decodedContext = createMockContext();
    vi.spyOn(document, 'createElement').mockReturnValue({ getContext: () => decodedContext } as any);
    const image = createImage('demand');
    const world = new World(100, 100);
    const object = new WorldObject();
    object.applyProps({ id: 'image-object', width: 100, height: 100 });
    object.appendChild(image);
    world.appendChild(object);

    const request = deferred<HTMLImageElement>();
    vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'demand',
      release: vi.fn(),
      promise: request.promise,
    });
    const callbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => callbacks.push(callback));

    const runtime = new Runtime(renderer, world, { x: 0, y: 0, width: 100, height: 100, scale: 1 }, [],
      { frameMode: 'demand' });
    try {
      expect(renderer.pendingUpdate()).toBe(true);
      expect(callbacks).toHaveLength(0);

      request.resolve({ naturalWidth: 100, naturalHeight: 100 } as HTMLImageElement);
      await renderer.currentTask;
      expect(callbacks).toHaveLength(1);

      callbacks.shift()!(performance.now());
      expect(callbacks).toHaveLength(1);
      callbacks.shift()!(performance.now());
      await renderer.currentTask;
      expect(callbacks).toHaveLength(1);
      callbacks.shift()!(performance.now());

      expect(decodedContext.drawImage).toHaveBeenCalledOnce();
      expect(context.drawImage).toHaveBeenCalledOnce();
      expect(callbacks).toHaveLength(0);
      expect(renderer.pendingUpdate()).toBe(false);
    } finally {
      runtime.dispose();
    }
  });
  test.each([false, true])('disposing one image preserves a shared bitmap (lruCache: %s)', (lruCache) => {
    const { renderer, context } = createRenderer({ readiness: 'immediate', lruCache });
    const first = createImage('shared-first');
    const second = createImage('shared-second');
    second.uri = first.uri;
    const tile = { width: 100, height: 100 } as HTMLCanvasElement;
    renderer.hostCache.set(`${first.uri}::100x100`, tile);
    renderer.paint(first, 0, 0, 0, 100, 100);
    renderer.paint(second, 0, 0, 0, 100, 100);
    first.dispose();
    context.drawImage.mockClear();
    renderer.paint(second, 0, 0, 0, 100, 100);
    expect(context.drawImage).toHaveBeenCalled();
    expect(tile.width).toBe(100);
    expect(renderer.loadingQueue).toHaveLength(0);
    renderer.reset();
  });

  test('retains a bounded bitmap across a scene unmount and remount', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const first = createImage('retained-first');
    const second = createImage('retained-second');
    second.uri = first.uri;
    const tile = { width: 100, height: 100 } as HTMLCanvasElement;
    renderer.hostCache.set(`${first.uri}::100x100`, tile);
    renderer.paint(first, 0, 0, 0, 100, 100);
    first.dispose();
    renderer.paint(second, 0, 0, 0, 100, 100);
    expect(second.__host.canvas.isTileLoaded(0)).toBe(true);
    expect(renderer.loadingQueue).toHaveLength(0);
    renderer.reset();
    expect(tile.width).toBe(0);
  });

  test('reuses a replacement cache entry without stale eviction invalidations', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('replacement');
    const key = `${image.uri}::100x100`;
    renderer.hostCache.set(key, { width: 100, height: 100 } as HTMLCanvasElement);
    renderer.hostCache.set(key, { width: 100, height: 100 } as HTMLCanvasElement);
    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(image.__host.canvas.isTileLoaded(0)).toBe(true);
    expect(renderer.loadingQueue).toHaveLength(0);
    renderer.reset();
  });

  test('resizes the staging surface during a resource handoff', () => {
    const { renderer } = createRenderer();
    const staging = { width: 0, height: 0, getContext: () => createMockContext() };
    vi.spyOn(document, 'createElement').mockReturnValue(staging as any);
    renderer.firstMeaningfulPaint = true;
    renderer.resetReadyState();
    renderer.canvas.width = 512;
    renderer.canvas.height = 384;
    renderer.beforeFrame({} as any, 16, new Float32Array([1, 0, 0, 512, 384]), defaultHookOptions as any);
    expect(staging.width).toBe(512);
    expect(staging.height).toBe(384);
    renderer.reset();
  });

  test('retains one oversized image without allowing the cache to accumulate more entries', () => {
    const { renderer } = createRenderer();
    const huge = { width: 10000, height: 10000 } as HTMLCanvasElement;
    renderer.hostCache.set('huge', huge);
    expect(renderer.hostCache.get('huge') === huge).toBe(true);
    renderer.hostCache.set('next', { width: 512, height: 512 } as HTMLCanvasElement);
    expect(renderer.hostCache.has('huge')).toBe(false);
    expect(huge.width).toBe(0);
  });
  test('drains every queued tile draw in the same frame', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const draws = Array.from({ length: 5 }, () => vi.fn());
    renderer.drawCalls.push(...draws);
    renderer.afterFrame({ objects: [], hasActiveZone: () => true } as any);
    expect(draws.every((draw) => draw.mock.calls.length === 1)).toBe(true);
    expect(renderer.drawCalls).toHaveLength(0);
  });

  test('paints the complete scene in the frame that releases its last decoded tiles', () => {
    const { renderer, context } = createRenderer();
    const image = createImage('initial');
    const world = { objects: [], hasActiveZone: () => true } as any;
    const target = new Float32Array([1, 0, 0, 100, 100]);
    try {
      renderer.paint(image, 0, 0, 0, 100, 100);
      renderer.loadingQueue.length = 0;
      const buffer = image.__host.canvas;
      const tileKey = (renderer as any).getTileKey(image, 0);
      renderer.drawCalls.push(() => {
        buffer.tiles[0] = { state: 'decoded' };
        renderer.hostCache.set(buffer.canvases[0], { width: 100, height: 100 } as HTMLCanvasElement);
        renderer.pendingTileReveals.set(tileKey, { imageBuffer: buffer, index: 0, queuedFrame: 0 });
      });
      renderer.afterFrame(world);
      expect(renderer.pendingUpdate()).toBe(true);
      expect(renderer.firstMeaningfulPaint).toBe(false);

      renderer.beforeFrame(world, 16, target, defaultHookOptions);
      renderer.paint(image, 0, 0, 0, 100, 100);
      expect(renderer.firstMeaningfulPaint).toBe(true);
      expect(context.drawImage).toHaveBeenCalledTimes(1);
      expect(renderer.fallbackRevealTimeout).toBeNull();
    } finally {
      renderer.reset();
    }
  });

  test('reuses a decoded tile for a new scene object without another request or reveal delay', () => {
    const { renderer, context } = createRenderer({ readiness: 'immediate' });
    const first = createImage('old-object');
    const next = createImage('new-object');
    next.uri = first.uri;
    const tile = document.createElement('canvas');
    tile.width = tile.height = 100;
    renderer.hostCache.set(`${first.uri}::100x100`, tile);
    const acquire = vi.spyOn(renderer.imageRequestPool, 'acquire');
    renderer.prepareLayer(next, next.points);
    renderer.paint(next, 0, 0, 0, 100, 100);
    expect(context.drawImage).toHaveBeenCalled();
    expect(context.drawImage.mock.calls[0][0] === tile).toBe(true);
    expect(acquire).not.toHaveBeenCalled();
    expect(renderer.loadingQueue).toHaveLength(0);
    expect(next.__host.canvas.tiles[0].skipFade).toBe(true);
  });

  test('idle cancels pending loads, preserves tiles, and resumes without errors or retries', async () => {
    const onImageError = vi.fn();
    const { renderer } = createRenderer({ readiness: 'immediate', onImageError });
    const image = createImage('idle-request');
    renderer.prepareLayer(image, image.points);
    renderer.visible = [image];
    const cachedTile = document.createElement('canvas');
    renderer.hostCache.set('loaded-tile', cachedTile);
    const firstLoad = deferred<HTMLImageElement>();
    const secondLoad = deferred<HTMLImageElement>();
    const createRequest = vi
      .spyOn(renderer.imageRequestPool as any, 'createRequest')
      .mockImplementationOnce(() => firstLoad.promise)
      .mockImplementationOnce(() => secondLoad.promise);

    renderer.schedulePaintToCanvas(image.__host.canvas, image, 0, 0);
    renderer._worker();
    const firstTask = renderer.currentTask;
    renderer.setIdle(true);
    expect(renderer.inFlightImageLoads.size).toBe(0);
    expect(renderer.hostCache.get('loaded-tile')).toBe(cachedTile);
    expect(renderer.pendingUpdate()).toBe(false);
    expect(renderer.schedulePaintToCanvas(image.__host.canvas, image, 0, 0)).toBe(false);
    renderer.doOffscreenWork();
    expect(createRequest).toHaveBeenCalledTimes(1);

    renderer.setIdle(false);
    expect(renderer.schedulePaintToCanvas(image.__host.canvas, image, 0, 0)).toBe(true);
    renderer._worker();
    const secondTask = renderer.currentTask;
    firstLoad.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await firstTask;
    expect(renderer.inFlightImageLoads.size).toBe(1);
    secondLoad.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await secondTask;
    expect(renderer.loadingQueue).toHaveLength(1);
    expect(renderer.loadingQueue[0].kind).toBe('decode');
    expect(image.__host.canvas.tiles[0].attempts || 0).toBe(0);
    expect(onImageError).not.toHaveBeenCalled();
    renderer.reset();
  });

  test.each([false, true])('reset releases tile canvases and allows images to reload (lruCache: %s)', (lruCache) => {
    const { renderer } = createRenderer({ readiness: 'immediate', lruCache });
    const image = createImage('reset-loaded');
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'tile';
    buffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() };
    const tile = document.createElement('canvas');
    tile.width = tile.height = 100;
    renderer.hostCache.set('tile', tile);
    renderer.visible = renderer.previousVisible = [image];
    renderer.pendingDrawCall = true;

    renderer.reset();
    renderer.reset();

    expect(renderer.hostCache.get('tile')).toBeUndefined();
    expect([tile.width, tile.height]).toEqual([0, 0]);
    expect(renderer.visible).toEqual([]);
    expect(renderer.previousVisible).toEqual([]);
    expect(renderer.pendingUpdate()).toBe(false);
    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(renderer.loadingQueue).toHaveLength(1);
    renderer.reset();
  });

  test('sequential viewers release source images without affecting an active viewer', async () => {
    const { renderer: active } = createRenderer();
    const source = { naturalWidth: 100 } as HTMLImageElement;
    vi.spyOn(active.imageRequestPool as any, 'createRequest').mockResolvedValue(source);
    const activeRequest = active.imageRequestPool.acquire('https://example.org/shared.jpg', 'active');
    await activeRequest.promise;

    for (let index = 0; index < 60; index++) {
      const { renderer } = createRenderer();
      const createRequest = vi.spyOn(renderer.imageRequestPool as any, 'createRequest').mockResolvedValue(source);
      for (const url of ['https://example.org/shared.jpg', `https://example.org/${index}.jpg`]) {
        const request = renderer.imageRequestPool.acquire(url, 'viewer');
        await request.promise;
        request.release();
      }
      renderer.reset();
      expect(createRequest).toHaveBeenCalledTimes(2);
      expect((renderer.imageRequestPool as any).inFlight.size).toBe(0);
      expect((renderer.imageRequestPool as any).knownConsumers.size).toBe(0);
    }

    await expect(activeRequest.promise).resolves.toBe(source);
    expect(source.naturalWidth).toBe(100);
    active.reset();
  });

  test.each(['resolve', 'reject'])('ignores a request that settles after reset: %s', async (outcome) => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('reset-pending');
    renderer.prepareLayer(image, image.points);
    renderer.visible = [image];
    const d = deferred<HTMLImageElement>();
    const release = vi.fn();
    const acquire = vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'old',
      release,
      promise: d.promise,
    });
    renderer.schedulePaintToCanvas(image.__host.canvas, image, 0, 0, false);
    renderer._worker();
    const oldTask = renderer.currentTask;
    renderer.reset();

    // Reuse the same renderer and image before the old request settles.
    const replacement = deferred<HTMLImageElement>();
    const replacementRelease = vi.fn();
    acquire.mockReturnValue({ requestKey: 'new', release: replacementRelease, promise: replacement.promise });
    renderer.visible = [image];
    expect(renderer.schedulePaintToCanvas(image.__host.canvas, image, 0, 0, false)).toBe(true);
    renderer._worker();
    const newTask = renderer.currentTask;
    if (outcome === 'resolve') d.resolve({ naturalWidth: 100 } as HTMLImageElement);
    else d.reject(new Error('late failure'));
    await oldTask;

    expect(release).toHaveBeenCalledTimes(1);
    expect(replacementRelease).not.toHaveBeenCalled();
    expect(renderer.tasksRunning).toBe(1);
    expect(renderer.loadingQueue).toHaveLength(0);
    expect(renderer.inFlightImageLoads.size).toBe(1);
    renderer.reset();
    replacement.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await newTask;
    expect(renderer.pendingUpdate()).toBe(false);
  });

  test('inactive loaded layer draws without requesting new load', () => {
    const { renderer, context } = createRenderer({ readiness: 'immediate' });
    const image = createImage('fallback');
    setCompositeState(image, false);

    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'fallback-0';
    buffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() };
    const cachedCanvas = {} as HTMLCanvasElement;
    renderer.hostCache.set('fallback-0', cachedCanvas);

    const scheduleSpy = vi.spyOn(renderer, 'schedulePaintToCanvas');
    renderer.paint(image, 0, 0, 0, 100, 100);

    expect(scheduleSpy).not.toHaveBeenCalled();
    expect(context.drawImage).toHaveBeenCalledTimes(1);
    expect(context.drawImage.mock.calls[0][0]).toBe(cachedCanvas);
  });

  test('active layer requests missing tile and then overdraws fallback when decoded', () => {
    const { renderer, context } = createRenderer({ readiness: 'immediate' });
    const fallback = createImage('fallback');
    const active = createImage('active');
    setCompositeState(fallback, false);
    setCompositeState(active, true);

    renderer.prepareLayer(fallback, fallback.points);
    renderer.prepareLayer(active, active.points);

    const fallbackBuffer = fallback.__host.canvas;
    fallbackBuffer.canvases[0] = 'fallback-0';
    fallbackBuffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() };
    const fallbackCanvas = {} as HTMLCanvasElement;
    renderer.hostCache.set('fallback-0', fallbackCanvas);

    const activeBuffer = active.__host.canvas;
    const scheduleSpy = vi.spyOn(renderer, 'schedulePaintToCanvas');

    renderer.paint(fallback, 0, 0, 0, 100, 100);
    renderer.paint(active, 0, 0, 0, 100, 100);

    expect(scheduleSpy).toHaveBeenCalledTimes(1);
    expect(context.drawImage).toHaveBeenCalledTimes(1);

    activeBuffer.canvases[0] = 'active-0';
    activeBuffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() };
    const activeCanvas = {} as HTMLCanvasElement;
    renderer.hostCache.set('active-0', activeCanvas);

    renderer.paint(fallback, 0, 0, 0, 100, 100);
    renderer.paint(active, 0, 0, 0, 100, 100);

    expect(context.drawImage).toHaveBeenCalledTimes(3);
    expect(context.drawImage.mock.calls[1][0]).toBe(fallbackCanvas);
    expect(context.drawImage.mock.calls[2][0]).toBe(activeCanvas);
  });

  test('loads lower-quality composite layer first even when tile priority differs', () => {
    const { renderer } = createRenderer({ readiness: 'immediate', imageLoading: { maxConcurrentRequests: 1 } });
    const acquire = vi.spyOn(renderer.imageRequestPool, 'acquire').mockImplementation((url: string) => ({
      requestKey: url,
      release: vi.fn(),
      promise: new Promise(() => {}),
    }));

    const high = new SingleImage();
    high.applyProps({
      id: 'high',
      uri: 'https://example.com/high.jpg',
      target: { width: 100, height: 100 },
      display: { width: 400, height: 400 },
      style: { opacity: 1 },
    } as any);

    const low = new SingleImage();
    low.applyProps({
      id: 'low',
      uri: 'https://example.com/low.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);

    const compositeParent = {
      renderOptions: {
        layerPolicy: 'always-blend',
        loadingBias: 'balanced',
        prefetchRadius: 1,
        fadeInMs: 0,
        fadeFallbackTiles: false,
        fadeOnLayerChange: false,
        clipToBounds: false,
      },
      isImageActive: () => true,
    } as any;
    high.__parent = compositeParent;
    low.__parent = compositeParent;

    renderer.prepareLayer(high, high.points);
    renderer.prepareLayer(low, low.points);
    (renderer as any).visible = [high, low];

    renderer.schedulePaintToCanvas(high.__host.canvas, high, 0, 0, false);
    renderer.schedulePaintToCanvas(low.__host.canvas, low, 0, 1000, false);
    renderer.afterFrame({
      hasActiveZone: () => true,
      getObjects: () => [],
    } as any);

    expect(acquire).toHaveBeenCalledTimes(1);
    expect(acquire.mock.calls[0][0]).toBe('https://example.com/low.jpg');
  });

  test('restores canvas state on early returns (opacity and first-meaningful-paint)', () => {
    const { renderer, context } = createRenderer();

    const transparent = createImage('transparent', 30, 0);
    renderer.prepareLayer(transparent, transparent.points);
    renderer.paint(transparent, 0, 0, 0, 100, 100);
    expect(context.restore).toHaveBeenCalledTimes(1);
    expect(context.globalAlpha).toBe(1);

    const notReady = createImage('not-ready', 45, 1);
    renderer.prepareLayer(notReady, notReady.points);
    renderer.paint(notReady, 0, 0, 0, 100, 100);
    expect(context.restore).toHaveBeenCalledTimes(2);
    expect(context.globalAlpha).toBe(1);
  });

  test('balanced prefetch ring is capped and concurrency is bounded', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    expect(renderer.parallelTasks).toBe(resolveImageLoadingConfig().maxConcurrentRequests);

    const tiled = TiledImage.fromTile(
      'https://example.org/tiled',
      { width: 1000, height: 1000 },
      { width: 100, height: 100 },
      1
    );
    setCompositeState(tiled, true, { loadingBias: 'speed', prefetchRadius: 3 });
    renderer.prepareLayer(tiled, tiled.points);
    const buffer = tiled.__host.canvas;

    const spy = vi.spyOn(renderer, 'schedulePaintToCanvas').mockImplementation(() => true);
    (renderer as any).schedulePrefetchNeighbours(buffer, tiled, 55, 10);

    expect(spy).toHaveBeenCalledTimes(renderer.maxPrefetchPerFrame);
    expect((renderer as any).framePrefetchCount).toBe(renderer.maxPrefetchPerFrame);
  });

  test('pendingUpdate stays true while a rendered tile is still fading', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('fade');
    setCompositeState(image, true, { fadeInMs: 1000 });

    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'fade-0';
    buffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() };
    renderer.hostCache.set('fade-0', {} as HTMLCanvasElement);

    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('resetImageFadeState re-arms fade for already decoded visible tiles', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('reset-fade');
    setCompositeState(image, true, { fadeInMs: 1000 });

    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'reset-fade-0';
    buffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() - 5000, skipFade: true };
    renderer.hostCache.set('reset-fade-0', {} as HTMLCanvasElement);

    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.resetImageFadeState();

    expect(buffer.tiles[0].skipFade).toBe(false);
    expect(buffer.tiles[0].loadedAt).toBeGreaterThan(performance.now() - 100);
    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('starts fade timing on first visible draw instead of decode time', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('visible-fade-start');
    setCompositeState(image, true, { fadeInMs: 300 });

    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'visible-fade-start-0';
    buffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() - 5000 };
    renderer.hostCache.set('visible-fade-start-0', {} as HTMLCanvasElement);

    renderer.paint(image, 0, 0, 0, 100, 100);

    expect(buffer.tiles[0].fadeStartedAt).toBeGreaterThan(performance.now() - 100);
    expect((renderer as any).hasTilesFading).toBe(true);
  });

  test('fades a newly active layer even when the tile was decoded earlier', () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('active-layer-fade');
    setCompositeState(image, true, { fadeInMs: 1000, fadeOnLayerChange: true, activatedAt: performance.now() - 20 });

    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'active-layer-fade-0';
    buffer.tiles[0] = { state: 'decoded', loadedAt: performance.now() - 5000 };
    renderer.hostCache.set('active-layer-fade-0', {} as HTMLCanvasElement);

    renderer.paint(image, 0, 0, 0, 100, 100);

    expect((renderer as any).hasTilesFading).toBe(true);
    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('clips composite layers to parent bounds when clipToBounds is enabled', () => {
    const { renderer, context } = createRenderer({ readiness: 'immediate' });
    const image = createImage('clip-layer');
    setCompositeState(image, true, { clipToBounds: true });

    renderer.prepareLayer(image, new Float32Array([1, 10, 20, 110, 120]) as any);
    renderer.finishLayer();

    expect(context.rect).toHaveBeenCalledWith(10, 20, 100, 100);
    expect(context.clip).toHaveBeenCalledTimes(1);
  });

  test('uses adaptive defaults unless explicit imageLoading overrides are set', () => {
    const expected = resolveImageLoadingConfig();
    const auto = createRenderer({ readiness: 'immediate' }).renderer;
    expect(auto.parallelTasks).toBe(expected.maxConcurrentRequests);
    expect(auto.maxPrefetchPerFrame).toBe(expected.maxPrefetchPerFrame);

    const manual = createRenderer({
      readiness: 'immediate',
      imageLoading: { maxConcurrentRequests: 9, maxPrefetchPerFrame: 4 },
    }).renderer;
    expect(manual.parallelTasks).toBe(9);
    expect(manual.maxPrefetchPerFrame).toBe(4);
  });

  test('retries failed tile requests with backoff and emits error metadata', async () => {
    const onImageError = vi.fn();
    const { renderer } = createRenderer({
      readiness: 'immediate',
      onImageError,
      imageLoading: {
        maxAttempts: 3,
        baseDelayMs: 100,
        maxDelayMs: 100,
        jitterRatio: 0,
        errorRetryIntervalMs: 1000,
      },
    });
    const image = createImage('retry');
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    (renderer as any).visible = [image];

    vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'retry',
      release: vi.fn(),
      promise: Promise.reject(new Error('network')),
    });

    for (let attempt = 1; attempt <= 3; attempt++) {
      const scheduled = renderer.schedulePaintToCanvas(buffer, image, 0, 10, false);
      expect(scheduled).toBe(true);
      const task = (renderer as any).loadingQueue.pop();
      await task.task();

      const state = buffer.tiles[0];
      expect(state.attempts).toBe(attempt);
      expect(onImageError.mock.calls[attempt - 1][0].attempt).toBe(attempt);
      expect(onImageError.mock.calls[attempt - 1][0].renderer).toBe('canvas');
      if (attempt < 3) {
        expect(state.state).toBe('idle');
        expect(onImageError.mock.calls[attempt - 1][0].willRetry).toBe(true);
      } else {
        expect(state.state).toBe('error');
        expect(onImageError.mock.calls[attempt - 1][0].willRetry).toBe(false);
      }

      // Simulate waiting for cooldown between attempts.
      state.nextRetryAt = performance.now() - 1;
    }
  });

  test('prunes stale in-flight work and avoids stale decode commit', async () => {
    const { renderer } = createRenderer({ readiness: 'immediate' });
    const image = createImage('cancel');
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    (renderer as any).visible = [image];

    const d = deferred<HTMLImageElement>();
    const release = vi.fn();
    vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'cancel',
      release,
      promise: d.promise,
    });

    renderer.schedulePaintToCanvas(buffer, image, 0, 10, false);
    const task = (renderer as any).loadingQueue.pop();
    const running = task.task();

    const tileKey = (renderer as any).getTileKey(image, 0);
    expect((renderer as any).inFlightImageLoads.has(tileKey)).toBe(true);

    (renderer as any).requiredTileKeys.clear();
    (renderer as any).requiredPrefetchTileKeys.clear();
    (renderer as any).pruneStaleTileWork();
    expect(release).toHaveBeenCalledTimes(1);

    d.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await running;

    expect((renderer as any).loadingQueue.length).toBe(0);
    expect(buffer.tiles[0].state).toBe('idle');
  });

  test('batches decoded tile reveal across consecutive frames', () => {
    const { renderer } = createRenderer({
      readiness: 'immediate',
      imageLoading: { revealDelayFrames: 1, revealBatchWindowFrames: 1 },
    });
    const image = createImage('batched');
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    const tileKey = (renderer as any).getTileKey(image, 0);

    buffer.tiles[0] = { state: 'decoded', loadedAt: undefined };
    (renderer as any).pendingTileReveals.set(tileKey, {
      imageBuffer: buffer,
      index: 0,
      queuedFrame: 0,
    });

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    expect(buffer.tiles[0].loadedAt).toBeTypeOf('number');
  });

  test.each([false, true])('loading probes preserve a decoded tile awaiting reveal (prefetch: %s)', (prefetch) => {
    const { renderer } = createRenderer({
      readiness: 'immediate',
      imageLoading: { revealDelayFrames: 1, revealBatchWindowFrames: 1 },
    });
    const image = createImage('pending-probe');
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    const tileKey = (renderer as any).getTileKey(image, 0);
    buffer.tiles[0] = { state: 'decoded', loadedAt: undefined };
    renderer.pendingTileReveals.set(tileKey, { imageBuffer: buffer, index: 0, queuedFrame: 0 });

    expect(renderer.schedulePaintToCanvas(buffer, image, 0, 0, prefetch)).toBe(false);
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    expect(buffer.tiles[0].loadedAt).toBeTypeOf('number');
    renderer.reset();
  });

  test('reveals visible tiles while another request is still pending', () => {
    vi.useFakeTimers();
    const { renderer } = createRenderer();
    try {
      renderer.visible = [createImage('visible')];
      renderer.tasksRunning = 1;
      expect(renderer.pendingUpdate()).toBe(true);
      vi.advanceTimersByTime(1000);
      expect(renderer.firstMeaningfulPaint).toBe(true);
      expect(renderer.pendingUpdate()).toBe(true);
      expect(renderer.fallbackRevealTimeout).toBeNull();
    } finally {
      renderer.reset();
      vi.useRealTimers();
    }
  });

  test('pendingUpdate remains active while tile reveals are queued', () => {
    const { renderer } = createRenderer({
      readiness: 'immediate',
      imageLoading: { revealDelayFrames: 2, revealBatchWindowFrames: 1 },
    });
    const image = createImage('pending-reveal');
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    const tileKey = (renderer as any).getTileKey(image, 0);
    buffer.tiles[0] = { state: 'decoded', loadedAt: undefined };
    (renderer as any).pendingTileReveals.set(tileKey, {
      imageBuffer: buffer,
      index: 0,
      queuedFrame: 1,
    });

    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('skips fade for quickly loaded tiles', () => {
    const { renderer } = createRenderer({
      readiness: 'immediate',
      imageLoading: { skipFadeIfLoadedWithinMs: 500, revealDelayFrames: 0, revealBatchWindowFrames: 0 },
    });
    const image = createImage('quick-fade-skip');
    setCompositeState(image, true, { fadeInMs: 1000 });
    renderer.prepareLayer(image, image.points);
    const buffer = image.__host.canvas;
    buffer.canvases[0] = 'quick-fade-skip-0';
    renderer.hostCache.set('quick-fade-skip-0', {} as HTMLCanvasElement);
    buffer.tiles[0] = {
      state: 'decoded',
      requestedAt: performance.now() - 20,
      loadedAt: performance.now(),
      skipFade: true,
    };

    renderer.paint(image, 0, 0, 0, 100, 100);
    expect((renderer as any).hasTilesFading).toBe(false);
  });

  test('resetReadyState clears first meaningful paint in non-immediate mode', () => {
    const { renderer } = createRenderer();
    renderer.firstMeaningfulPaint = true;
    vi.spyOn(document, 'createElement').mockReturnValue({
      width: 256,
      height: 256,
      getContext: () => createMockContext(),
    } as any);

    renderer.resetReadyState();

    expect(renderer.firstMeaningfulPaint).toBe(false);
  });

  test('keeps the complete presentation while a replacement scene is not ready', () => {
    const { renderer, context } = createRenderer();
    const stagingContext = createMockContext();
    const staging = { width: 256, height: 256, getContext: () => stagingContext };
    vi.spyOn(document, 'createElement').mockReturnValue(staging as any);
    renderer.firstMeaningfulPaint = true;
    renderer.resetReadyState();
    const world = { objects: [], hasActiveZone: () => true } as any;
    renderer.beforeFrame(world, 16, new Float32Array([1, 0, 0, 256, 256]), defaultHookOptions as any);
    renderer.afterFrame(world);
    expect(context.fillRect).not.toHaveBeenCalled();
    expect(context.clearRect).not.toHaveBeenCalled();
    expect(context.drawImage).not.toHaveBeenCalled();
    renderer.visible = [createImage('ready')];
    renderer.firstMeaningfulPaint = true;
    renderer.afterFrame(world);
    expect(context.drawImage).toHaveBeenCalledOnce();
    expect(context.drawImage.mock.calls[0][0] === staging).toBe(true);
    expect(renderer.ctx).toBe(context);
  });

  test('defers staged presentation while the viewer has zero dimensions during a story transition', () => {
    const { renderer, context } = createRenderer();
    const staging = { width: 256, height: 256, getContext: () => createMockContext() };
    vi.spyOn(document, 'createElement').mockReturnValue(staging as any);
    renderer.firstMeaningfulPaint = true;
    renderer.resetReadyState();
    renderer.canvas.width = renderer.canvas.height = 0;
    const world = { hasActiveZone: () => true } as any;
    renderer.beforeFrame(world, 16, new Float32Array([1, 0, 0, 256, 256]), defaultHookOptions as any);
    renderer.visible = [createImage('transition')];
    renderer.firstMeaningfulPaint = true;
    renderer.afterFrame(world);
    expect(context.drawImage).not.toHaveBeenCalled();
    renderer.canvas.width = renderer.canvas.height = 256;
    renderer.beforeFrame(world, 16, new Float32Array([1, 0, 0, 256, 256]), defaultHookOptions as any);
    renderer.visible = [createImage('transition')];
    renderer.afterFrame(world);
    expect(context.drawImage).toHaveBeenCalledOnce();
  });

  test('does not mark an unchanged old scene ready for a new resource key', () => {
    const { renderer } = createRenderer();
    const staging = { width: 256, height: 256, getContext: () => createMockContext() };
    vi.spyOn(document, 'createElement').mockReturnValue(staging as any);
    renderer.firstMeaningfulPaint = true;
    renderer.visible = [createImage('old-scene')];
    renderer.resetReadyState('ready-reset-key-change');
    renderer.pendingUpdate();
    expect(renderer.isReady()).toBe(false);
    const world = { objects: [], hasActiveZone: () => true } as any;
    renderer.afterFrame(world);
    renderer.pendingUpdate();
    expect(renderer.isReady()).toBe(false);
    renderer.visible = [createImage('next-scene')];
    renderer.afterFrame(world);
    renderer.pendingUpdate();
    expect(renderer.isReady()).toBe(true);
  });

  test('does not time out into a partial presentation during a slow resource handoff', () => {
    vi.useFakeTimers();
    try {
      const { renderer } = createRenderer();
      vi.spyOn(document, 'createElement').mockReturnValue({
        width: 256,
        height: 256,
        getContext: () => createMockContext(),
      } as any);
      renderer.firstMeaningfulPaint = true;
      renderer.resetReadyState('ready-reset-key-change');
      renderer.visible = [createImage('slow-replacement')];
      (renderer as any).tasksRunning = 1;
      renderer.pendingUpdate();
      vi.advanceTimersByTime(5000);
      expect(renderer.isReady()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

test('moving a massive tile window releases old canvases and pending work before reusing indices', () => {
  const { renderer } = createRenderer({ lruCache: false });
  const image = TiledImage.fromTile(
    'https://example.org/huge',
    { width: 134217728, height: 134217728 },
    { width: 256 },
    1
  );
  image.getAllPointsAt(new Float32Array([1, 0, 0, 512, 512]));
  renderer.createImageHost(image);
  const buffer = image.__host.canvas;
  const canvas = { width: 256, height: 256 } as HTMLCanvasElement;
  buffer.canvases[0] = 'old-tile';
  buffer.tiles[0] = { state: 'loading', lastRequestKey: 'old-request' };
  renderer.hostCache.set('old-tile', canvas);
  const release = vi.fn();
  renderer.inFlightImageLoads.set('old-tile', { paint: image, release } as any);
  renderer.pendingTileReveals.set('old-tile', { imageBuffer: buffer, index: 0, queuedFrame: 0 });
  renderer.loadingQueue.push({ paint: image } as any);

  image.getAllPointsAt(new Float32Array([1, 100000000, 100000000, 100001024, 100001024]));
  expect(release).toHaveBeenCalledOnce();
  expect(renderer.hostCache.size).toBe(0);
  expect(canvas.width).toBe(0);
  expect(buffer.tiles).toEqual({});
  expect(renderer.loadingQueue).toHaveLength(0);
  expect(renderer.inFlightImageLoads.size).toBe(0);
  expect(renderer.pendingTileReveals.size).toBe(0);
  expect((renderer as any).imageBuffers.size).toBe(0);
  expect(image.renderColumns).toBeLessThan(image.columns);
  expect(image.renderRows * image.renderColumns).toBe(image.points.length / 5);
  renderer.reset();
});

test.each(['map', 'warp'])(
  '%s panning releases obsolete renderer buffers and unmount releases retained windows',
  async (kind) => {
    const { renderer } = createRenderer({ lruCache: true });
    const layer =
      kind === 'map'
        ? new MapTilePyramid({
            id: 'map',
            bounds: { west: -74.3, south: 40.45, east: -73.6, north: 40.95 },
            worldWidth: 2400,
            worldHeight: 1600,
            minZoom: 8,
            maxZoom: 21,
            maxTilesPerLayer: 4096,
          })
        : new WarpedMapResource({
            id: 'warp',
            imageWidth: 6000,
            imageHeight: 4000,
            transformer: {
              type: 'affine',
              toGeo: (x, y) => [mercatorXToLongitude(0.3 + x * 1e-6), mercatorYToLatitude(0.4 + y * 1e-6)],
            },
          });
    layer._sortByScales();
    const world = new World(6000, 4000);
    const object = new WorldObject({ id: 'parent', width: 6000, height: 4000, layers: [layer] });
    world.appendChild(object);
    for (const x of [200, 600, 1000, 1400]) {
      const target = new Float32Array([1, x, 700, x + 60, 740]);
      layer.getAllPointsAt(target, undefined, 20);
      for (const update of layer.getScheduledUpdates(target, 20)) await update();
      for (const image of layer.allImages) if (!image.__host) renderer.createImageHost(image as TiledImage);
      expect((renderer as any).imageBuffers.size).toBe(layer.allImages.length);
    }
    const current = layer.allImages[0];
    const buffer = current.__host.canvas;
    const canvas = { width: 256, height: 256 } as HTMLCanvasElement;
    buffer.canvases[0] = 'retained';
    renderer.hostCache.set('retained', canvas);
    world.removeChild(object);
    expect((renderer as any).imageBuffers.size).toBe(0);
    expect(renderer.hostCache.size).toBe(1);
    expect(renderer.invalidated).toHaveLength(0);
    expect(canvas.width).toBe(256);
    expect(current.__host).toBeUndefined();
    renderer.reset();
    expect(renderer.hostCache.size).toBe(0);
    expect(canvas.width).toBe(0);
  }
);

test('retired scenes stay within the bitmap budget without accumulating eviction keys', () => {
  const { renderer } = createRenderer({ readiness: 'immediate' });
  for (let i = 0; i < 100; i++) {
    const image = createImage(`retired-${i}`);
    const key = `${image.uri}::100x100`;
    renderer.hostCache.set(key, { width: 512, height: 512 } as HTMLCanvasElement);
    renderer.paint(image, 0, 0, 0, 100, 100);
    image.dispose();
  }
  expect(renderer.hostCache.size).toBe(64);
  expect(renderer.invalidated).toHaveLength(0);
  expect((renderer as any).imageBuffers.size).toBe(0);
  renderer.reset();
  expect(renderer.hostCache.size).toBe(0);
});

test('visible tiles survive an over-budget viewport and release excess bitmaps after panning away', () => {
  const { renderer } = createRenderer({ readiness: 'immediate' });
  const world = { hasActiveZone: () => true } as any;
  const target = new Float32Array([1, 0, 0, 256, 256]);
  const images = Array.from({ length: 20 }, (_, index) => {
    const image = createImage(`working-set-${index}`);
    image.display.points = new Float32Array([1, 0, 0, 1024, 1024]);
    return image;
  });
  const schedule = vi.spyOn(renderer, 'schedulePaintToCanvas').mockReturnValue(false);
  renderer.beforeFrame(world, 16, target, defaultHookOptions as any);
  for (const image of images) renderer.paint(image, 0, 0, 0, 100, 100);
  // Network/decode commits happen after painting has identified the full visible set.
  for (const image of images) {
    const buffer = image.__host.canvas;
    renderer.hostCache.set(buffer.canvases[0], { width: 1024, height: 1024 } as HTMLCanvasElement);
    buffer.tiles[0] = { state: 'decoded', skipFade: true };
  }
  renderer.afterFrame(world);
  expect(renderer.hostCache.size).toBe(20);

  schedule.mockClear();
  renderer.beforeFrame(world, 16, target, defaultHookOptions as any);
  for (const image of images) renderer.paint(image, 0, 0, 0, 100, 100);
  renderer.afterFrame(world);
  expect(schedule).not.toHaveBeenCalled();
  expect(renderer.hostCache.size).toBe(20);
  schedule.mockRestore();
  expect(renderer.schedulePaintToCanvas(images[0].__host.canvas, images[0], 0, 1, true)).toBe(false);

  renderer.beforeFrame(world, 16, target, defaultHookOptions as any);
  renderer.afterFrame(world);
  expect(renderer.hostCache.size).toBe(16);
  renderer.reset();
  expect(renderer.hostCache.size).toBe(0);
});
