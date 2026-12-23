/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'vitest';
import { createRendererViewer, type RendererViewer, type RendererViewerOptions } from '../../renderers';
import { World } from '../../world';
import { AtlasContainer } from '../../world-objects/container';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { Box } from '../../objects/box';
import { WebGLRenderer } from '../../modules/webgl-renderer/webgl-renderer';
import { StaticRenderer } from '../../modules/static-renderer/static-renderer';

let viewer: RendererViewer;
function setup(options: RendererViewerOptions, gpu = false) {
  const host = document.body.appendChild(document.createElement('div'));
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 300, left: 0, top: 0 } as DOMRect);
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const node = create(tag);
    if (tag === 'canvas') {
      const gl = new Proxy(
        { canvas: node },
        { get: (obj, key) => (key === 'canvas' ? obj.canvas : vi.fn(() => true)) }
      );
      Object.assign(node, {
        getContext: (kind: string) =>
          kind === 'webgl2'
            ? gpu
              ? gl
              : null
            : new Proxy({ globalAlpha: 1 }, { get: (obj, key) => (key === 'globalAlpha' ? obj.globalAlpha : vi.fn()) }),
      });
    }
    return node;
  });
  const onRendererChange = vi.fn();
  const onWebGLFallback = vi.fn();
  viewer = createRendererViewer(host, { world: new World(1600, 1200), onRendererChange, onWebGLFallback, ...options });
  let t = performance.now();
  return { host, onRendererChange, onWebGLFallback, render: () => viewer.runtime.render((t += 16)) };
}
afterEach(() => {
  viewer?.destroy();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

test('Canvas and DOM share the camera, input canvas, and scene across switches', () => {
  const world = new World();
  const group = new AtlasContainer({ width: 1600, height: 1200, clip: true });
  const image = new SingleImage({ uri: '/image.jpg', width: 1600, height: 1200 });
  group.appendChild(image);
  world.appendChild(group);
  const { host, render, onRendererChange } = setup({ renderer: 'canvas', world });
  const { runtime, canvas, camera } = viewer;
  camera.zoomBy(2, { duration: 0 });
  camera.rotateBy(30, { duration: 0 });
  const snapshot = camera.read();
  const buffer = image.__host.canvas;
  viewer.setRenderer('dom');
  render();
  expect(host.querySelector('img')?.style.transform).toContain('rotate(30deg)');
  expect(viewer.camera.read()).toEqual(snapshot);
  viewer.setRenderer('canvas');
  render();
  expect(host.querySelector('img')).toBeNull();
  expect(image.__host.canvas).toBe(buffer);
  expect(viewer.runtime).toBe(runtime);
  expect(viewer.canvas).toBe(canvas);
  expect(viewer.world).toBe(world);
  expect(camera.read()).toEqual(snapshot);
  expect(onRendererChange.mock.calls.map(([s]) => s.primary)).toEqual(['canvas', 'dom', 'canvas']);
  viewer.destroy();
  expect(host.childElementCount).toBe(0);
  expect(host.style.position).toBe('');
  expect(() => viewer.setRenderer('dom')).toThrow('disposed');
});

test.each(['auto', 'webgl'] as const)('reports %s startup fallback with no leftover GPU canvas', (renderer) => {
  const { host, onWebGLFallback, onRendererChange, render } = setup({ renderer });
  expect(viewer.getRendererStatus()).toEqual({
    requested: renderer,
    primary: 'canvas',
    fallback: true,
    compositionFallback: false,
  });
  expect(onWebGLFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'webgl-context-unavailable' }));
  expect(host.querySelectorAll('canvas')).toHaveLength(1);
  render();
  expect(onRendererChange).toHaveBeenCalledTimes(1);
});

test('temporary WebGL composition fallback ends when the unsupported layer leaves the scene', async () => {
  const dispose = vi.spyOn(WebGLRenderer.prototype, 'dispose');
  const { host, onRendererChange, onWebGLFallback, render } = setup({ renderer: 'webgl' }, true);
  const group = new AtlasContainer({ width: 1600, height: 1200, clip: true });
  group.appendChild(new Box({ target: { x: 0, y: 0, width: 1500, height: 1100 }, style: { backgroundColor: 'red' } }));
  viewer.world.appendChild(group);
  render();
  expect(viewer.getRendererStatus()).toMatchObject({ primary: 'webgl', fallback: false, compositionFallback: true });
  viewer.remove(group);
  render();
  expect(onRendererChange.mock.calls.map(([s]) => s.compositionFallback)).toEqual([false, true, false]);
  const gpu = host.querySelector('canvas[aria-hidden]')!;
  gpu.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  await Promise.resolve();
  expect(onWebGLFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'webgl-context-lost' }));
  expect(viewer.getRendererStatus()).toMatchObject({ requested: 'webgl', primary: 'canvas', fallback: true });
  expect(gpu.isConnected).toBe(false);
  expect(dispose).toHaveBeenCalledOnce();
});

test('static tile images preserve existing GPU buffers', () => {
  const renderer = new StaticRenderer(document.createElement('div'));
  const tile = new TiledImage({
    url: 'https://example.org/iiif',
    scaleFactor: 1,
    points: new Float32Array([1, 0, 0, 100, 100]),
    tileWidth: 100,
    tileHeight: 100,
    width: 100,
    height: 100,
    columns: 1,
    rows: 1,
  });
  const buffer = {};
  tile.__host = { webgl: buffer };
  renderer.paint(tile, 0, 0, 0, 100, 100);
  expect(tile.__host.webgl).toBe(buffer);
  expect(tile.__host.images[0].src).toContain('example.org');
  renderer.reset();
});
