/** @vitest-environment happy-dom */

import type { Strand } from '@atlas-viewer/dna';
import { DnaFactory } from '@atlas-viewer/dna';
import type { Renderer } from '../../renderer/renderer';
import { Runtime } from '../../renderer/runtime';
import type { PositionPair } from '../../types';
import { World } from '../../world';
import type { Paint } from '../../world-objects/paint';
import { WorldObject } from '../../world-objects/world-object';
import { Zone } from '../../world-objects/zone';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { CompositeResource } from '../../spacial-content/composite-resource';
import cameraMotion from '../../../ios/Tests/Fixtures/camera-motion.json';

class MockRenderer implements Renderer {
  beforeFrame(): void {}
  paint(): void {}
  afterFrame(): void {}
  getScale(_width: number, _height: number): number {
    return 1;
  }
  prepareLayer(): void {}
  finishLayer(): void {}
  afterPaintLayer(): void {}
  pendingUpdate(): boolean {
    return false;
  }
  getPointsAt(world: World, target: Strand, aggregate: Strand, scaleFactor: number): Paint[] {
    return world.getPointsAt(target, aggregate, scaleFactor);
  }
  getViewportBounds(): PositionPair | null {
    return null;
  }
  isReady(): boolean {
    return true;
  }
  resize(): void {}
  reset(): void {}
  getRendererScreenPosition() {
    return { x: 0, y: 0, top: 0, left: 0, width: 1000, height: 800 };
  }
}

class ResponsiveRenderer extends MockRenderer {
  override getScale(width: number, height: number): number {
    return Math.min(1000 / width, 800 / height);
  }
}

function createWorldObject(props: { id: string; x: number; y: number; width: number; height: number }) {
  const object = new WorldObject();
  object.applyProps(props);
  return object;
}

