import { resolveComparisonClip } from '../../modules/comparison/geometry';
/** @vitest-environment happy-dom */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { WebGLRenderer } from '../../modules/webgl-renderer/webgl-renderer';
import { ImageRequestCancelledError } from '../../modules/shared/image-request-pool';
import { CompositeResource } from '../../spacial-content/composite-resource';
import { ImageTexture } from '../../spacial-content/image-texture';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';

function createMockCanvas() {
  return {
    width: 0,
    height: 0,
    clientWidth: 100,
    clientHeight: 100,
    style: { filter: '' },
    getBoundingClientRect: () => ({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      width: 100,
      height: 100,
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getContext: vi.fn(),
  } as any as HTMLCanvasElement;
}

function createMockGL(canvas: HTMLCanvasElement) {
  return {
    FRAGMENT_SHADER: 1,
    VERTEX_SHADER: 2,
    COMPILE_STATUS: 3,
    LINK_STATUS: 4,
    ARRAY_BUFFER: 5,
    STATIC_DRAW: 6,
    STREAM_DRAW: 25,
    COLOR_BUFFER_BIT: 7,
    TEXTURE_2D: 8,
    UNPACK_FLIP_Y_WEBGL: 9,
    RGBA: 10,
    UNSIGNED_BYTE: 11,
    TEXTURE_MAG_FILTER: 12,
    TEXTURE_MIN_FILTER: 13,
    TEXTURE_WRAP_T: 14,
    TEXTURE_WRAP_S: 15,
    LINEAR: 16,
    CLAMP_TO_EDGE: 17,
    FLOAT: 18,
    TRIANGLES: 19,
    BLEND: 20,
    SRC_ALPHA: 21,
    ONE_MINUS_SRC_ALPHA: 22,
    SCISSOR_TEST: 23,
    ONE: 24,
    canvas,
    createShader: vi.fn(() => ({})),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => true),
    getShaderInfoLog: vi.fn(() => ''),
    deleteShader: vi.fn(),
    createProgram: vi.fn(() => ({})),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => true),
    getProgramInfoLog: vi.fn(() => ''),
    deleteProgram: vi.fn(),
    getAttribLocation: vi.fn(() => 0),
    getUniformLocation: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    viewport: vi.fn(),
    clearColor: vi.fn(),
    clear: vi.fn(),
    scissor: vi.fn(),
    useProgram: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    blendFunc: vi.fn(),
    blendFuncSeparate: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    uniform2f: vi.fn(),
    uniform4f: vi.fn(),
    uniform1f: vi.fn(),
    createTexture: vi.fn(() => ({})),
    deleteTexture: vi.fn(),
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texImage2D: vi.fn(),
    texParameteri: vi.fn(),
    uniform1i: vi.fn(),
    drawArrays: vi.fn(),
  } as any;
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(count = 6) {
  for (let i = 0; i < count; i++) {
    await Promise.resolve();
  }
}

describe('WebGLRenderer fallback events', () => {
  test('uses a viewport half-plane independently of rotated crop clipping and clears it for shared content', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas); canvas.getContext = vi.fn(() => gl);
    const renderer = new WebGLRenderer(canvas, { dpi: 2 });
    const clip = resolveComparisonClip({ angle: 35, position: 0.6 }, 200, 100, 'second');
    renderer.prepareLayer({ __owner: { value: undefined } } as any, undefined, { viewportClip: clip });
    expect(gl.uniform4f).toHaveBeenLastCalledWith(renderer.uniforms.comparison, clip.normal.x, clip.normal.y, clip.distance, -1);
    expect(gl.uniform2f).toHaveBeenCalledWith(renderer.uniforms.comparisonViewport, 2, canvas.height);
    renderer.prepareLayer({ __owner: { value: undefined } } as any);
    expect(gl.uniform4f).toHaveBeenLastCalledWith(renderer.uniforms.comparison, 0, 0, 0, 0);
    renderer.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('shares the download but uploads every visible placement of the same image', async () => {
    const canvas = createMockCanvas();
    canvas.getContext = vi.fn(() => createMockGL(canvas));
    const renderer = new WebGLRenderer(canvas);
    const load = vi.spyOn(renderer.imageRequestPool as any, 'createRequest')
      .mockResolvedValue({ naturalWidth: 100, naturalHeight: 100 });
    const images = Array.from({ length: 3 }, () =>
      new SingleImage({ uri: 'https://example.org/shared.jpg', width: 100, height: 100 })
    );
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    for (const [index, image] of images.entries()) {
      renderer.prepareLayer(image);
      renderer.paint(image, 0, index * 100, 0, 100, 100);
      renderer.finishLayer();
    }
    renderer.afterFrame();
    await vi.waitFor(() => {
      for (const image of images) expect(image.__host.webgl.textures[0]).toBeDefined();
    });
    expect(load).toHaveBeenCalledOnce();
    renderer.dispose();
  });

  test('does not retain source images across viewers', async () => {
    for (let index = 0; index < 2; index++) {
      const canvas = createMockCanvas();
      canvas.getContext = vi.fn(() => createMockGL(canvas));
      const renderer = new WebGLRenderer(canvas);
      const createRequest = vi
        .spyOn(renderer.imageRequestPool as any, 'createRequest')
        .mockResolvedValue({ naturalWidth: 100 });
      const request = renderer.imageRequestPool.acquire('https://example.org/shared.jpg', 'viewer');
      await request.promise;
      request.release();
      renderer.reset();
      expect(createRequest).toHaveBeenCalledTimes(1);
      expect((renderer.imageRequestPool as any).inFlight.size).toBe(0);
    }
  });

  test('idle cancels pending loads and resumes without a stale upload or retry', async () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn(() => gl);
    const onImageError = vi.fn();
    const renderer = new WebGLRenderer(canvas, { onImageError });
    const image = new SingleImage();
    image.applyProps({
      uri: 'https://example.org/idle.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    } as any);
    renderer.prepareLayer(image);
    const firstLoad = deferred<HTMLImageElement>();
    const secondLoad = deferred<HTMLImageElement>();
    const createRequest = vi
      .spyOn(renderer.imageRequestPool as any, 'createRequest')
      .mockImplementationOnce(() => firstLoad.promise)
      .mockImplementationOnce(() => secondLoad.promise);
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();
    expect(createRequest).toHaveBeenCalledTimes(1);
    renderer.setIdle(true);
    expect(renderer.inFlightImageLoads.size).toBe(0);
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();
    expect(createRequest).toHaveBeenCalledTimes(1);
    expect(renderer.pendingUpdate()).toBe(false);

    renderer.setIdle(false);
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();
    expect(createRequest).toHaveBeenCalledTimes(2);
    firstLoad.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await flushMicrotasks(12);
    expect(gl.texImage2D).not.toHaveBeenCalled();
    expect(renderer.inFlightImageLoads.size).toBe(1);
    secondLoad.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await flushMicrotasks(12);
    expect(gl.texImage2D).toHaveBeenCalledTimes(1);
    const texture = image.__host.webgl.textures[0];
    renderer.setIdle(true);
    expect(image.__host.webgl.textures[0]).toBe(texture);
    expect(onImageError).not.toHaveBeenCalled();
    renderer.reset();
  });

  test('emits webgl-context-unavailable when context creation fails', () => {
    const canvas = createMockCanvas();
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return null;
      }
      return null as any;
    });

    const onFatalImageError = vi.fn();
    expect(() => {
      new WebGLRenderer(canvas, { onFatalImageError });
    }).toThrow('WebGL2 context unavailable');

    expect(onFatalImageError).toHaveBeenCalledTimes(1);
    expect(onFatalImageError.mock.calls[0][0].reason).toBe('webgl-context-unavailable');
  });

  test('emits recoverable image error without fallback when image request fails', async () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const onFatalImageError = vi.fn();
    const onImageError = vi.fn();
    const renderer = new WebGLRenderer(canvas, {
      onFatalImageError,
      onImageError,
      imageLoading: { maxAttempts: 1, errorRetryIntervalMs: 5000 },
    });
    vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'test',
      release: vi.fn(),
      promise: Promise.reject(new Error('load failed')),
    });
    const image = new SingleImage();
    image.applyProps({
      uri: 'https://example.com/no-cors.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    });

    renderer.prepareLayer(image);
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();
    await Promise.resolve();
    await Promise.resolve();

    expect(onFatalImageError).not.toHaveBeenCalled();
    expect(onImageError).toHaveBeenCalledTimes(1);
    expect(onImageError.mock.calls[0][0].renderer).toBe('webgl');
    expect(onImageError.mock.calls[0][0].severity).toBe('recoverable');
    expect(onImageError.mock.calls[0][0].contentId).toBe(image.id);
    expect(onImageError.mock.calls[0][0].willRetry).toBe(false);
  });

  test('can preserve legacy image-load fallback behaviour when enabled', async () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const onFatalImageError = vi.fn();
    const renderer = new WebGLRenderer(canvas, {
      onFatalImageError,
      fallbackOnImageLoadError: true,
      imageLoading: { maxAttempts: 1 },
    });
    vi.spyOn(renderer.imageRequestPool, 'acquire').mockReturnValue({
      requestKey: 'test',
      release: vi.fn(),
      promise: Promise.reject(new Error('load failed')),
    });

    const image = new SingleImage();
    image.applyProps({
      uri: 'https://example.com/no-cors.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    });

    renderer.prepareLayer(image);
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();
    await Promise.resolve();
    await Promise.resolve();

    expect(onFatalImageError).toHaveBeenCalledTimes(1);
    expect(onFatalImageError.mock.calls[0][0].reason).toBe('image-cors-or-load');
  });

  test('emits teximage-security when texImage2D throws', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    gl.texImage2D = vi.fn(() => {
      throw new Error('SecurityError');
    });
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const onFatalImageError = vi.fn();
    const renderer = new WebGLRenderer(canvas, { onFatalImageError });
    const texture = new ImageTexture();
    texture.applyProps({
      id: 'texture-1',
      target: { width: 64, height: 64 },
      getTexture: () => ({ source: document.createElement('canvas'), hash: 1 }),
    });

    renderer.prepareLayer(texture);

    expect(onFatalImageError).toHaveBeenCalledTimes(1);
    expect(onFatalImageError.mock.calls[0][0].reason).toBe('teximage-security');
    expect(onFatalImageError.mock.calls[0][0].contentId).toBe('texture-1');
  });

  test('uses HiDPI backing size with CSS-space resolution uniform', () => {
    const canvas = createMockCanvas();
    Object.defineProperties(canvas, { clientWidth: { value: 120 }, clientHeight: { value: 80 } });
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 2 });
    expect(canvas.width).toBe(240);
    expect(canvas.height).toBe(160);

    renderer.beforeFrame({} as any, 16, {} as any, {
      ...defaultHookOptions,
    });

    expect(gl.uniform2f).toHaveBeenCalledWith(renderer.uniforms.resolution, 120, 80);
  });

  test('uses separate alpha blending so tile fades do not leak atlas background', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    new WebGLRenderer(canvas, { dpi: 1 });

    expect(gl.blendFuncSeparate).toHaveBeenCalledWith(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA
    );
  });

  test('keeps pending update while tile alpha fade is in progress', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const image = new SingleImage();
    image.applyProps({
      id: 'fade-image',
      uri: 'https://example.com/fade.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        fadeInMs: 1000,
        fadeFallbackTiles: false,
      },
      isImageActive: () => true,
    } as any;

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = performance.now() - 10;

    renderer.beforeFrame({} as any, 16, {} as any, {
      ...defaultHookOptions,
    });
    renderer.paint(image, 0, 0, 0, 100, 100);

    expect(gl.uniform1f).toHaveBeenCalled();
    const alphaArg = gl.uniform1f.mock.calls[gl.uniform1f.mock.calls.length - 1][1];
    expect(alphaArg).toBeLessThan(1);
    expect(renderer.pendingUpdate()).toBe(true);
    expect(image.__host.webgl.isTileLoaded(0)).toBe(false);
    image.__host.webgl.tileState[0].fadeStartedAt = performance.now() - 2000;
    expect(image.__host.webgl.isTileLoaded(0)).toBe(true);
    image.__host.webgl.textures[0] = undefined;
    expect(image.__host.webgl.isTileLoaded(0)).toBe(false);
  });

  test('fades a newly active layer even when the texture was decoded earlier', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const image = new SingleImage();
    image.applyProps({
      id: 'active-layer-fade',
      uri: 'https://example.com/active-layer-fade.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        fadeInMs: 1000,
        fadeFallbackTiles: false,
        fadeOnLayerChange: true,
      },
      isImageActive: () => true,
      getImageActivatedAt: () => performance.now() - 20,
    } as any;

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = performance.now() - 5000;

    renderer.beforeFrame({} as any, 16, {} as any, {
      ...defaultHookOptions,
    });
    renderer.paint(image, 0, 0, 0, 100, 100);

    const alphaArg = gl.uniform1f.mock.calls[gl.uniform1f.mock.calls.length - 1][1];
    expect(alphaArg).toBeLessThan(1);
    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('clips composite layers to parent bounds when clipToBounds is enabled', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const image = new SingleImage();
    image.applyProps({
      id: 'clip-layer',
      uri: 'https://example.com/clip-layer.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        clipToBounds: true,
      },
      isImageActive: () => true,
    } as any;

    renderer.prepareLayer(image, new Float32Array([1, 5, 10, 45, 50]) as any);

    expect(gl.enable).toHaveBeenCalledWith(gl.SCISSOR_TEST);
    expect(gl.scissor).toHaveBeenCalledWith(5, 50, 40, 40);

    renderer.finishLayer();
    expect(gl.disable).toHaveBeenCalledWith(gl.SCISSOR_TEST);

    renderer.beforeFrame({} as any, 16, {} as any, {
      ...defaultHookOptions,
      viewRotation: 90,
      viewCenter: { x: 50, y: 50 },
    });
    renderer.prepareLayer(image, new Float32Array([1, 5, 10, 45, 50]) as any);
    expect(gl.uniform2f).toHaveBeenCalledWith(renderer.uniforms.viewCenter, 50, 50);
    expect(gl.uniform2f).toHaveBeenCalledWith(renderer.uniforms.viewAngle, Math.cos(Math.PI / 2), 1);
    expect(gl.uniform1f).toHaveBeenCalledWith(renderer.uniforms.viewClip, 1);
    expect(gl.uniform2f).toHaveBeenCalledWith(renderer.uniforms.clipMin, 5, 10);
    expect(gl.uniform2f).toHaveBeenCalledWith(renderer.uniforms.clipMax, 45, 50);

    // Reflected layers must use the same object-space fragment clip as rotated layers.
    // An unreflected scissor rectangle would cut tiles off on the wrong side of the screen.
    gl.scissor.mockClear();
    renderer.beforeFrame({} as any, 16, {} as any, {
      ...defaultHookOptions, viewFlip: true, viewRotation: 0, viewCenter: { x: 50, y: 50 },
    });
    renderer.prepareLayer(image, new Float32Array([1, 5, 10, 45, 50]) as any);
    expect(gl.uniform1f).toHaveBeenCalledWith(renderer.uniforms.viewFlip, -1);
    expect(gl.uniform1f).toHaveBeenCalledWith(renderer.uniforms.viewClip, 1);
    expect(gl.scissor).not.toHaveBeenCalled();
    renderer.beforeFrame({} as any, 16, {} as any, defaultHookOptions);
    expect(gl.uniform1f).toHaveBeenLastCalledWith(renderer.uniforms.viewClip, 0);
    expect(gl.uniform1f).toHaveBeenCalledWith(renderer.uniforms.viewFlip, 1);

  });

  test('does not request inactive layers but still draws cached fallback textures', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const acquire = vi.spyOn(renderer.imageRequestPool, 'acquire');
    const image = new SingleImage();
    image.applyProps({
      id: 'inactive-image',
      uri: 'https://example.com/inactive.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
      },
      isImageActive: () => false,
    } as any;

    renderer.prepareLayer(image);
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();

    expect(acquire).not.toHaveBeenCalled();
    expect(gl.drawArrays).not.toHaveBeenCalled();

    image.__host.webgl.textures[0] = {};
    renderer.paint(image, 0, 0, 0, 100, 100);

    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
  });

  test('loads lower-quality composite layer first even when tile priority differs', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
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
      },
      isImageActive: () => true,
    } as any;
    high.__parent = compositeParent;
    low.__parent = compositeParent;

    renderer.prepareLayer(high);
    renderer.prepareLayer(low);
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });

    // Intentionally enqueue the sharper layer closer to center; fallback should still load first.
    renderer.paint(high, 0, 0, 0, 100, 100);
    renderer.paint(low, 200, 200, 0, 100, 100);
    renderer.afterFrame();

    expect(acquire).toHaveBeenCalledTimes(2);
    expect(acquire.mock.calls[0][0]).toBe('https://example.com/low.jpg');
    expect(acquire.mock.calls[1][0]).toBe('https://example.com/high.jpg');
  });

  test('caps prefetch and concurrent active tile requests', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const acquire = vi.spyOn(renderer.imageRequestPool, 'acquire').mockImplementation(() => ({
      requestKey: 'test',
      release: vi.fn(),
      promise: new Promise(() => {}),
    }));
    const image = TiledImage.fromTile(
      'https://example.org/tiled-image',
      { width: 512, height: 512 },
      { width: 128, height: 128 },
      1
    );
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        loadingBias: 'speed',
        prefetchRadius: 2,
      },
      isImageActive: () => true,
    } as any;

    renderer.prepareLayer(image);
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 5, 0, 0, 100, 100);

    expect((renderer as any).tileRequestQueue.length).toBe(9);

    renderer.afterFrame();
    expect(acquire).toHaveBeenCalledTimes(6);
    expect((renderer as any).loadingCount).toBe(6);
    expect((renderer as any).tileRequestQueue.length).toBe(3);
  });

  test('keeps composite tile loading alive after a cancelled request is needed again', async () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const onFatalImageError = vi.fn();
    const renderer = new WebGLRenderer(canvas, {
      dpi: 1,
      fallbackOnImageLoadError: true,
      onFatalImageError,
      imageLoading: {
        maxAttempts: 1,
        maxConcurrentRequests: 2,
        maxPrefetchPerFrame: 0,
      },
    });
    const image = TiledImage.fromTile(
      'https://example.org/composite-image',
      { width: 200, height: 100 },
      { width: 100, height: 100 },
      1
    );
    const composite = new CompositeResource({
      id: 'composite',
      width: 200,
      height: 100,
      images: [image],
      renderOptions: {
        loadingBias: 'data',
        prefetchRadius: 0,
      },
    });
    const first = deferred<HTMLImageElement>();
    const second = deferred<HTMLImageElement>();
    const third = deferred<HTMLImageElement>();
    const releaseFirst = vi.fn(() => {
      first.reject(new ImageRequestCancelledError());
    });
    const acquire = vi
      .spyOn((renderer as any).imageRequestPool, 'acquire')
      .mockImplementationOnce(() => ({
        requestKey: 'first',
        release: releaseFirst,
        promise: first.promise,
      }))
      .mockImplementationOnce(() => ({
        requestKey: 'second',
        release: vi.fn(),
        promise: second.promise,
      }))
      .mockImplementationOnce(() => ({
        requestKey: 'third',
        release: vi.fn(),
        promise: third.promise,
      }));

    for (const update of composite.getScheduledUpdates(new Float32Array([1, 0, 0, 200, 100]) as any, 1)) {
      update();
    }
    composite.getAllPointsAt(new Float32Array([1, 0, 0, 200, 100]) as any, undefined, 1);
    renderer.prepareLayer(image);

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.afterFrame();
    await flushMicrotasks();

    const tileKey = (renderer as any).getTileKey(image, 0);
    expect(acquire).toHaveBeenCalledTimes(1);
    expect((renderer as any).inFlightImageLoads.has(tileKey)).toBe(true);

    (renderer as any).requiredTileKeys.clear();
    (renderer as any).requiredPrefetchTileKeys.clear();
    (renderer as any).pruneStaleTileWork();
    await flushMicrotasks();

    expect(releaseFirst).toHaveBeenCalledTimes(1);
    expect(image.__host.webgl.tileState[0].state).toBe('idle');
    expect((renderer as any).inFlightImageLoads.has(tileKey)).toBe(false);
    expect(onFatalImageError).not.toHaveBeenCalled();

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.paint(image, 1, 100, 0, 100, 100);
    renderer.afterFrame();
    await flushMicrotasks();

    expect(acquire).toHaveBeenCalledTimes(3);

    second.resolve({ naturalWidth: 100 } as HTMLImageElement);
    third.resolve({ naturalWidth: 100 } as HTMLImageElement);
    await flushMicrotasks();

    expect(image.__host.webgl.textures[0]).toBeDefined();
    expect(image.__host.webgl.textures[1]).toBeDefined();
    expect(image.__host.webgl.tileState[0].state).toBe('decoded');
    expect(image.__host.webgl.tileState[1].state).toBe('decoded');
    expect(onFatalImageError).not.toHaveBeenCalled();
  });

  test('holds decoded textures until batched reveal frame', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, {
      dpi: 1,
      imageLoading: { revealDelayFrames: 1, revealBatchWindowFrames: 1 },
    });
    const image = new SingleImage();
    image.applyProps({
      id: 'batched-reveal',
      uri: 'https://example.com/batched.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    } as any);

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = undefined;
    image.__host.webgl.tileState[0] = { state: 'decoded' };
    (renderer as any).pendingTileReveals.set((renderer as any).getTileKey(image, 0), {
      paint: image,
      index: 0,
      queuedFrame: 0,
    });

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    expect(image.__host.webgl.loadedAt[0]).toBeTypeOf('number');
  });

  test('pendingUpdate stays true while reveal batching is queued', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, {
      dpi: 1,
      imageLoading: { revealDelayFrames: 2, revealBatchWindowFrames: 1 },
    });
    const image = new SingleImage();
    image.applyProps({
      id: 'queued-reveal',
      uri: 'https://example.com/queued.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    } as any);

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = undefined;
    image.__host.webgl.tileState[0] = { state: 'decoded' };
    (renderer as any).pendingTileReveals.set((renderer as any).getTileKey(image, 0), {
      paint: image,
      index: 0,
      queuedFrame: 1,
    });

    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('active-only keeps loaded fallback layers visible while inactive', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const image = new SingleImage();
    image.applyProps({
      id: 'active-only-fallback',
      uri: 'https://example.com/fallback.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'active-only',
        fadeInMs: 0,
      },
      isImageActive: () => false,
    } as any;

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);

    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
  });

  test('skips fade for quickly loaded textures', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, {
      dpi: 1,
      imageLoading: { skipFadeIfLoadedWithinMs: 500 },
    });
    const image = new SingleImage();
    image.applyProps({
      id: 'quick-webgl',
      uri: 'https://example.com/quick.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        fadeInMs: 1000,
      },
      isImageActive: () => true,
    } as any;

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = performance.now();
    image.__host.webgl.tileState[0] = {
      state: 'decoded',
      requestedAt: performance.now() - 15,
      skipFade: true,
    };

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);

    const alphaArg = gl.uniform1f.mock.calls[gl.uniform1f.mock.calls.length - 1][1];
    expect(alphaArg).toBe(1);
  });

  test('resetImageFadeState re-arms fade for already decoded visible textures', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1, readiness: 'immediate' });
    const image = new SingleImage();
    image.applyProps({
      id: 'reset-webgl-fade',
      uri: 'https://example.com/reset-webgl-fade.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        fadeInMs: 1000,
      },
      isImageActive: () => true,
    } as any;

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = performance.now() - 5000;
    image.__host.webgl.tileState[0] = {
      state: 'decoded',
      skipFade: true,
    };

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    renderer.resetImageFadeState();

    expect(image.__host.webgl.tileState[0].skipFade).toBe(false);
    expect(image.__host.webgl.loadedAt[0]).toBeGreaterThan(performance.now() - 100);
    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('starts texture fade timing on first visible draw instead of decode time', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1, readiness: 'immediate' });
    const image = new SingleImage();
    image.applyProps({
      id: 'visible-webgl-fade-start',
      uri: 'https://example.com/visible-webgl-fade-start.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
      style: { opacity: 1 },
    } as any);
    image.__parent = {
      renderOptions: {
        layerPolicy: 'fallback-only',
        fadeInMs: 300,
      },
      isImageActive: () => true,
    } as any;

    renderer.prepareLayer(image);
    image.__host.webgl.textures[0] = {};
    image.__host.webgl.loadedAt[0] = performance.now() - 5000;
    image.__host.webgl.tileState[0] = { state: 'decoded' };

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);

    expect(image.__host.webgl.tileState[0].fadeStartedAt).toBeGreaterThan(performance.now() - 100);
    expect(renderer.pendingUpdate()).toBe(true);
  });

  test('default readiness waits for first meaningful fast-path paint', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const image = new SingleImage();
    image.applyProps({
      id: 'ready-default',
      uri: 'https://example.com/ready-default.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    } as any);

    renderer.prepareLayer(image);

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(renderer.isReady()).toBe(false);

    image.__host.webgl.textures[0] = {};
    (renderer as any).tileRequestQueue = [];
    (renderer as any).loadingCount = 0;
    (renderer as any).inFlightImageLoads.clear();
    (renderer as any).pendingTileReveals.clear();

    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(renderer.isReady()).toBe(true);
  });

  test('resetReadyState re-arms meaningful-ready transition for webgl images', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, { dpi: 1 });
    const image = new SingleImage();
    image.applyProps({
      id: 'ready-reset',
      uri: 'https://example.com/ready-reset.jpg',
      target: { width: 100, height: 100 },
      display: { width: 100, height: 100 },
    } as any);
    renderer.prepareLayer(image);

    image.__host.webgl.textures[0] = {};
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(renderer.isReady()).toBe(true);

    renderer.resetReadyState();
    image.__host.webgl.textures[0] = undefined;
    renderer.beforeFrame({} as any, 16, {} as any, { ...defaultHookOptions });
    renderer.paint(image, 0, 0, 0, 100, 100);
    expect(renderer.isReady()).toBe(false);
  });

  test('immediate readiness mode remains ready before image draw and after reset', () => {
    const canvas = createMockCanvas();
    const gl = createMockGL(canvas);
    canvas.getContext = vi.fn((type) => {
      if (type === 'webgl2') {
        return gl;
      }
      return null as any;
    });

    const renderer = new WebGLRenderer(canvas, {
      dpi: 1,
      readiness: 'immediate',
    });
    expect(renderer.isReady()).toBe(true);

    renderer.resetReadyState();
    expect(renderer.isReady()).toBe(true);
  });
});

