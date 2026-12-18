/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'vitest';
import { CanvasRenderer } from '../../modules/canvas-renderer/canvas-renderer';
import { defaultPreset } from '../../modules/react-reconciler/presets/default-preset';
import { CompositeRenderer } from '../../modules/composite-renderer/composite-renderer';
import { HomeNavigatorRenderer } from '../../modules/navigator-renderer/home-navigator-renderer';
import { WarpedImage } from '../../spacial-content/warped-image';
import { SingleImage } from '../../spacial-content/single-image';
import { World } from '../../world';
import { WorldObject } from '../../world-objects/world-object';
import { DnaFactory, scale } from '../../utility/precise-dna';
import { Box } from '../../objects/box';
import { AtlasContainer } from '../../world-objects/container';

afterEach(() => vi.restoreAllMocks());

function makeCanvas() {
  const context = {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    rect: vi.fn(),

    transform: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    globalAlpha: 1,
  };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 100;
  canvas.getContext = vi.fn(() => context) as unknown as typeof canvas.getContext;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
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
  return { canvas, context };
}

test('the Canvas React preset draws scene boxes once and composes its overlay and navigator', () => {
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const scene = makeCanvas();
  const navigator = makeCanvas();
  const overlay = document.createElement('div');
  const preset = defaultPreset({
    viewport: { x: 0, y: 0, width: 100, height: 100, scale: 1 },
    dpi: 1,
    interactive: false,
    canvasElement: scene.canvas,
    overlayElement: overlay,
    navigatorElement: navigator.canvas,
    navigatorShowAnnotations: true,
    forceRefresh: () => {},
  });
  try {
    const page = new AtlasContainer({ x: 10, y: 20, width: 20, height: 20, clip: true });
    const panel = new AtlasContainer({ x: 10, width: 30, height: 10, clip: true, style: { opacity: 0.5 } });
    const canvasBox = new Box();
    canvasBox.applyProps({ target: { x: 2, y: 3, width: 5, height: 6 }, style: { backgroundColor: 'red' } });
    const domBox = new Box();
    domBox.applyProps({
      target: { x: 1, y: 2, width: 25, height: 7 },
      html: true,
      style: { opacity: 0.5, backgroundColor: 'blue' },
    });
    const image = new SingleImage({ uri: '/example.png', width: 20, height: 10 });
    panel.appendChild(image);
    panel.appendChild(canvasBox);
    panel.appendChild(domBox);
    page.appendChild(panel);
    preset.runtime.world.appendChild(page);
    expect(preset.renderer.supportsCompositionContext).toBe(true);
    preset.runtime.render(performance.now() + 16);

    expect(overlay.contains(domBox.__host.element)).toBe(true);
    expect(overlay.contains(canvasBox.__host?.element ?? null)).toBe(false);
    expect(domBox.__host.element.style.transform).toContain('matrix(1,0,0,1,20,20)');
    expect(domBox.__host.element.style.opacity).toBe('0.25');
    expect(domBox.__host.element.style.clipPath).toContain('9px 8px');
    expect(scene.context.fillRect.mock.calls.filter((args) => args.join(',') === '2,3,5,6')).toHaveLength(1);
    expect(scene.context.fillRect.mock.calls).not.toContainEqual([1, 2, 25, 7]);
    const raster = (preset.renderer as CompositeRenderer).renderers[0] as CanvasRenderer;
    expect(raster.visible).toContain(image);
    expect(navigator.context.transform).toHaveBeenCalled();
    expect(navigator.context.clip).toHaveBeenCalled();
  } finally {
    preset.unmount();
  }
});

test('routes a mixed frame through the secondary renderer and resumes the primary on plain frames', () => {
  const primary = new CanvasRenderer(makeCanvas().canvas);
  const secondary = new CanvasRenderer(makeCanvas().canvas);
  const paintPrimary = vi.spyOn(primary, 'paint').mockImplementation(() => {});
  const paintSecondary = vi.spyOn(secondary, 'paint').mockImplementation(() => {});
  const route = vi.fn(() => false);
  const renderer = new CompositeRenderer([primary, secondary], route);
  const world = new World();
  const page = new AtlasContainer({ width: 50, height: 50 });
  const image = new SingleImage({ uri: '/composed.jpg', width: 50, height: 50 });
  page.appendChild(image);
  world.appendChild(page);
  const plain = WorldObject.createWithProps({ id: 'plain', width: 50, height: 50 });
  plain.appendChild(new SingleImage({ uri: '/plain.jpg', width: 50, height: 50 }));
  world.appendChild(plain);
  const draw = () => {
    const paints = renderer.getPointsAt(world, DnaFactory.singleBox(100, 100), scale(1), 1);
    for (const [paint] of paints) renderer.paint(paint, 0, 0, 0, 50, 50);
  };
  draw();
  expect(renderer.usingCompositionFallback).toBe(true);
  expect(paintSecondary).toHaveBeenCalledTimes(2);
  expect(paintPrimary).not.toHaveBeenCalled();
  route.mockReturnValue(true);
  draw();
  expect(renderer.usingCompositionFallback).toBe(false);
  expect(paintPrimary).toHaveBeenCalledTimes(2);
  expect(paintSecondary).toHaveBeenCalledTimes(2);
  paintPrimary.mockClear();
  world.removeChild(page);
  draw();
  expect(renderer.usingCompositionFallback).toBe(false);
  expect(paintSecondary).toHaveBeenCalledTimes(3);
  expect(paintPrimary).toHaveBeenCalledOnce();
  renderer.dispose();
});

test('navigator uses the registered mesh and frame clip instead of stretching a tile into its bounds', () => {
  const { canvas, context } = makeCanvas();
  const source = document.createElement('canvas');
  const renderer = new HomeNavigatorRenderer(canvas, {
    sharedCanvasRenderer: { hostCache: { get: () => source } },
  });
  const scan = new WarpedImage({
    imageWidth: 100,
    imageHeight: 100,
    tiles: [{ x1: 0, y1: 0, x2: 100, y2: 100, url: '/scan.jpg' }],
    transformer: { type: 'affine', toGeo: (x, y) => [100 - y, x] },
    lngLatToWorld: (x, y) => ({ x, y }),
  });
  scan.__host = { canvas: { canvases: ['scan'] } };
  const frame = new AtlasContainer({ width: 100, height: 100, clip: true });
  frame.appendChild(scan);
  const world = new World(100, 100);
  world.appendChild(frame);
  renderer.afterFrame(world, 16, DnaFactory.singleBox(100, 100));
  expect(context.clip).toHaveBeenCalled();
  expect(context.transform).toHaveBeenCalledWith(0, 1, -1, 0, 100, 0);
  expect(context.drawImage).toHaveBeenCalledWith(source, 0, 0);
  renderer.reset();
});
