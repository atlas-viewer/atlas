/** @vitest-environment happy-dom */
import { describe, expect, test, vi } from 'vitest';
import { StaticRenderer } from '../../modules/static-renderer/static-renderer';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { World } from '../../world';
import { Runtime } from '../../renderer/runtime';
import { AtlasContainer } from '../../world-objects/container';
import type { LayerContext } from '../../modules/comparison/geometry';

const composition: NonNullable<LayerContext['composition']> = {
  transform: [2, 0, 0, 2, 10, 20],
  clips: [
    [
      [10, 20],
      [110, 20],
      [110, 120],
      [10, 120],
    ],
  ],
  opacity: 0.5,
};
const target = new Float32Array([1, 0, 0, 100, 100]);

describe('StaticRenderer container composition', () => {
  test.each(['single', 'tile'])('composes and clears %s image state', (kind) => {
    const container = document.createElement('div');
    const renderer = new StaticRenderer(container);
    const world = new World(100, 100);
    const paint =
      kind === 'single'
        ? new SingleImage({ uri: 'image.jpg', width: 100, height: 100 })
        : new TiledImage({
            url: 'https://example.org/image',
            scaleFactor: 1,
            points: target,
            tileWidth: 100,
            tileHeight: 100,
            width: 100,
            height: 100,
            columns: 1,
            rows: 1,
          });
    paint.style.opacity = 0.8;
    renderer.beforeFrame(world, 0, target, { viewCenter: { x: 50, y: 50 }, viewRotation: 90 } as any);
    renderer.prepareLayer(paint, target, {
      composition,
      viewportClip: {
        normal: { x: 1, y: 0 },
        distance: 50,
        side: 'first',
        width: 100,
        height: 100,
        polygon: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 100 },
          { x: 0, y: 100 },
        ],
      },
    });
    renderer.paint(paint, 0, 5, 6, 20, 30);
    const image: HTMLImageElement = kind === 'single' ? paint.__host : paint.__host.images[0];
    expect(image.style.transform).toContain('rotate(90deg)');
    expect(image.style.transform).toContain('matrix(2,0,0,2,10,20) translate(5px, 6px)');
    expect(image.style.clipPath).toBe('polygon(-5px -6px, 45px -6px, 45px 44px, -5px 44px)');
    expect(image.style.opacity).toBe('0.4');
    expect(image.style.width).toBe('20px');
    expect(image.style.height).toBe('30px');
    expect(image.parentElement?.dataset.atlasViewportClip).toBe('');
    expect(image.parentElement?.style.clipPath).toContain('polygon(');
    renderer.finishLayer(paint);
    renderer.afterFrame(world, 0, target);
    renderer.beforeFrame(world, 0, target);
    renderer.prepareLayer(paint, target);
    renderer.paint(paint, 0, 7, 8, 20, 30);
    expect(image.style.transform).toBe('translate(7px, 8px)');
    expect(image.style.clipPath).toBe('');
    expect(image.style.opacity).toBe('0.8');
    renderer.reset();
    expect(container.contains(image)).toBe(false);
    renderer.paint(paint, 0, 7, 8, 20, 30);
    renderer.afterFrame(world, 0, target);
    expect(container.contains(image)).toBe(true);
  });
});

test('Runtime renders a nested container scene through the static renderer', () => {
  const element = document.createElement('div');
  element.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: 100,
    height: 100,
    right: 100,
    bottom: 100,
    toJSON() {},
  });
  const renderer = new StaticRenderer(element);
  const world = new World(100, 100);
  const outer = new AtlasContainer({ x: 10, y: 20, width: 50, height: 50, clip: true });
  const inner = new AtlasContainer({ x: 5, y: 3, width: 20, height: 20, style: { opacity: 0.5 } });
  const image = new SingleImage({ uri: '/image.jpg', width: 20, height: 20 });
  inner.appendChild(image);
  outer.appendChild(inner);
  world.appendChild(outer);
  const runtime = new Runtime(renderer, world, { x: 0, y: 0, width: 100, height: 100, scale: 1 });
  try {
    expect(element.contains(image.__host)).toBe(true);
    expect(image.__host.style.transform).toContain('matrix(1,0,0,1,15,23)');
    expect(image.__host.style.clipPath).toContain('polygon(');
    expect(image.__host.style.opacity).toBe('0.5');
  } finally {
    runtime.dispose();
  }
});

test.each([{ resourceMask: [], affine: [1, 0, 0, 1, 0, 0] }, { affine: undefined }])(
  'unsupported warp %o leaves later DOM layers visible',
  (tile) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onImageError = vi.fn();
    const container = document.createElement('div');
    const renderer = new StaticRenderer(container, { onImageError });
    const world = new World(100, 100);
    const warp = Object.assign(new SingleImage({ uri: 'warp.jpg', width: 100, height: 100 }), {
      isWarped: true,
      getWarpTile: () => ({ ...tile, indices: [0, 1, 2] }),
    });
    const image = new SingleImage({ uri: 'image.jpg', width: 100, height: 100 });
    try {
      for (let frame = 0; frame < 2; frame++) {
        renderer.beforeFrame(world, 16, target);
        for (const paint of [warp, image]) {
          renderer.prepareLayer(paint, target);
          renderer.paint(paint, 0, 0, 0, 100, 100);
          renderer.afterPaintLayer(paint);
        }
        renderer.afterFrame(world, 16, target);
        expect(container.querySelectorAll('img')).toHaveLength(1);
        expect(container.contains(image.__host)).toBe(true);
      }
      expect(warn).toHaveBeenCalledTimes(1);
      expect(onImageError).toHaveBeenCalledTimes(1);
      expect(onImageError).toHaveBeenCalledWith(
        expect.objectContaining({ renderer: 'dom', severity: 'recoverable', willRetry: false })
      );
    } finally {
      warn.mockRestore();
      renderer.reset();
    }
  }
);
