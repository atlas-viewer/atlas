/** @vitest-environment happy-dom */
import { CanvasRenderer } from '../../modules/canvas-renderer/canvas-renderer';
import { BrowserEventManager } from '../../modules/browser-event-manager/browser-event-manager';
import { type PopmotionControllerConfig, popmotionController } from '../../modules/popmotion-controller/popmotion-controller';
import { Runtime, type RuntimeOptions } from '../../renderer/runtime';
import { World } from '../../world';
import { WorldObject } from '../../world-objects/world-object';

const WIDTH = 500;
const HEIGHT = 400;
const OFFSET = { x: 30, y: 40 };

let clock = 100_000;
const cleanups: Array<() => void> = [];

beforeEach(() => {
  clock = 100_000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

function setup({
  config = { elasticZoom: true },
  world: size = { width: 2000, height: 1400 },
  runtimeOptions,
  homePaddingPx,
}: {
  config?: PopmotionControllerConfig;
  world?: { width: number; height: number };
  runtimeOptions?: Partial<RuntimeOptions>;
  homePaddingPx?: Runtime['homePaddingPx'];
} = {}) {
  const element = document.createElement('canvas');
  document.body.append(element);
  const bounds = { ...OFFSET, left: OFFSET.x, top: OFFSET.y, width: WIDTH, height: HEIGHT };
  element.getBoundingClientRect = () => ({ ...bounds }) as DOMRect;
  element.width = WIDTH;
  element.height = HEIGHT;
  const context: any = new Proxy(
    { globalAlpha: 1 },
    { get: (target: any, key) => (key in target ? target[key] : () => undefined) }
  );
  element.getContext = (() => context) as any;
  const world = new World(size.width, size.height);
  world.appendChild(WorldObject.createWithProps({ id: 'page', x: 0, y: 0, ...size }));
  const renderer = new CanvasRenderer(element, {});
  const runtime = new Runtime(renderer, world, { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale: 1 }, [], runtimeOptions);
  runtime.stop();
  runtime.setHomePaddingPx(homePaddingPx);
  runtime.goHome();
  const stop = popmotionController({ parentElement: element, ...config }).start(runtime);
  const events = new BrowserEventManager(element, runtime);
  cleanups.push(() => {
    stop();
    events.stop();
    runtime.dispose();
  });

  function frame(delta = 16) {
    clock += delta;
    runtime.world.flushSubscriptions();
    runtime.hook('useFrame', delta);
    runtime.transitionManager.runTransition(runtime.target, delta);
    runtime.hook('useBeforeFrame', delta);
  }
  function run(ms: number, delta = 16) {
    for (let t = 0; t < ms; t += delta) frame(delta);
  }
  function send(node: EventTarget, type: string, props: Record<string, unknown>) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.entries(props).forEach(([key, value]) => Object.defineProperty(event, key, { value, configurable: true }));
    node.dispatchEvent(event);
    return event;
  }
  const client = (x: number, y: number) => ({ clientX: x + OFFSET.x, clientY: y + OFFSET.y });
  function wheel(deltaY: number, x = 250, y = 200, extra: Record<string, unknown> = {}) {
    return send(element, 'wheel', { deltaY, deltaX: 0, deltaMode: 0, ctrlKey: false, metaKey: false, ...client(x, y), ...extra });
  }
  function touch(type: string, points: Array<[number, number, number]>) {
    const touches: any = points.map(([identifier, x, y]) => ({ identifier, ...client(x, y) }));
    touches.item = (i: number) => touches[i];
    return send(element, type, { touches });
  }
  function mouse(type: string, x: number, y: number) {
    const node = type === 'mousedown' ? element : window;
    return send(node, type, { which: 1, button: 0, ...client(x, y) });
  }
  function gesture(type: string, scale: number, x = 250, y = 200) {
    return send(element, type, { scale, ...client(x, y) });
  }

  const scale = () => runtime.getScaleFactor();
  const home = () => {
    const target = runtime.getHomeTarget();
    return { x: target.x + target.width / 2, y: target.y + target.height / 2, scale: WIDTH / target.width };
  };
  const centre = () => runtime.getViewportCenter();
  const relative = () => scale() / home().scale;
  function expectHome(digits = 4) {
    expect(relative()).toBeCloseTo(1, digits);
    expect(centre().x).toBeCloseTo(home().x, 1);
    expect(centre().y).toBeCloseTo(home().y, 1);
  }
  /** The world point under a screen position. */
  const under = (x: number, y: number) => ({ ...runtime.viewerToWorld(x, y) });
  const screenOf = (point: { x: number; y: number }) => {
    const box = runtime.worldToViewer(point.x, point.y, 0, 0);
    return { x: box.x, y: box.y };
  };
  /** Zoom about the middle with the programmatic API, then finish the animation. */
  function zoomTo(factor: number, point?: { x: number; y: number }) {
    runtime.world.zoomTo(1 / factor, point);
    run(4000);
  }

  return { element, runtime, stop, frame, run, wheel, touch, mouse, gesture, scale, home, centre, relative, expectHome, under, screenOf, zoomTo };
}

describe('default behaviour is unchanged', () => {
  test('a wheel still stops hard at fit', () => {
    const h = setup({ config: {} });
    for (let i = 0; i < 5; i++) {
      h.wheel(100);
      h.run(500);
    }
    expect(h.relative()).toBeCloseTo(1, 4);
    expect(h.runtime.fitMinZoomToHome).toBe(false);
  });

  test('a pinch past fit is still unresisted until release', () => {
    const h = setup({ config: {} });
    h.touch('touchstart', [[1, 150, 200], [2, 350, 200]]);
    h.touch('touchmove', [[1, 200, 200], [2, 300, 200]]);
    h.frame();
    expect(h.relative()).toBeCloseTo(0.5, 3);
  });
});

describe('wheel', () => {
  test('stays anchored under the cursor while inside the limits', () => {
    const h = setup();
    const anchor = h.under(330, 140);
    h.wheel(-120, 330, 140);
    h.run(400);
    expect(h.relative()).toBeGreaterThan(1);
    expect(h.screenOf(anchor).x).toBeCloseTo(330, 3);
    expect(h.screenOf(anchor).y).toBeCloseTo(140, 3);
  });

  test('goes elastically below fit and settles home once the wheel is quiet', () => {
    const h = setup();
    for (let i = 0; i < 8; i++) {
      h.wheel(120, 330, 140);
      h.frame(30);
    }
    const stretched = h.relative();
    expect(stretched).toBeLessThan(0.95);
    expect(stretched).toBeGreaterThan(Math.exp(-1 / 2.2));
    // Still inside the quiet period.
    h.run(100);
    expect(h.relative()).toBeLessThan(0.95);
    h.run(100);
    const settling = h.relative();
    expect(settling).toBeGreaterThan(stretched);
    h.run(400);
    h.expectHome();
    expect(h.runtime.transitionManager.hasPending()).toBe(false);
  });

  test('the settle takes the configured time', () => {
    const h = setup({ config: { elasticZoom: { settleDuration: 1000, wheelReleaseDelay: 300 } } });
    for (let i = 0; i < 8; i++) {
      h.wheel(120);
      h.frame(30);
    }
    h.run(300);
    h.run(500);
    expect(h.relative()).toBeLessThan(0.9999);
    h.run(700);
    h.expectHome();
  });

  test('options are read live', () => {
    const options = { resistance: 20 };
    const h = setup({ config: { elasticZoom: options } });
    for (let i = 0; i < 6; i++) h.wheel(120), h.frame(40);
    h.frame(100);
    const firm = h.relative();
    h.run(600);
    options.resistance = 0.2;
    for (let i = 0; i < 6; i++) h.wheel(120), h.frame(40);
    h.frame(100);
    expect(h.relative()).toBeLessThan(firm - 0.05);
  });

  test('eases off-centre content back to centre while zooming out, without jumps', () => {
    const h = setup();
    h.zoomTo(1.6, h.under(120, 100));
    let previous = h.screenOf({ x: 1000, y: 700 });
    let largest = 0;
    for (let i = 0; i < 80; i++) {
      h.wheel(8, 140, 120);
      h.frame(40);
      const next = h.screenOf({ x: 1000, y: 700 });
      largest = Math.max(largest, Math.hypot(next.x - previous.x, next.y - previous.y));
      previous = next;
    }
    h.frame(120);
    expect(h.relative()).toBeLessThan(0.82);
    expect(h.centre().x).toBeCloseTo(h.home().x, 1);
    expect(h.centre().y).toBeCloseTo(h.home().y, 1);
    expect(largest).toBeLessThan(25);
  });

  test('zero-size steps do not drift the view while below fit', () => {
    const h = setup();
    h.zoomTo(1.3, h.under(100, 80));
    for (let i = 0; i < 12; i++) h.wheel(40, 100, 80), h.frame(40);
    h.frame(100);
    expect(h.relative()).toBeLessThan(1);
    const before = { ...h.centre(), scale: h.scale() };
    // A vanishingly small step is a vanishingly small move, however many arrive.
    for (let i = 0; i < 20; i++) h.wheel(1e-6, 100, 80, { ctrlKey: true }), h.frame(16);
    expect(h.centre().x).toBeCloseTo(before.x, 2);
    expect(h.centre().y).toBeCloseTo(before.y, 2);
    expect(h.scale()).toBeCloseTo(before.scale, 6);
  });

  test('is elastic past the maximum and settles about the cursor', () => {
    const h = setup();
    h.zoomTo(100, h.under(250, 200));
    const max = h.scale();
    const anchor = h.under(300, 220);
    for (let i = 0; i < 8; i++) h.wheel(-120, 300, 220), h.frame(30);
    expect(h.scale()).toBeGreaterThan(max * 1.05);
    expect(h.scale()).toBeLessThan(max * Math.exp(1 / 2.2));
    h.run(800);
    expect(h.scale()).toBeCloseTo(max, 5);
    expect(h.screenOf(anchor).x).toBeCloseTo(300, 1);
    expect(h.screenOf(anchor).y).toBeCloseTo(220, 1);
  });

  test('catching a settle with the wheel continues from where it is', () => {
    const h = setup();
    for (let i = 0; i < 10; i++) h.wheel(120), h.frame(30);
    h.run(190);
    h.frame(16);
    const mid = h.relative();
    expect(mid).toBeLessThan(0.999);
    h.wheel(2, 250, 200, { ctrlKey: true });
    h.frame(16);
    expect(Math.abs(h.relative() - mid)).toBeLessThan(0.03);
    h.run(800);
    h.expectHome();
  });

  test('reversing out of a stretch responds immediately', () => {
    const h = setup();
    for (let i = 0; i < 30; i++) h.wheel(120), h.frame(30);
    h.frame(120);
    const stretched = h.relative();
    h.wheel(-120);
    h.frame(120);
    expect(h.relative() / stretched).toBeGreaterThan(1.04);
  });

  test('reads ctrl+wheel as a trackpad pinch', () => {
    const h = setup();
    h.wheel(-20, 250, 200, { ctrlKey: true });
    h.run(300);
    expect(h.relative()).toBeCloseTo(Math.exp(0.2), 3);
  });

  test('releases early on an inertial tail and ignores the rest of it', () => {
    const h = setup();
    const deltas = [90, 90, 90, 80, 70, 61, 53, 46, 40, 35, 30, 26];
    for (const delta of deltas) h.wheel(delta), h.frame(16);
    // The tail keeps arriving, yet the view is already on its way home.
    let previous = h.relative();
    let lowest = previous;
    for (let delta = 22; delta > 1; delta *= 0.92) {
      h.wheel(delta);
      h.frame(16);
      expect(h.relative()).toBeGreaterThanOrEqual(previous - 1e-9);
      previous = h.relative();
    }
    expect(lowest).toBeLessThan(0.99);
    h.run(400);
    h.expectHome();
    // A fresh push is obeyed.
    h.run(300);
    for (let i = 0; i < 3; i++) h.wheel(90), h.frame(30);
    expect(h.relative()).toBeLessThan(0.99);
  });

  test('wheel during a mouse drag zooms and leaves the drag working', () => {
    const h = setup();
    h.zoomTo(2);
    h.mouse('mousedown', 250, 200);
    // Past the hold-to-home tolerance, so the drag is under way.
    h.mouse('mousemove', 270, 200);
    h.frame();
    const before = h.scale();
    h.wheel(-120, 270, 200);
    h.frame();
    expect(h.scale()).toBeGreaterThan(before);
    const held = h.under(270, 200);
    h.mouse('mousemove', 280, 210);
    h.frame();
    expect(h.screenOf(held).x).toBeCloseTo(280, 3);
    expect(h.screenOf(held).y).toBeCloseTo(210, 3);
  });

  test('a Safari trackpad pinch follows the gesture and settles when it ends', () => {
    const h = setup();
    expect(h.gesture('gesturestart', 1).defaultPrevented).toBe(true);
    h.gesture('gesturechange', 0.4);
    h.run(1000);
    expect(h.relative()).toBeLessThan(0.75);
    h.gesture('gestureend', 0.4);
    h.run(400);
    h.expectHome();
  });

  test('Safari gesture events are ignored while fingers are on a touch screen', () => {
    const h = setup();
    h.touch('touchstart', [[1, 200, 200]]);
    h.gesture('gesturestart', 1);
    h.gesture('gesturechange', 0.3);
    h.frame();
    expect(h.relative()).toBeCloseTo(1, 4);
  });
});

describe('touch', () => {
  function pinchOut(h: ReturnType<typeof setup>) {
    h.touch('touchstart', [[1, 100, 120]]);
    h.touch('touchstart', [[1, 100, 120], [2, 300, 320]]);
    h.touch('touchmove', [[1, 190, 210], [2, 250, 270]]);
    h.frame();
  }

  test('pinching below fit is resisted and centred, and release settles home', () => {
    const h = setup();
    h.zoomTo(2, h.under(100, 100));
    pinchOut(h);
    expect(h.relative()).toBeLessThan(0.82);
    expect(h.relative()).toBeGreaterThan(Math.exp(-1 / 2.2));
    expect(h.centre().x).toBeCloseTo(h.home().x, 1);
    expect(h.centre().y).toBeCloseTo(h.home().y, 1);
    h.run(500);
    expect(h.relative()).toBeLessThan(0.82);
    h.touch('touchend', []);
    h.run(400);
    h.expectHome();
  });

  test('the point between the fingers stays under them above fit', () => {
    const h = setup();
    h.zoomTo(2);
    h.touch('touchstart', [[1, 200, 200], [2, 300, 200]]);
    const anchor = h.under(250, 200);
    h.touch('touchmove', [[1, 185, 220], [2, 335, 220]]);
    h.frame();
    expect(h.screenOf(anchor).x).toBeCloseTo(260, 3);
    expect(h.screenOf(anchor).y).toBeCloseTo(220, 3);
    h.touch('touchend', []);
    const released = h.scale();
    h.run(400);
    expect(h.scale()).toBeCloseTo(released, 6);
  });

  test('a pinch depends on where the fingers are, not on the route there', () => {
    const direct = setup();
    pinchOut(direct);
    const meandering = setup();
    meandering.touch('touchstart', [[1, 100, 120], [2, 300, 320]]);
    for (const [a, b] of [[40, 380], [230, 240], [10, 300]]) {
      meandering.touch('touchmove', [[1, a, a], [2, b, b]]);
      meandering.frame();
    }
    meandering.touch('touchmove', [[1, 190, 210], [2, 250, 270]]);
    meandering.frame();
    expect(meandering.scale()).toBeCloseTo(direct.scale(), 8);
    expect(meandering.centre().x).toBeCloseTo(direct.centre().x, 4);
    expect(meandering.centre().y).toBeCloseTo(direct.centre().y, 4);
  });

  test('lifting one finger and then the other settles home', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchend', [[2, 250, 270]]);
    h.frame(20);
    h.touch('touchmove', [[2, 252, 271]]);
    h.frame(20);
    h.touch('touchend', []);
    h.run(400);
    h.expectHome();
  });

  test('the finger left behind settles the zoom and then drags without a jump', () => {
    const h = setup();
    h.zoomTo(1.6);
    h.touch('touchstart', [[1, 200, 200], [2, 300, 200]]);
    h.touch('touchmove', [[1, 150, 200], [2, 350, 200]]);
    h.frame();
    const zoomed = h.scale();
    h.touch('touchend', [[2, 350, 200]]);
    h.run(100);
    h.touch('touchmove', [[2, 353, 200]]);
    h.frame();
    const before = { ...h.centre() };
    // Past the slop the finger takes hold where it is.
    h.touch('touchmove', [[2, 370, 200]]);
    expect(h.centre().x).toBeCloseTo(before.x, 4);
    const held = h.under(370, 200);
    h.run(100);
    h.touch('touchmove', [[2, 300, 240]]);
    h.frame();
    expect(h.screenOf(held).x).toBeCloseTo(300, 3);
    expect(h.screenOf(held).y).toBeCloseTo(240, 3);
    expect(h.scale()).toBeCloseTo(zoomed, 6);
    h.run(100);
    h.touch('touchend', []);
    h.run(600);
    expect(h.screenOf(held).x).toBeCloseTo(300, 0);
  });

  test('a pinch past the maximum settles under the finger left behind', () => {
    const h = setup();
    h.zoomTo(4);
    const max = h.scale();
    h.touch('touchstart', [[1, 200, 200], [2, 300, 200]]);
    h.touch('touchmove', [[1, 150, 200], [2, 350, 200]]);
    expect(h.scale()).toBeGreaterThan(max * 1.1);
    h.touch('touchend', [[2, 350, 200]]);
    h.frame(40);
    h.touch('touchmove', [[2, 330, 200]]);
    const held = h.under(330, 200);
    h.run(400);
    expect(h.scale()).toBeCloseTo(max, 6);
    expect(h.screenOf(held).x).toBeCloseTo(330, 2);
    h.touch('touchend', []);
  });

  test('dragging on with one finger after pinching out still comes home', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchend', [[2, 250, 270]]);
    h.frame(20);
    h.touch('touchmove', [[2, 270, 270]]);
    h.frame(20);
    const mid = h.relative();
    expect(mid).toBeLessThan(0.99);
    for (let x = 275; x <= 340; x += 5) h.touch('touchmove', [[2, x, 270]]), h.frame(30);
    // The scale finished settling while the finger kept dragging.
    expect(h.relative()).toBeCloseTo(1, 4);
    expect(h.centre().x).toBeLessThan(h.home().x - 10);
    expect(h.centre().y).toBeCloseTo(h.home().y, 1);
    h.run(100);
    h.touch('touchend', []);
    h.run(1500);
    h.expectHome(3);
  });

  test('a second finger can rejoin without a jump', () => {
    const h = setup();
    h.zoomTo(3);
    h.touch('touchstart', [[1, 200, 200], [2, 300, 200]]);
    h.touch('touchmove', [[1, 180, 200], [2, 320, 200]]);
    h.touch('touchend', [[2, 320, 200]]);
    const before = { ...h.centre(), scale: h.scale() };
    h.touch('touchstart', [[2, 320, 200], [3, 180, 200]]);
    h.touch('touchmove', [[2, 320, 200], [3, 180, 200]]);
    h.frame();
    expect(h.scale()).toBeCloseTo(before.scale, 6);
    expect(h.centre().x).toBeCloseTo(before.x, 3);
  });

  test('grabbing a settle with two fingers does not jump', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchend', []);
    h.run(48);
    const mid = { ...h.centre(), scale: h.scale() };
    h.touch('touchstart', [[3, 200, 200], [4, 300, 200]]);
    h.touch('touchmove', [[3, 200, 200], [4, 300, 200]]);
    h.frame();
    expect(h.scale()).toBeCloseTo(mid.scale, 8);
    expect(h.centre().x).toBeCloseTo(mid.x, 2);
    expect(h.centre().y).toBeCloseTo(mid.y, 2);
  });

  test('a cancelled pinch also settles', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchcancel', []);
    h.run(400);
    h.expectHome();
  });

  test('works with touch rotation disabled', () => {
    const h = setup({ config: { elasticZoom: true, enableTouchRotation: false } });
    pinchOut(h);
    expect(h.relative()).toBeLessThan(0.82);
    h.touch('touchend', []);
    h.run(400);
    h.expectHome();
  });

  test('a rotating pinch below fit settles to fit at the snapped angle', () => {
    const h = setup();
    h.touch('touchstart', [[1, 100, 200], [2, 400, 200]]);
    h.touch('touchmove', [[1, 250, 120], [2, 250, 280]]);
    h.run(300);
    expect(h.relative()).toBeLessThan(1);
    h.touch('touchend', []);
    h.run(500);
    expect(h.runtime.viewRotation).toBeCloseTo(90, 6);
    h.expectHome();
  });

  test('a tap during a settle lets it finish', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchend', []);
    h.run(48);
    h.touch('touchstart', [[7, 200, 200]]);
    h.run(32);
    h.touch('touchend', []);
    h.run(400);
    h.expectHome();
  });
});

