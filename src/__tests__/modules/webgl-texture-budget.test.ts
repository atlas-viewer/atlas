/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'vitest';
import { WebGLRenderer } from '../../modules/webgl-renderer/webgl-renderer';
import { Runtime } from '../../renderer/runtime';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { World } from '../../world';
import { WorldObject } from '../../world-objects/world-object';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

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

test('evicts least recently used inactive textures and reloads them when visible', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas, { maxTextureCacheBytes: 400 });
  const images = [0, 1].map((i) => new SingleImage({ uri: `/image/${i}`, width: 10, height: 10 }));
  for (const image of images) {
    renderer.prepareLayer(image);
    image.__host.webgl.onLoad(0, { width: 10, height: 10 });
  }
  const first = images[0].__host.webgl.textures[0];
  const second = images[1].__host.webgl.textures[0];
  renderer.paint(images[1], 0, 0, 0, 10, 10);
  renderer.afterFrame();
  expect(gl.deleteTexture).toHaveBeenCalledWith(first);
  expect(images[0].__host.webgl.textures[0]).toBeUndefined();
  expect(images[1].__host.webgl.textures[0]).toBe(second);
  expect(renderer.textureCacheBytes).toBe(400);
  images[0].__host.webgl.onLoad(0, { width: 10, height: 10 });
  expect(images[0].__host.webgl.textures[0]).toBeTruthy();
  renderer.dispose();
  renderer.dispose();
  expect(renderer.textureCacheBytes).toBe(0);
  expect(gl.deleteProgram).toHaveBeenCalledOnce();
  expect(canvas.removeEventListener).toHaveBeenCalledOnce();
});

test('keeps active textures even when they exceed the budget', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas, { maxTextureCacheBytes: 0 });
  const image = new SingleImage({ uri: '/image', width: 10, height: 10 });
  renderer.prepareLayer(image);
  image.__host.webgl.onLoad(0, { width: 10, height: 10 });
  renderer.paint(image, 0, 0, 0, 10, 10);
  renderer.afterFrame();
  expect(image.__host.webgl.textures[0]).toBeTruthy();
  expect(renderer.textureCacheBytes).toBe(400);
  renderer.activeTextures.clear();
  renderer.afterFrame();
  expect(image.__host.webgl.textures[0]).toBeUndefined();
  renderer.dispose();
});

test('context loss releases texture hosts and cancels outstanding work', () => {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  const renderer = new WebGLRenderer(canvas);
  const image = new SingleImage({ uri: '/image', width: 10, height: 10 });
  renderer.prepareLayer(image);
  image.__host.webgl.onLoad(0, { width: 10, height: 10 });
  const preventDefault = vi.fn();
  renderer.onContextLost({ preventDefault } as any);
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(renderer.textureCacheBytes).toBe(0);
  expect(image.__host.webgl).toBeUndefined();
  expect(renderer.fatalImageError?.reason).toBe('webgl-context-lost');
  renderer.dispose();
});

function createDemandRuntime(renderer: WebGLRenderer, image: SingleImage | TiledImage) {
  const world = new World(20, 10);
  const page = WorldObject.createWithProps({ id: 'page', width: 20, height: 10 });
  page.appendChild(image);
  world.appendChild(page);

  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    frames.delete(id);
  });
  const runtime = new Runtime(renderer, world, { x: 0, y: 0, width: 9, height: 9, scale: 1 }, [], {
    frameMode: 'demand',
  });
  const stepFrame = () => {
    expect(frames.size).toBe(1);
    const [id, frame] = frames.entries().next().value!;
    frames.delete(id);
    frame(performance.now());
  };
  return { runtime, frames, stepFrame };
}

function createRenderer(options?: ConstructorParameters<typeof WebGLRenderer>[1]) {
  const canvas = createMockCanvas();
  const gl = createMockGL(canvas);
  canvas.getContext = vi.fn(() => gl);
  return { renderer: new WebGLRenderer(canvas, options), gl };
}