test('moving a massive tile window deletes GPU textures and cancels stale requests', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  gl.deleteTexture = vi.fn();
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas);
  const image = TiledImage.fromTile(
    'https://example.org/huge',
    { width: 134217728, height: 134217728 },
    { width: 256 },
    1
  );
  image.getAllPointsAt(new Float32Array([1, 0, 0, 512, 512]));
  renderer.createImageHost(image);
  renderer.imagePaints.add(image);
  const texture = {};
  image.__host.webgl.textures[0] = texture;
  image.__host.webgl.loading.push(1);
  renderer.loadingCount = 1;
  const release = vi.fn();
  renderer.inFlightImageLoads.set('old-tile', { paint: image, release } as any);
  renderer.pendingTileReveals.set('old-tile', { paint: image, index: 0, queuedFrame: 0 } as any);
  renderer.tileRequestQueue.push({ paint: image, key: 'old-request' } as any);
  renderer.queuedTileRequestKeys.add('old-request');

  image.getAllPointsAt(new Float32Array([1, 100000000, 100000000, 100001024, 100001024]));
  expect(gl.deleteTexture).toHaveBeenCalledWith(texture);
  expect(release).toHaveBeenCalledOnce();
  expect(renderer.imagePaints.size).toBe(0);
  expect(renderer.loadingCount).toBe(0);
  expect(renderer.inFlightImageLoads.size).toBe(0);
  expect(renderer.pendingTileReveals.size).toBe(0);
  expect(renderer.tileRequestQueue).toHaveLength(0);
  expect(renderer.queuedTileRequestKeys.size).toBe(0);
  renderer.reset();
});

