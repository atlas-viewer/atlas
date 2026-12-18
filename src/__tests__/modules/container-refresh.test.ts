import { describe, expect, test } from 'vitest';
import { DnaFactory, dna } from '../../utility/precise-dna';
import { AtlasContainer } from '../../world-objects/container';
import { Box } from '../../objects/box';
import { World } from '../../world';
import { TiledImage } from '../../spacial-content/tiled-image';
import { WarpedImage, type WarpedImageProps } from '../../spacial-content/warped-image';
import { Runtime } from '../../renderer/runtime';
import { CanvasRenderer } from '../../modules/canvas-renderer/canvas-renderer';
import { vi } from 'vitest';
import { WorldObject } from '../../world-objects/world-object';
import { mapPoint } from '../../core/container-geometry';
const viewport = DnaFactory.singleBox(1000, 1000, -100, -100);
function box(x = 0, y = 0, width = 20, height = 10) {
  const b = new Box();
  b.applyProps({ target: { x, y, width, height }, style: { backgroundColor: 'red' } });
  return b;
}
describe('composable containers', () => {
  test('composes parent translation, scale and rotation without changing child geometry', () => {
    const parent = new AtlasContainer({ x: 100, y: 50, scale: 2, rotation: 90 });
    const child = new AtlasContainer({ x: 10, y: 5 });
    const image = box(2, 3);
    child.appendChild(image);
    parent.appendChild(child);
    const before = Array.from(image.points);
    const [paint] = parent.getAllPointsAt(viewport);
    const point = mapPoint(paint[3]!.composition!.transform, 2, 3);
    expect(point[0]).toBeCloseTo(84);
    expect(point[1]).toBeCloseTo(74);
    expect(Array.from(image.points)).toEqual(before);
    expect(parent.getObjectsAt(DnaFactory.singleBox(1, 1, 84, 74))).toContain(image);
    parent.update({ x: 200 });
    expect(mapPoint(parent.getAllPointsAt(viewport)[0][3]!.composition!.transform, 2, 3)[0]).toBeCloseTo(184);
  });
  test('keeps authored geometry stable across world buffer growth and replacement props', () => {
    const world = new World(1000, 1000, 1);
    const c = new AtlasContainer({ x: 10, y: 20, width: 30, height: 40 });
    c.appendChild(box());
    world.appendChild(c);
    world.appendChild(new AtlasContainer({ x: 100, width: 10, height: 10 }));
    c.update({ x: 50 });
    expect(world.getPoints()[1]).toBe(50);
    expect(world.getPointsAt(viewport).some((p) => p[0] === c.layers[0])).toBe(true);
    expect(mapPoint(world.getPointsAt(DnaFactory.singleBox(1000, 1000))[0][3]!.composition!.transform, 0, 0)).toEqual([
      50, 20,
    ]);
  });
  test('inherits clips and opacity and uses clips for hit testing', () => {
    const parent = new AtlasContainer({ width: 30, height: 30, clip: true, style: { opacity: 0.5 } });
    const child = new AtlasContainer({
      x: 20,
      width: 30,
      height: 30,
      crop: { x: 0, y: 0, width: 20, height: 20 },
      style: { opacity: 0.4 },
    });
    const leaf = box(0, 0, 30, 30);
    child.appendChild(leaf);
    parent.appendChild(child);
    const paints = parent.getAllPointsAt(viewport);
    expect(paints).toHaveLength(1);
    const paint = paints[0];
    expect(paint[0]).toBe(leaf);
    expect(paint[3]!.composition!.opacity).toBeCloseTo(0.2);
    expect(paint[3]!.composition!.clips).toHaveLength(2);
    expect(parent.getObjectsAt(DnaFactory.singleBox(1, 1, 25, 5))).toContain(leaf);
    expect(parent.getObjectsAt(DnaFactory.singleBox(1, 1, 35, 5))).not.toContain(leaf);
  });
  test('hit tests a rotated nested clip in local coordinates', () => {
    const parent = new AtlasContainer({ x: 50, y: 10, rotation: 90, width: 20, height: 20, clip: true });
    const child = new AtlasContainer({ x: 5, y: 5, width: 10, height: 10, clip: true });
    const leaf = box(0, 0, 20, 20);
    child.appendChild(leaf);
    parent.appendChild(child);
    expect(parent.getObjectsAt(DnaFactory.singleBox(1, 1, 40, 20), true)).toContain(leaf);
    expect(parent.getObjectsAt(DnaFactory.singleBox(1, 1, 32, 28), true)).not.toContain(leaf);
    const world = new World(100, 100);
    world.appendChild(parent);
    expect(world.getObjectsAt(DnaFactory.singleBox(1, 1, 40, 20), true)[0][1]).toContain(leaf);
    const rotated = new AtlasContainer({ x: 50, y: 10, width: 40, height: 20, rotation: 45, clip: true });
    const otherWorld = new World(100, 100);
    otherWorld.appendChild(rotated);
    expect(otherWorld.getObjectsAt(DnaFactory.singleBox(1, 1, 36, 11), true)).toEqual([]);
  });
  test('supports reorder, reparent, hide, removal and guards cycles', () => {
    const parent = new AtlasContainer(),
      a = new AtlasContainer(),
      b = new AtlasContainer();
    a.appendChild(box());
    b.appendChild(box());
    parent.appendChild(a);
    parent.appendChild(b);
    parent.insertBefore(b, a);
    expect(parent.layers).toEqual([b, a]);
    expect(() => a.appendChild(parent)).toThrow(/ancestor/);
    b.appendChild(a);
    expect(parent.layers).toEqual([b]);
    expect(b.layers).toContain(a);
    b.update({ visible: false });
    expect(parent.getAllPointsAt(viewport)).toEqual([]);
    b.update({ visible: true });
    parent.removeChild(b);
    expect(parent.getAllPointsAt(viewport)).toEqual([]);
  });
  test('culls invisible leaves and rejects singular transforms', () => {
    const c = new AtlasContainer();
    c.appendChild(box(5000, 5000));
    expect(c.getAllPointsAt(viewport)).toEqual([]);
    expect(() => c.update({ scale: 0 })).toThrow(/scale/);
  });
  test('reparents between a world and container without duplicate entries', () => {
    const world = new World(100, 100);
    const parent = new AtlasContainer(),
      child = new AtlasContainer();
    child.appendChild(box());
    world.appendChild(child);
    world.appendChild(parent);
    parent.appendChild(child);
    expect(world.renderOrder).toHaveLength(1);
    expect(child.__world).toBeUndefined();
    world.appendChild(child);
    expect(parent.layers).toHaveLength(0);
    expect(child.__world).toBe(world);
    expect(world.renderOrder).toHaveLength(2);
  });
  test('updates world bounds and preserves batch cleanup on failure', () => {
    const world = new World(100, 100, 1);
    const container = new AtlasContainer({ x: 5, y: 5 });
    world.appendChild(container);
    expect(() =>
      container.batch(() => {
        container.appendChild(box(0, 0, 10, 10));
        container.update({ x: 50 });
        throw new Error('failed');
      })
    ).toThrow('failed');
    expect(world.getPoints()[1]).toBe(50);
    expect(world.triggerQueue.filter(([type]) => type === 'repaint')).toHaveLength(2);
    expect(world.getObjectsAt(DnaFactory.singleBox(1, 1, 51, 6))).toHaveLength(1);
  });
  test('world camera applies exactly once', () => {
    const c = new AtlasContainer({ x: 20, y: 40 });
    c.appendChild(box());
    const w = new World(100, 100);
    w.appendChild(c);
    const paint = w.getPointsAt(DnaFactory.singleBox(50, 50, 10, 20), undefined, 2)[0];
    expect(mapPoint(paint[3]!.composition!.transform, 0, 0)).toEqual([20, 40]);
  });
});