describe('zone core and runtime zone navigation', () => {
  test('animated Home follows the shared viewport motion fixture', () => {
    const {
      scene, viewer, start, homeSampleMilliseconds, homeSampleScale, homeSampleTolerance,
      homeDurationMilliseconds, homeScale,
    } = cameraMotion;
    const renderer: Renderer = new MockRenderer();
    renderer.getScale = (width, height) => Math.min(viewer.width / width, viewer.height / height);
    renderer.getRendererScreenPosition = () => ({
      x: 0, y: 0, top: 0, left: 0, width: viewer.width, height: viewer.height,
    });
    const runtime = new Runtime(renderer, new World(scene.width, scene.height), {
      ...viewer, x: 0, y: 0, scale: 1,
    });
    runtime.stop();
    runtime.setViewport(start);
    runtime.transitionManager.goToRegion(runtime.getHomeTarget());
    runtime.transitionManager.runTransition(runtime.target, homeSampleMilliseconds);
    expect(Math.abs(runtime.getScaleFactor() - homeSampleScale)).toBeLessThan(homeSampleTolerance);
    runtime.transitionManager.runTransition(runtime.target, homeDurationMilliseconds - homeSampleMilliseconds);
    expect(runtime.getScaleFactor()).toBeCloseTo(homeScale, 6);
  });

  test('resizing after a completed zoom does not replay the zoom on every resize', () => {
    const runtime = new Runtime(
      new ResponsiveRenderer(),
      new World(1000, 1000),
      {
        x: 0,
        y: 0,
        width: 1000,
        height: 800,
        scale: 1,
      },
      [],
      { maxOverZoom: 10 }
    );
    runtime.stop();
    const tm = runtime.transitionManager;
    tm.zoomTo(0.5, { transition: { duration: 100 } });
    tm.runTransition(runtime.target, 100);
    expect(tm.hasPending()).toBe(false);

    const zoom = vi.spyOn(tm, 'zoomTo');
    for (let index = 0; index < 10; index++) {
      // Docking and undocking browser devtools changes the available width.
      runtime.resize(1000, 900, 800, 800);
      tm.runTransition(runtime.target, 1000);
      runtime.resize(900, 1000, 800, 800);
      tm.runTransition(runtime.target, 1000);
    }
    expect(zoom).not.toHaveBeenCalled();
    expect(tm.lastZoomTo).toBeNull();
  });

  test.each(['single', 'scaled-object', 'composite', 'thumbnail-only', 'nested-composite', 'nested-thumbnail-only'])(
    '%s content sets the native zoom limit for both zoom and pinch constraints',
    (kind) => {
      const world = new World(1000, 1000);
      world.appendChild(createWorldObject({ id: 'background', x: 0, y: 0, width: 1000, height: 1000 }));
      const object = new WorldObject();
      const scaled = kind !== 'single';
      const nested = kind.startsWith('nested-');
      object.applyProps({
        id: 'image',
        width: scaled ? 1000 : 100,
        height: scaled ? 1000 : 100,
        scale: nested ? 0.2 : scaled ? 0.1 : 1,
      });
      const image = SingleImage.fromImage(
        'test.jpg',
        { width: scaled ? 1000 : 100, height: scaled ? 1000 : 100 },
        { width: 1000, height: 1000 }
      );
      if (kind.includes('composite') || kind.includes('thumbnail-only')) {
        const composite = new CompositeResource({
          id: 'pyramid',
          width: 1000,
          height: 1000,
          images: [SingleImage.fromImage('thumbnail.jpg', { width: 1000, height: 1000 }, { width: 100, height: 100 })],
        });
        if (kind.includes('composite'))
          composite.addImages([TiledImage.fromTile('tiles', { width: 1000, height: 1000 }, { width: 256 }, 1)]);
        object.appendChild(composite);
      } else {
        object.appendChild(image);
      }
      let root = object;
      if (nested) {
        const scaledParent = WorldObject.createWithProps({ id: 'scaled-parent', width: 200, height: 200, scale: 0.5 });
        scaledParent.appendChild(object as any);
        root = WorldObject.createWithProps({ id: 'canvas', width: 1000, height: 1000 });
        root.appendChild(scaledParent as any);
      }
      world.appendChild(root);
      const runtime = new Runtime(new ResponsiveRenderer(), world, { x: 0, y: 0, width: 1000, height: 800, scale: 1 });
      runtime.stop();
      const zoomed = runtime.getZoomedPosition(0.001, { origin: { x: 50, y: 50 } });
      expect(runtime.renderer.getScale(zoomed[3] - zoomed[1], zoomed[4] - zoomed[2])).toBeCloseTo(10);

      const oversizedZoom = DnaFactory.singleBox(20, 16, 10, 10);
      const [, constrained] = runtime.constrainTarget(oversizedZoom);
      expect(runtime.renderer.getScale(constrained[3] - constrained[1], constrained[4] - constrained[2])).toBeCloseTo(
        10
      );
      runtime.setOptions({ maxOverZoom: 2 });
      const [, overzoomed] = runtime.constrainTarget(oversizedZoom);
      expect(runtime.renderer.getScale(overzoomed[3] - overzoomed[1], overzoomed[4] - overzoomed[2])).toBeCloseTo(20);

      // Offscreen or removed content must not leave behind a larger zoom limit.
      const [, elsewhere] = runtime.constrainTarget(DnaFactory.singleBox(20, 16, 600, 600));
      expect(runtime.renderer.getScale(elsewhere[3] - elsewhere[1], elsewhere[4] - elsewhere[2])).toBeCloseTo(2);
      world.removeChild(root);
      const [, removed] = runtime.constrainTarget(oversizedZoom);
      expect(runtime.renderer.getScale(removed[3] - removed[1], removed[4] - removed[2])).toBeCloseTo(2);
    }
  );

  test('active zone index 0 is valid', () => {
    const world = new World(1000, 1000);
    const objectA = createWorldObject({
      id: 'a',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const objectB = createWorldObject({
      id: 'b',
      x: 200,
      y: 200,
      width: 100,
      height: 100,
    });

    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        objects: [objectA],
      })
    );
    world.addZone(
      new Zone({
        id: 'zone-b',
        x: 200,
        y: 200,
        width: 100,
        height: 100,
        objects: [objectB],
      })
    );

    world.selectZone(0);

    expect(world.hasActiveZone()).toBe(true);
    expect(world.getActiveZone()?.id).toBe('zone-a');
  });

  test('deselect emits zone-changed and clears active state', () => {
    const world = new World(1000, 1000);
    const objectA = createWorldObject({
      id: 'a',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        objects: [objectA],
      })
    );
    const layoutEvents: string[] = [];

    world.addLayoutSubscriber((type) => {
      layoutEvents.push(type);
    });

    world.selectZone('zone-a');
    world.flushSubscriptions();
    world.deselectZone();
    world.flushSubscriptions();

    expect(layoutEvents.filter((type) => type === 'zone-changed')).toHaveLength(2);
    expect(world.hasActiveZone()).toBe(false);
  });

  test('hasZone and getZoneById helpers work', () => {
    const world = new World(1000, 1000);
    const objectA = createWorldObject({
      id: 'a',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        objects: [objectA],
      })
    );

    expect(world.hasZone('zone-a')).toBe(true);
    expect(world.hasZone('missing')).toBe(false);
    expect(world.getZoneById('zone-a')?.id).toBe('zone-a');
    expect(world.getZoneById('missing')).toBeUndefined();
  });

  test('runtime.getZoneRuntimeState reports existence, active state, and viewport visibility', () => {
    const world = new World(1000, 2000);
    const object = createWorldObject({
      id: 'zone-a-object',
      x: 0,
      y: 0,
      width: 400,
      height: 400,
    });
    world.appendChild(object);
    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 0,
        y: 0,
        width: 400,
        height: 400,
        objects: [object],
      })
    );

    const runtime = new Runtime(new MockRenderer(), world, {
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      scale: 1,
    });
    runtime.stop();

    expect(runtime.getZoneRuntimeState('zone-a')).toEqual({
      zoneId: 'zone-a',
      exists: true,
      active: false,
      visibleInViewport: true,
    });

    runtime.selectZone('zone-a');
    expect(runtime.getZoneRuntimeState('zone-a').active).toBe(true);

    runtime.setViewport({ x: 800, y: 800, width: 300, height: 300 });
    expect(runtime.getZoneRuntimeState('zone-a').visibleInViewport).toBe(false);

    expect(runtime.getZoneRuntimeState('missing-zone')).toEqual({
      zoneId: 'missing-zone',
      exists: false,
      active: false,
      visibleInViewport: false,
    });
  });

  test('runtime.goToZone returns true and starts a transition for existing zones', () => {
    const world = new World(1000, 2000);
    const object = createWorldObject({
      id: 'page-1-object',
      x: 0,
      y: 0,
      width: 1000,
      height: 1200,
    });
    world.appendChild(object);
    world.addZone(
      new Zone({
        id: 'page-1',
        x: 0,
        y: 0,
        width: 1000,
        height: 1200,
        objects: [object],
      })
    );

    const runtime = new Runtime(new MockRenderer(), world, {
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      scale: 1,
    });
    runtime.stop();

    const didNavigate = runtime.goToZone('page-1');

    expect(didNavigate).toBe(true);
    expect(world.getActiveZone()?.id).toBe('page-1');
    expect(runtime.transitionManager.getPendingTransition().done).toBe(false);
  });

  test('runtime defaults visibility ratio to 100 percent', () => {
    const runtime = new Runtime(new MockRenderer(), new World(1000, 1000), {
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      scale: 1,
    });
    runtime.stop();

    expect(runtime.options.visibilityRatio).toBe(1);
  });

  test('runtime.getBounds uses correct axis math when constrained to a zone', () => {
    const world = new World(1000, 2000);
    const object = createWorldObject({
      id: 'z-object',
      x: 100,
      y: 200,
      width: 300,
      height: 400,
    });
    world.appendChild(object);
    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 100,
        y: 200,
        width: 300,
        height: 400,
        objects: [object],
      })
    );

    const runtime = new Runtime(new MockRenderer(), world, {
      x: 120,
      y: 220,
      width: 100,
      height: 100,
      scale: 1,
    });
    runtime.stop();

    runtime.selectZone('zone-a');
    const bounds = runtime.getBounds({ padding: 0 });

    expect(bounds.minX).toBe(100);
    expect(bounds.maxX).toBe(300);
    expect(bounds.minY).toBe(200);
    expect(bounds.maxY).toBe(500);
  });

  test('zone manual bounds override object-derived bounds', () => {
    const world = new World(1000, 1000);
    const object = createWorldObject({
      id: 'z-object',
      x: 100,
      y: 100,
      width: 400,
      height: 400,
    });
    world.appendChild(object);
    world.addZone(
      new Zone({
        id: 'zone-manual',
        x: 10,
        y: 20,
        width: 80,
        height: 60,
        margin: 5,
        objects: [object],
      })
    );

    const zone = world.getZoneById('zone-manual');
    expect(zone).toBeDefined();
    expect(zone!.points[1]).toBe(5);
    expect(zone!.points[2]).toBe(15);
    expect(zone!.points[3]).toBe(95);
    expect(zone!.points[4]).toBe(85);
  });

  test('runtime zone zoom constrains without extra global pan padding', () => {
    const world = new World(1000, 1000);
    const object = createWorldObject({
      id: 'z-object',
      x: 100,
      y: 100,
      width: 400,
      height: 400,
    });
    world.appendChild(object);
    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 100,
        y: 100,
        width: 400,
        height: 400,
        objects: [object],
      })
    );

    const runtime = new Runtime(new MockRenderer(), world, {
      x: 150,
      y: 150,
      width: 100,
      height: 100,
      scale: 1,
    });
    runtime.stop();

    runtime.selectZone('zone-a');
    const zoomed = runtime.getZoomedPosition(2, {});

    expect(zoomed[1]).toBeGreaterThanOrEqual(100);
    expect(zoomed[2]).toBeGreaterThanOrEqual(100);
  });

  test('runtime.getZoomedPosition applies transforms from provided base targets', () => {
    const runtime = new Runtime(new ResponsiveRenderer(), new World(1000, 1000), {
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      scale: 1,
    });
    runtime.stop();

    const fromPos = DnaFactory.singleBox(200, 160, 100, 120);
    const zoomed = runtime.getZoomedPosition(2, { fromPos });

    expect(zoomed[1]).toBe(0);
    expect(zoomed[2]).toBe(40);
    expect(zoomed[3]).toBe(400);
    expect(zoomed[4]).toBe(360);
  });

  test('runtime.constrainTarget restores zoomed-out targets to the allowed scale', () => {
    const runtime = new Runtime(new ResponsiveRenderer(), new World(1000, 1000), {
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      scale: 1,
    });
    runtime.stop();

    const oversized = DnaFactory.singleBox(2000, 1600, -500, -400);
    const [isConstrained, constrained] = runtime.constrainTarget(oversized, {
      origin: { x: 500, y: 400 },
    });

    expect(isConstrained).toBe(true);
    expect(runtime.renderer.getScale(constrained[3] - constrained[1], constrained[4] - constrained[2])).toBeCloseTo(
      0.8
    );
    expect(constrained[1]).toBeGreaterThanOrEqual(-250);
    expect(constrained[2]).toBeGreaterThanOrEqual(-200);
  });

  test('runtime.goToZone returns false for unknown zones', () => {
    const runtime = new Runtime(new MockRenderer(), new World(1000, 1000), {
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      scale: 1,
    });
    runtime.stop();

    const didNavigate = runtime.goToZone('missing-zone');

    expect(didNavigate).toBe(false);
    expect(runtime.world.hasActiveZone()).toBe(false);
  });

  test('zone selection fades outside objects then keeps them dimmed', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    const world = new World(1000, 1000);
    const objectA = createWorldObject({
      id: 'a',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const objectB = createWorldObject({
      id: 'b',
      x: 200,
      y: 200,
      width: 100,
      height: 100,
    });
    world.appendChild(objectA);
    world.appendChild(objectB);
    world.addZone(
      new Zone({
        id: 'zone-a',
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        objects: [objectA],
      })
    );
    world.addZone(
      new Zone({
        id: 'zone-b',
        x: 200,
        y: 200,
        width: 100,
        height: 100,
        objects: [objectB],
      })
    );

    world.selectZone('zone-a');
    const target = DnaFactory.singleBox(1000, 1000, 0, 0);
    const duringFade = world.getObjectsAt(target, false, true).map(([obj]) => obj.id);
    expect(duringFade).toContain('a');
    expect(duringFade).toContain('b');

    now = world.zoneVisibilityFadeDurationMs + 1;
    const afterFade = world.getObjectsAt(target, false, true).map(([obj]) => obj.id);
    expect(afterFade).toContain('a');
    expect(afterFade).toContain('b');

    vi.restoreAllMocks();
  });
});