test('removing a composite child and resetting the renderer release textures exactly once', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas);
  const images = [1, 2].map((index) =>
    TiledImage.fromTile(`/iiif/${index}`, { width: 256, height: 256 }, { width: 256 }, 1)
  );
  const composite = new CompositeResource({ id: 'tiles', width: 256, height: 256, images });
  for (const image of images) {
    renderer.prepareLayer(image);
    image.__host.webgl.onLoad(0, {});
  }
  composite.removeChild(images[0]);
  images[0].dispose();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
  expect(renderer.imagePaints.size).toBe(1);
  renderer.reset();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
  expect(renderer.imagePaints.size).toBe(0);
  expect(images[1].__host.webgl).toBeUndefined();
});

test('draws affine image tiles with intersected clips, texture coordinates, and inherited opacity', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas, {
    dpi: 2,
    imageLoading: { revealDelayFrames: 0, revealBatchWindowFrames: 0 },
  });
  const image = SingleImage.fromImage('/composed.jpg', { width: 10, height: 10 });
  image.style.opacity = 0.5;
  const comparison = resolveComparisonClip({ angle: 0, position: 0.32 }, 100, 100, 'first');
  renderer.prepareLayer(image, undefined, {
    composition: {
      transform: [0, 2, -2, 0, 40, 10],
      opacity: 0.4,
      clips: [
        [[24, 12], [38, 12], [38, 28], [24, 28]],
        [[31, 11], [22, 20], [31, 29], [40, 20]],
      ],
    },
    viewportClip: comparison,
  });
  image.__host.webgl.onLoad(0, { naturalWidth: 10, naturalHeight: 10 });
  renderer.paint(image, 0, 0, 0, 10, 10);
  renderer.finishLayer();

  expect(gl.uniform1f).toHaveBeenLastCalledWith(renderer.uniforms.alpha, 0.2);
  expect(gl.uniform4f).toHaveBeenLastCalledWith(renderer.uniforms.comparison, 1, 0, 32, 1);
  expect(gl.drawArrays).toHaveBeenLastCalledWith(gl.TRIANGLES, 0, 18);
  const [target, buffer, usage, offset, length] = gl.bufferData.mock.calls.at(-1);
  expect([target, usage, offset, length]).toEqual([gl.ARRAY_BUFFER, gl.STREAM_DRAW, 0, 72]);
  const polygonVertices = new Set<string>();
  for (let index = 0; index < length; index += 4) {
    const [x, y, u, v] = buffer.subarray(index, index + 4);
    polygonVertices.add(`${x},${y}`);
    expect(u).toBeCloseTo((y - 10) / 20);
    expect(v).toBeCloseTo((40 - x) / 20);
  }
  expect(polygonVertices).toEqual(new Set(['24,18', '24,22', '30,12', '32,12', '38,18', '38,22', '30,28', '32,28']));
  expect(renderer.isReady()).toBe(true);

  const ordinary = SingleImage.fromImage('/ordinary.jpg', { width: 10, height: 10 });
  renderer.prepareLayer(ordinary);
  ordinary.__host.webgl.onLoad(0, { naturalWidth: 10, naturalHeight: 10 });
  renderer.paint(ordinary, 0, 50, 0, 10, 10);
  renderer.finishLayer();
  expect(gl.uniform4f).toHaveBeenLastCalledWith(renderer.uniforms.comparison, 0, 0, 0, 0);
  expect(gl.uniform1f).toHaveBeenLastCalledWith(renderer.uniforms.alpha, 1);
  expect(gl.bufferData).toHaveBeenLastCalledWith(gl.ARRAY_BUFFER, new Float32Array([
    50, 0, 60, 0, 50, 10, 50, 10, 60, 0, 60, 10,
  ]), gl.STATIC_DRAW);
  expect(gl.drawArrays).toHaveBeenLastCalledWith(gl.TRIANGLES, 0, 6);
  renderer.dispose();
  expect(gl.deleteTexture).toHaveBeenCalledTimes(2);
});