test('rejects legacy parents and children and unsupported warped variants', () => {
  const container = new AtlasContainer();
  expect(() => container.appendChild(new WorldObject() as any)).toThrow(/legacy WorldObjects/);
  const warped = TiledImage.fromTile('/iiif', { width: 10, height: 10 }, { width: 10 }, 1);
  (warped as any).isWarped = true;
  expect(() => container.appendChild(warped)).toThrow(/warped images/);
  const legacy = new WorldObject();
  expect(() => legacy.appendChild(container as any)).toThrow(/legacy WorldObject/);
});

test('rejects composition on a renderer that does not support it', () => {
  const world = new World(100, 100);
  const container = new AtlasContainer({ width: 20, height: 20 });
  container.appendChild(box());
  world.appendChild(container);
  const renderer = {
    beforeFrame() {},
    afterFrame() {},
    prepareLayer() {},
    finishLayer() {},
    afterPaintLayer() {},
    paint() {},
    getScale: () => 1,
    getPointsAt: (w: World, target: any, aggregate: any, scale: number) => w.getPointsAt(target, aggregate, scale),
    getViewportBounds: () => null,
    pendingUpdate: () => false,
    isReady: () => true,
    resize() {},
    reset() {},
    getRendererScreenPosition: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 100 }),
  };
  expect(() => new Runtime(renderer, world, { x: 0, y: 0, width: 100, height: 100, scale: 1 })).toThrow(
    /requires a renderer with composition support/
  );
});