describe('dragging', () => {
  test('rubber bands past an edge and returns without a fling', () => {
    const h = setup();
    h.zoomTo(3);
    const held = h.under(250, 200);
    h.mouse('mousedown', 10, 200);
    h.mouse('mousemove', 3010, 200);
    h.frame();
    const stretch = -h.screenOf({ x: 0, y: 0 }).x * -1;
    expect(stretch).toBeGreaterThan(0);
    expect(stretch).toBeLessThan(WIDTH * 0.35);
    h.run(200);
    h.mouse('mouseup', 3010, 200);
    h.run(1500);
    expect(h.screenOf({ x: 0, y: 0 }).x).toBeCloseTo(0, 0);
    expect(h.screenOf(held).x).toBeGreaterThan(250);
    expect(h.runtime.panMomentumActive).toBe(false);
  });

  test('a flick glides and comes to rest inside the bounds', () => {
    const h = setup();
    h.zoomTo(3);
    h.mouse('mousedown', 100, 200);
    for (let x = 120; x <= 220; x += 20) {
      clock += 16;
      h.mouse('mousemove', x, 200);
    }
    const released = h.centre().x;
    h.mouse('mouseup', 220, 200);
    h.frame();
    expect(h.runtime.panMomentumActive).toBe(true);
    h.run(3000);
    expect(h.centre().x).toBeLessThan(released - 10);
    expect(h.runtime.panMomentumActive).toBe(false);
    expect(h.screenOf({ x: 0, y: 0 }).x).toBeLessThanOrEqual(0.5);
  });

  test('a click does not move the view', () => {
    const h = setup();
    h.runtime.setViewport({ x: -900, y: -600 });
    const before = { ...h.centre() };
    h.mouse('mousedown', 100, 100);
    h.mouse('mouseup', 100, 100);
    h.run(800);
    expect(h.centre()).toEqual(before);
  });

  test('vertical drag is locked at minimum zoom when asked', () => {
    const h = setup({ config: { elasticZoom: { lockVerticalPanAtMinimum: true } } });
    h.mouse('mousedown', 250, 200);
    h.mouse('mousemove', 320, 290);
    h.frame();
    expect(h.centre().x).toBeLessThan(h.home().x);
    expect(h.centre().y).toBeCloseTo(h.home().y, 6);
    h.mouse('mouseup', 320, 290);
    h.run(2000);
    h.expectHome(3);
    h.zoomTo(2);
    const y = h.centre().y;
    h.mouse('mousedown', 250, 200);
    h.mouse('mousemove', 250, 250);
    h.frame();
    expect(h.centre().y).toBeLessThan(y);
  });
});