test('skips fully clipped tiles and draws a rotated tile when its clip moves into view', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas);
  const image = TiledImage.fromTile('/tiles', { width: 20, height: 20 }, { width: 10 }, 1);
  image.display.rotation = 90;
  renderer.prepareLayer(image, undefined, {
    composition: {
      transform: [1, 0, 0, 1, 20, 20],
      opacity: 1,
      clips: [[[0, 0], [10, 0], [10, 10], [0, 10]]],
    },
  });
  renderer.paint(image, 0, 0, 0, 10, 10);
  expect(renderer.tileRequestQueue).toHaveLength(0);
  expect(gl.drawArrays).not.toHaveBeenCalled();
  expect(renderer.isReady()).toBe(true);
  renderer.finishLayer();

  renderer.prepareLayer(image, undefined, {
    composition: { transform: [1, 0, 0, 1, 20, 20], opacity: 1, clips: [] },
  });
  renderer.paint(image, 0, 0, 0, 10, 10);
  expect(renderer.tileRequestQueue).toHaveLength(1);
  expect(renderer.tileRequestQueue[0].priority).toBeCloseTo(Math.hypot(25, 25));
  image.__host.webgl.onLoad(0, { naturalWidth: 10, naturalHeight: 10 });
  renderer.paint(image, 0, 0, 0, 10, 10);
  const [, vertices] = gl.bufferData.mock.calls.at(-1);
  expect(Array.from(vertices.subarray(0, 12))).toEqual([30, 20, 0, 0, 30, 30, 1, 0, 20, 30, 1, 1]);
  expect(gl.drawArrays).toHaveBeenLastCalledWith(gl.TRIANGLES, 0, 6);
  renderer.finishLayer();
  renderer.dispose();
});