test('Canvas applies transformed clip, matrix and opacity for each composed layer', () => {
  const ctx = {
    globalAlpha: 1,
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    transform: vi.fn(),
  } as any;
  const canvas = {
    width: 100,
    height: 100,
    style: {},
    dataset: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ x: 0, y: 0, top: 0, left: 0, width: 100, height: 100 }),
  } as any;
  const renderer = new CanvasRenderer(canvas);
  const parent = new AtlasContainer({
    x: 30,
    y: 20,
    rotation: 90,
    width: 20,
    height: 10,
    clip: true,
    style: { opacity: 0.5 },
  });
  const leaf = box();
  parent.appendChild(leaf);
  const paint = parent.getAllPointsAt(viewport).find((p) => p[0] === leaf)!;
  renderer.prepareLayer(paint[0], paint[1], paint[3]);
  expect(ctx.moveTo).toHaveBeenCalledWith(30, 20);
  expect(ctx.lineTo.mock.calls[0][0]).toBeCloseTo(30);
  expect(ctx.lineTo.mock.calls[0][1]).toBeCloseTo(40);
  expect(ctx.transform).toHaveBeenCalledWith(...paint[3]!.composition!.transform);
  expect(ctx.globalAlpha).toBe(0.5);
  renderer.finishLayer();
  expect(ctx.restore).toHaveBeenCalled();
});

test.each([
  ['ordinary grid', 512, 256],
  ['windowed grid', 100_000, 100_000],
])('tiled images use full %s bounds for selection, hits and updates', (_name, width, height) => {
  const image = TiledImage.fromTile('/iiif/tiles', { width, height }, { width: 128 }, 1);
  const container = new AtlasContainer();
  container.appendChild(image);
  const world = new World(width, height);
  world.appendChild(container);
  expect(container.width).toBe(width);
  expect(container.height).toBe(height);
  const target = DnaFactory.singleBox(20, 20, width - 40, height - 40);
  const paints = world.getPointsAt(target);
  expect(paints.some(([paint]) => paint === image)).toBe(true);
  expect(container.getObjectsAt(target, true)).toContain(image);
  const update = vi.fn();
  vi.spyOn(image, 'getScheduledUpdates').mockReturnValue([update]);
  expect(container.getScheduledUpdates(target, 1)).toContain(update);
  const anotherTarget = DnaFactory.singleBox(20, 20, 10, 10);
  expect(world.getPointsAt(anotherTarget).some(([paint]) => paint === image)).toBe(true);
  expect(container.getObjectsAt(target, true)).toContain(image);
});

test('cropped tiled image bounds are local to the crop', () => {
  const image = TiledImage.fromTile('/iiif/crop', { width: 512, height: 256 }, { width: 128 }, 1);
  image.applyProps({ crop: { x: 200, y: 40, width: 200, height: 100 } });
  const container = new AtlasContainer();
  container.appendChild(image);
  expect(container.width).toBe(200);
  expect(container.height).toBe(100);
  expect(container.getObjectsAt(DnaFactory.singleBox(1, 1, 190, 90), true)).toContain(image);
  expect(container.getObjectsAt(DnaFactory.singleBox(1, 1, 210, 90), true)).not.toContain(image);
});

const identityWarp = {
  type: 'custom',
  toGeo: (x, y) => [x, y],
} satisfies WarpedImageProps['transformer'];