const source = { naturalWidth: 10, naturalHeight: 10 } as HTMLImageElement;

test('a demand runtime sleeps through network waits and retries at the deadline', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { renderer, gl } = createRenderer({
    readiness: 'immediate',
    imageLoading: { maxAttempts: 2, baseDelayMs: 100, maxDelayMs: 100, jitterRatio: 0 },
  });
  const release = vi.fn();
  let resolve!: (image: HTMLImageElement) => void;
  const request = vi
    .spyOn(renderer.imageRequestPool, 'acquire')
    .mockImplementationOnce(() => ({ requestKey: 'failed', release, promise: Promise.reject(new Error('network')) }))
    .mockImplementationOnce(() => ({
      requestKey: 'retry',
      release,
      promise: new Promise<HTMLImageElement>((complete) => {
        resolve = complete;
      }),
    }));
  const { runtime, frames, stepFrame } = createDemandRuntime(
    renderer,
    new SingleImage({ uri: '/image', width: 10, height: 10 })
  );
  try {
    expect(request).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);

    await vi.advanceTimersByTimeAsync(0);
    stepFrame();
    expect(frames.size).toBe(0);
    await vi.advanceTimersByTimeAsync(99);
    expect(request).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    stepFrame();
    expect(request).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(0);

    resolve(source);
    await vi.advanceTimersByTimeAsync(0);
    stepFrame();
    expect(gl.texImage2D).toHaveBeenCalledOnce();
    expect(gl.drawArrays).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
  } finally {
    runtime.dispose();
  }
});

test('an optional prefetch that exceeds the remaining texture budget does not keep waking demand mode', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { renderer, gl } = createRenderer({ maxTextureCacheBytes: 800, readiness: 'immediate' });
  const release = vi.fn();
  const request = vi
    .spyOn(renderer.imageRequestPool, 'acquire')
    .mockImplementationOnce(() => ({ requestKey: 'visible', release, promise: Promise.resolve(source) }))
    .mockImplementationOnce(() => ({
      requestKey: 'prefetch',
      release,
      promise: Promise.resolve({ naturalWidth: 20, naturalHeight: 20 } as HTMLImageElement),
    }));
  const image = TiledImage.fromTile('/tiles', { width: 20, height: 10 }, { width: 10, height: 10 }, 1);
  image.__parent = {
    points: image.points,
    renderOptions: { prefetchRadius: 1 },
    isImageActive: () => true,
  } as any;
  const { runtime, frames, stepFrame } = createDemandRuntime(renderer, image);
  try {
    expect(request).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(0);
    await vi.advanceTimersByTimeAsync(0);
    stepFrame();
    expect(gl.texImage2D).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledTimes(2);
    expect(renderer.textureCacheBytes).toBe(400);
    expect(frames.size).toBe(0);
  } finally {
    runtime.dispose();
  }
});

test.each(['dispose', 'context lost'])('ignores a texture request that settles after %s', async (reason) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { renderer, gl } = createRenderer({ readiness: 'immediate' });
  const release = vi.fn();
  let resolve!: (image: HTMLImageElement) => void;
  const request = vi.spyOn(renderer.imageRequestPool, 'acquire').mockImplementation(() => ({
    requestKey: 'in-flight',
    release,
    promise: new Promise<HTMLImageElement>((complete) => {
      resolve = complete;
    }),
  }));
  const { runtime, frames, stepFrame } = createDemandRuntime(
    renderer,
    new SingleImage({ uri: '/image', width: 10, height: 10 })
  );
  try {
    expect(request).toHaveBeenCalledOnce();
    if (reason === 'dispose') {
      runtime.dispose();
    } else {
      renderer.onContextLost(new Event('webglcontextlost', { cancelable: true }));
      runtime.invalidate();
      stepFrame();
    }
    expect(release).toHaveBeenCalledOnce();
    resolve(source);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(gl.texImage2D).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledOnce();
    expect(frames.size).toBe(0);
  } finally {
    runtime.dispose();
  }
});