describe('other camera controls', () => {
  test('zoom buttons stop hard at fit and cancel a stretched wheel', () => {
    const h = setup();
    for (let i = 0; i < 8; i++) h.wheel(120), h.frame(30);
    h.runtime.world.zoomOut();
    h.run(3000);
    h.expectHome(3);
    h.runtime.world.zoomIn();
    h.run(3000);
    expect(h.relative()).toBeGreaterThan(1.5);
  });

  test('a button pressed below fit cannot come to rest below fit', () => {
    const h = setup();
    h.gesture('gesturestart', 1);
    h.gesture('gesturechange', 0.3);
    h.runtime.world.zoomTo(0.95);
    h.run(3000);
    expect(h.relative()).toBeGreaterThanOrEqual(1 - 1e-4);
  });

  test('double click still zooms in', () => {
    const h = setup();
    for (let i = 0; i < 2; i++) {
      h.mouse('mousedown', 200, 200);
      h.runtime.world.dispatchEvent('onClick', { atlas: { x: 800, y: 700 } } as any);
      h.mouse('mouseup', 200, 200);
      clock += 80;
    }
    h.run(3000);
    expect(h.relative()).toBeCloseTo(2, 2);
  });

  test('double tap still toggles between fit and fill', () => {
    const h = setup();
    for (let i = 0; i < 2; i++) {
      h.touch('touchstart', [[i + 1, 200, 200]]);
      h.frame(40);
      h.touch('touchend', []);
      h.frame(40);
    }
    h.run(1200);
    expect(h.relative()).toBeGreaterThan(1.1);
  });

  test('go home overrides an elastic gesture', () => {
    const h = setup();
    h.zoomTo(3);
    h.wheel(-120);
    h.runtime.world.goHome(true);
    h.run(1000);
    h.expectHome(3);
  });

  test('padded home is the resting minimum for every path', () => {
    const h = setup({ homePaddingPx: { top: 20, bottom: 60, left: 20, right: 20 } });
    for (let i = 0; i < 8; i++) h.wheel(120), h.frame(30);
    h.run(800);
    h.expectHome(3);
    const rest = { ...h.centre() };
    h.runtime.world.constraintBounds();
    h.run(800);
    expect(h.centre().x).toBeCloseTo(rest.x, 1);
    expect(h.centre().y).toBeCloseTo(rest.y, 1);
    h.runtime.world.zoomOut();
    h.run(3000);
    h.expectHome(3);
  });

  test('settles to fit in a rotated and mirrored view', () => {
    const h = setup();
    h.runtime.rotateBy(90);
    h.runtime.viewFlip = true;
    h.runtime.goHome();
    h.zoomTo(2);
    const anchor = h.under(300, 150);
    h.wheel(-120, 300, 150);
    h.run(400);
    expect(h.screenOf(anchor).x).toBeCloseTo(300, 2);
    expect(h.screenOf(anchor).y).toBeCloseTo(150, 2);
    for (let i = 0; i < 30; i++) h.wheel(120, 300, 150), h.frame(30);
    h.run(800);
    h.expectHome(3);
  });

  test('a limit below fit disables recentring but stays elastic', () => {
    const h = setup({ runtimeOptions: { maxUnderZoom: 0.5 } });
    h.touch('touchstart', [[1, 50, 100], [2, 450, 100]]);
    h.touch('touchmove', [[1, 240, 100], [2, 260, 100]]);
    h.frame();
    expect(h.relative()).toBeLessThan(0.5);
    expect(h.relative()).toBeGreaterThan(0.5 * Math.exp(-1 / 2.2));
    h.touch('touchend', []);
    h.run(500);
    expect(h.relative()).toBeCloseTo(0.5, 3);
  });

  test('resizing mid-gesture leaves a valid view', () => {
    const h = setup();
    for (let i = 0; i < 8; i++) h.wheel(120), h.frame(30);
    h.element.getBoundingClientRect = () => ({ x: 30, y: 40, left: 30, top: 40, width: 400, height: 500 }) as DOMRect;
    h.element.width = 400;
    h.element.height = 500;
    h.runtime.resize(500, 400, 400, 500);
    h.run(800);
    const target = h.runtime.getHomeTarget();
    expect(h.scale()).toBeGreaterThanOrEqual((400 / target.width) * (1 - 1e-3));
    expect(h.runtime.transitionManager.hasPending()).toBe(false);
  });

  test('a resize does not end a pinch which is still held', () => {
    const h = setup();
    h.touch('touchstart', [[1, 100, 200], [2, 400, 200]]);
    h.touch('touchmove', [[1, 220, 200], [2, 280, 200]]);
    h.element.getBoundingClientRect = () => ({ x: 30, y: 40, left: 30, top: 40, width: 500, height: 360 }) as DOMRect;
    h.element.height = 360;
    h.runtime.resize(500, 500, 400, 360);
    h.frame();
    h.touch('touchmove', [[1, 230, 200], [2, 270, 200]]);
    h.frame();
    expect(h.relative()).toBeLessThan(0.82);
    h.touch('touchend', []);
    h.run(400);
    h.expectHome(3);
  });

  test('an empty world is left alone', () => {
    const h = setup();
    h.runtime.world.resize(0, 0);
    h.runtime.setHomePosition({ x: 0, y: 0, width: 0, height: 0 });
    const before = Array.from(h.runtime.target);
    h.wheel(120);
    h.touch('touchstart', [[1, 100, 200], [2, 400, 200]]);
    h.touch('touchmove', [[1, 220, 200], [2, 280, 200]]);
    h.touch('touchend', []);
    h.run(500);
    expect(Array.from(h.runtime.target)).toEqual(before);
  });

  test('stopping the controller removes its changes', () => {
    const h = setup();
    expect(h.runtime.fitMinZoomToHome).toBe(true);
    h.stop();
    expect(h.runtime.fitMinZoomToHome).toBe(false);
    expect(h.gesture('gesturestart', 1).defaultPrevented).toBe(false);
  });
});

describe('reduced motion', () => {
  const reduced = { config: { elasticZoom: { reducedMotion: true } } };

  test('a wheel stops at the limit with nothing to animate back', () => {
    const h = setup(reduced);
    for (let i = 0; i < 8; i++) {
      h.wheel(120);
      h.frame(30);
      expect(h.relative()).toBeCloseTo(1, 4);
    }
  });

  test('a pinch follows the fingers and snaps home on release', () => {
    const h = setup(reduced);
    h.touch('touchstart', [[1, 100, 200], [2, 400, 200]]);
    h.touch('touchmove', [[1, 220, 200], [2, 280, 200]]);
    h.frame();
    expect(h.relative()).toBeLessThan(0.82);
    h.touch('touchend', []);
    h.expectHome();
    expect(h.runtime.transitionManager.hasPending()).toBe(false);
  });

  test('follows the media query', () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce') })) as any;
    const h = setup();
    h.wheel(120);
    h.frame(30);
    expect(h.relative()).toBeCloseTo(1, 4);
    delete (window as any).matchMedia;
  });
});