function warpedImage(props: Partial<WarpedImageProps> = {}) {
  return new WarpedImage({
    imageWidth: 100,
    imageHeight: 100,
    tiles: [{ x1: 0, y1: 0, x2: 100, y2: 100, url: '/image.jpg' }],
    resolution: 2,
    transformer: identityWarp,
    lngLatToWorld: (x, y) => ({ x, y }),
    ...props,
  });
}

test('selects warped tiles by their projected bounds and skips gaps and masked-out tiles', () => {
  const image = warpedImage({
    tiles: [
      { x1: 0, y1: 0, x2: 10, y2: 100, url: '/left.jpg' },
      { x1: 70, y1: 0, x2: 80, y2: 100, url: '/right.jpg' },
      { x1: 90, y1: 0, x2: 100, y2: 100, url: '/masked.jpg' },
    ],
    resourceMask: [
      [0, 0],
      [85, 0],
      [85, 100],
      [0, 100],
    ],
    lngLatToWorld: (x, y) => ({ x: x + 300, y: y + 200 }),
  });
  const container = new AtlasContainer({ x: 20, y: 30 });
  container.appendChild(image);
  expect(Array.from(container.points)).toEqual([1, 20, 30, 400, 330]);

  const paints = container.getAllPointsAt(DnaFactory.singleBox(2, 2, 394, 250));
  expect(paints).toHaveLength(1);
  expect([paints[0][1][0], paints[0][1][5], paints[0][1][10]]).toEqual([0, 1, 0]);
  expect(container.getAllPointsAt(DnaFactory.singleBox(2, 2, 350, 250))).toEqual([]);
  expect(container.getAllPointsAt(DnaFactory.singleBox(2, 2, 412, 250))).toEqual([]);
});

test('hit tests the warped mesh and source mask through nested container transforms and a clip', () => {
  const image = warpedImage({
    lngLatToWorld: (x, y) => ({ x: 120 + x * 2, y: 60 + y + (x * x) / 100 }),
    resourceMask: [
      [20, 20],
      [90, 20],
      [90, 40],
      [40, 40],
      [40, 90],
      [20, 90],
    ],
  });
  const parent = new AtlasContainer({ x: 700, y: 10, scale: 2, rotation: 90 });
  const child = new AtlasContainer({ x: 10, y: 5, scale: 1.5 });
  parent.appendChild(child);
  child.appendChild(image);

  const hit = (x: number, y: number) =>
    parent.getObjectsAt(DnaFactory.point(700 - 2 * (5 + 1.5 * y), 10 + 2 * (10 + 1.5 * x)), true);

  // At source x = 75 the rendered mesh interpolates the bend between x = 50 and x = 100.
  expect(hit(270, 152.5)).toEqual([child, image]);
  expect(hit(270, 182.5)).not.toContain(image); // In the mesh, outside the concave mask.
  expect(hit(130, 180)).not.toContain(image); // In the tile bounds, outside the mesh.
  child.update({ crop: { x: 0, y: 0, width: 300, height: 140 } });
  expect(hit(270, 152.5)).not.toContain(image);
});

test('refitting a nested warp refreshes world culling and requests a repaint', () => {
  const world = new World(100, 100);
  const outer = new AtlasContainer({ x: 10 });
  const inner = new AtlasContainer({ x: 20 });
  const image = warpedImage();
  inner.appendChild(image);
  outer.appendChild(inner);
  world.appendChild(outer);
  world.recalculateWorldSize();
  const repaint = vi.spyOn(world, 'triggerRepaint');
  const oldTarget = DnaFactory.singleBox(1, 1, 50, 20);
  const newTarget = DnaFactory.singleBox(1, 1, 550, 20);
  expect(world.getPointsAt(oldTarget)[0][0]).toBe(image);
  expect(world.getPointsAt(newTarget)).toEqual([]);

  image.setTransform({
    transformer: identityWarp,
    lngLatToWorld: (x, y) => ({ x: x + 500, y }),
  });

  expect(repaint).toHaveBeenCalledTimes(1);
  expect(world.recalculateWorldSize()).toBe(true);
  expect(world.width).toBe(630);
  expect(world.getPointsAt(oldTarget)).toEqual([]);
  expect(world.getPointsAt(newTarget)[0][0]).toBe(image);
  expect(world.getObjectsAt(newTarget, true)[0][1]).toEqual([inner, image]);
});
