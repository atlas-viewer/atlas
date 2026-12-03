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

/**
 * The same input given to the default controller and to the elastic one. Home padding of
 * zero makes both agree about where fit is.
 */
function pair(options: Parameters<typeof setup>[0] = {}) {
  return [setup({ ...options, config: {} }), setup({ ...options, config: { elasticZoom: true } })] as const;
}

/** Run the same steps on both, a harness at a time so that each keeps its own clock. */
function trace(h: ReturnType<typeof setup>, steps: Array<(h: ReturnType<typeof setup>) => void>) {
  return steps.map((step) => {
    step(h);
    return Array.from(h.runtime.target);
  });
}

const notches = (count: number, deltaY: number, x: number, y: number, gap = 48, extra = {}) =>
  Array.from({ length: count }, () => [
    (h: ReturnType<typeof setup>) => void h.wheel(deltaY, x, y, extra),
    ...Array.from({ length: gap / 16 }, () => (h: ReturnType<typeof setup>) => h.frame(16)),
  ]).flat();

const SHAPES = [
  { name: 'a page much like the view', world: { width: 2000, height: 1400 }, cursor: [480, 380] },
  { name: 'a tall image', world: { width: 1000, height: 3000 }, cursor: [470, 60] },
  { name: 'a wide image', world: { width: 6000, height: 1500 }, cursor: [60, 390] },
] as const;

describe('wheel and trackpad keep the usual feel', () => {
  test('zooming in is identical to the default controller, frame by frame', () => {
    const steps = [...notches(20, -100, 330, 140), ...notches(6, -4, 100, 300, 16, { ctrlKey: true })];
    const [a, b] = pair();
    expect(trace(b, steps)).toEqual(trace(a, steps));
  });

  test('zooming out far above fit is identical to the default controller, wherever the cursor is', () => {
    const [a, b] = pair();
    a.zoomTo(4, a.under(250, 200));
    b.zoomTo(4, b.under(250, 200));
    const steps = notches(6, 100, 330, 140);
    const expected = trace(a, steps);
    expect(trace(b, steps)).toEqual(expected);
    expect(b.relative()).toBeGreaterThan(2.5);
  });

  for (const shape of SHAPES) {
    for (const gap of [48, 400]) {
      test(`zooming out ${shape.name} with a ${gap} ms rhythm arrives centred at fit without a bounce`, () => {
        const h = setup({ world: shape.world });
        h.zoomTo(5, h.under(40, 40));
        const middle = { x: shape.world.width / 2, y: shape.world.height / 2 };
        let previous = h.screenOf(middle);
        let scale = h.relative();
        let largest = 0;
        for (const step of notches(45, 100, shape.cursor[0], shape.cursor[1], gap)) {
          step(h);
          // Never below fit, and never back out of a zoom out.
          expect(h.relative()).toBeGreaterThanOrEqual(1 - 1e-4);
          expect(h.relative()).toBeLessThanOrEqual(scale + 1e-4);
          scale = h.relative();
          const next = h.screenOf(middle);
          largest = Math.max(largest, Math.hypot(next.x - previous.x, next.y - previous.y));
          previous = next;
        }
        h.run(1500);
        h.expectHome(3);
        // No single frame moves the image far, so there is no snap at the end.
        expect(largest).toBeLessThan(60);
        expect(Math.hypot(h.screenOf(middle).x - previous.x, h.screenOf(middle).y - previous.y)).toBeLessThan(1);
      });
    }
  }

  test('the zoom curve while zooming out is the default one', () => {
    const [a, b] = pair();
    a.zoomTo(5);
    b.zoomTo(5);
    const scales = (h: ReturnType<typeof setup>) =>
      notches(25, 100, 450, 350).map((step) => (step(h), h.scale()));
    const expected = scales(a);
    // Edge clamping rounds the viewport to whole world units, so allow for that and no more.
    scales(b).forEach((value, i) => expect(value / expected[i]).toBeCloseTo(1, 3));
  });

  test('a wheel at fit stays still', () => {
    const h = setup();
    for (const step of notches(8, 120, 330, 140)) {
      step(h);
      h.expectHome(3);
    }
  });

  test('stops at the maximum like the default controller', () => {
    const [a, b] = pair();
    a.zoomTo(100);
    b.zoomTo(100);
    const steps = notches(8, -120, 300, 220);
    const expected = trace(a, steps);
    expect(trace(b, steps)).toEqual(expected);
  });


  test('a mouse drag and flick are identical to the default controller', () => {
    const steps: Array<(h: ReturnType<typeof setup>) => void> = [
      (h) => void h.mouse('mousedown', 100, 200),
      ...Array.from({ length: 6 }, (_, i) => (h: ReturnType<typeof setup>) => {
        h.mouse('mousemove', 120 + i * 60, 200 + i * 20);
        h.frame(16);
      }),
      (h) => void h.mouse('mouseup', 420, 300),
      ...Array.from({ length: 120 }, () => (h: ReturnType<typeof setup>) => h.frame(16)),
    ];
    const [a, b] = pair();
    a.zoomTo(3);
    b.zoomTo(3);
    const expected = trace(a, steps);
    expect(trace(b, steps)).toEqual(expected);
  });

  test('a Safari trackpad pinch follows the gesture and stops at fit, centred', () => {
    const h = setup();
    h.zoomTo(4, h.under(80, 80));
    expect(h.gesture('gesturestart', 1, 400, 300).defaultPrevented).toBe(true);
    let scale = h.relative();
    for (let i = 1; i <= 40; i++) {
      h.gesture('gesturechange', 1 - i * 0.022, 400, 300);
      h.frame(16);
      expect(h.relative()).toBeGreaterThanOrEqual(1 - 1e-4);
      expect(h.relative()).toBeLessThanOrEqual(scale + 1e-4);
      scale = h.relative();
    }
    h.gesture('gestureend', 0.12);
    h.run(800);
    h.expectHome(3);
    h.gesture('gesturestart', 1);
    h.gesture('gesturechange', 2);
    h.frame(16);
    expect(h.relative()).toBeCloseTo(2, 3);
  });

  test('Safari gesture events are ignored while fingers are on a touch screen', () => {
    const h = setup();
    h.touch('touchstart', [[1, 100, 200], [2, 400, 200]]);
    h.gesture('gesturestart', 1);
    h.gesture('gesturechange', 3);
    h.frame(16);
    expect(h.relative()).toBeCloseTo(1, 4);
  });
});

/** Where the content point at the middle of the image sits on screen, against scale. */
function walk(h: ReturnType<typeof setup>, deltaY: number, x: number, y: number, until: () => boolean) {
  const path: Array<{ scale: number; x: number; y: number }> = [];
  const note = () => path.push({ scale: h.scale(), x: h.centre().x, y: h.centre().y });
  note();
  for (let i = 0; i < 200 && !until(); i++) {
    h.wheel(deltaY, x, y);
    h.run(640);
    note();
  }
  return path;
}

/** The distance on screen between a camera and a recorded path at the same scale. */
function offPath(path: Array<{ scale: number; x: number; y: number }>, at: { scale: number; x: number; y: number }) {
  const sorted = [...path].sort((a, b) => a.scale - b.scale);
  const i = Math.max(1, sorted.findIndex((p) => p.scale >= at.scale));
  const a = sorted[i - 1];
  const b = sorted[i] ?? a;
  // An anchored zoom is a straight line against the reciprocal of the scale.
  const t = a.scale === b.scale ? 0 : Math.max(0, Math.min(1, (1 / at.scale - 1 / a.scale) / (1 / b.scale - 1 / a.scale)));
  return Math.hypot(at.x - a.x - (b.x - a.x) * t, at.y - a.y - (b.y - a.y) * t) * at.scale;
}

const CORNERS = [
  ['bottom right', 440, 360],
  ['bottom left', 60, 360],
  ['top right', 440, 40],
  ['beside the image', 495, 200],
] as const;

describe('zooming out retraces zooming in', () => {
  for (const shape of SHAPES) {
    for (const [corner, x, y] of CORNERS) {
      for (const visibilityRatio of [1, 0.5]) {
        test(`${shape.name}, ${corner}, visibility ${visibilityRatio}`, () => {
          const h = setup({ world: shape.world, runtimeOptions: { visibilityRatio } });
          const max = h.runtime.getScaleLimits().maxScale;
          const inwards = walk(h, -100, x, y, () => h.scale() >= max * 0.999);
          const outwards = walk(h, 100, x, y, () => h.relative() <= 1.0005);
          expect(inwards.length).toBeGreaterThan(5);
          for (const sample of outwards) expect(offPath(inwards, sample)).toBeLessThan(6);
          h.expectHome(3);
        });
      }
    }
  }

  // Reaching an edge on one axis must not pull the other one towards the middle.
  for (const shape of SHAPES) {
    for (const [corner, x, y] of CORNERS) {
      test(`${shape.name}, ${corner}: an axis stays under the cursor until its own edge arrives`, () => {
        const h = setup({ world: shape.world });
        const max = h.runtime.getScaleLimits().maxScale;
        walk(h, -100, x, y, () => h.scale() >= max * 0.999);
        const held = h.under(x, y);
        const free = { x: true, y: true };
        let checked = 0;
        walk(h, 100, x, y, () => {
          const near = h.screenOf({ x: 0, y: 0 });
          const far = h.screenOf({ x: shape.world.width, y: shape.world.height });
          // Free while the image still covers the view, with room to spare, along that axis.
          free.x &&= near.x < -1 && far.x > WIDTH + 1;
          free.y &&= near.y < -1 && far.y > HEIGHT + 1;
          const now = h.screenOf(held);
          if (free.x) expect(Math.abs(now.x - x)).toBeLessThan(2);
          if (free.y) expect(Math.abs(now.y - y)).toBeLessThan(2);
          if (free.x !== free.y) checked++;
          return h.relative() <= 1.0005;
        });
        expect(checked).toBeGreaterThan(0);
      });
    }
  }

  test('a drag along one axis is only corrected along that axis', () => {
    const h = setup();
    const max = h.runtime.getScaleLimits().maxScale;
    walk(h, -100, 250, 200, () => h.scale() >= max * 0.999);
    h.mouse('mousedown', 250, 200);
    h.mouse('mousemove', 250, 330);
    h.frame(16);
    clock += 500;
    h.mouse('mouseup', 250, 330);
    h.run(1500);
    walk(h, 100, 250, 200, () => {
      expect(Math.abs(h.centre().x - h.home().x) * h.scale()).toBeLessThan(2);
      return h.relative() <= 1.0005;
    });
    h.expectHome(3);
  });

  // Away from the edges nothing nudges, however the view came to be where it is.
  for (const visibilityRatio of [1, 0.5]) {
    for (const [name, x, y] of [['near the middle', 270, 190], ['towards a corner', 380, 300], ['across the view', 120, 90]] as const) {
      test(`the point ${name} stays under the cursor until an edge is near, visibility ratio ${visibilityRatio}`, () => {
        const h = setup({ runtimeOptions: { visibilityRatio } });
        const max = h.runtime.getScaleLimits().maxScale;
        walk(h, -100, 400, 320, () => h.scale() >= max * 0.999);
        // Move off the path the zoom came in on.
        h.mouse('mousedown', 250, 200);
        h.mouse('mousemove', 290, 230);
        h.frame(16);
        clock += 500;
        h.mouse('mouseup', 290, 230);
        h.run(1500);
        const held = h.under(x, y);
        const free = { x: true, y: true };
        const limit = 1 + (1 - visibilityRatio);
        let checked = 0;
        walk(h, 100, x, y, () => {
          const near = h.screenOf({ x: 0, y: 0 });
          const far = h.screenOf({ x: 2000, y: 1400 });
          const spare = { x: far.x - near.x > WIDTH * limit * 1.05, y: far.y - near.y > HEIGHT * limit * 1.05 };
          // At a ratio of 1 an edge arriving ends it; lower ratios let edges come inside the view.
          const margin = (1 - visibilityRatio) * WIDTH + 1;
          free.x &&= spare.x && near.x < margin - 2 && far.x > WIDTH - margin + 2;
          free.y &&= spare.y && near.y < (1 - visibilityRatio) * HEIGHT - 1 && far.y > visibilityRatio * HEIGHT + 1;
          const now = h.screenOf(held);
          if (free.x) expect(Math.abs(now.x - x)).toBeLessThan(2);
          if (free.y) expect(Math.abs(now.y - y)).toBeLessThan(2);
          if (free.x && free.y) checked++;
          return h.relative() <= 1.0005;
        });
        expect(checked).toBeGreaterThan(5);
        h.expectHome(3);
      });
    }
  }

  test('from somewhere else it closes steadily onto the path of the new cursor', () => {
    const world = SHAPES[0].world;
    const reference = setup({ world });
    const max = reference.runtime.getScaleLimits().maxScale;
    const path = walk(reference, -100, 60, 40, () => reference.scale() >= max * 0.999);
    const h = setup({ world });
    walk(h, -100, 440, 360, () => h.scale() >= max * 0.999);
    const gaps = walk(h, 100, 60, 40, () => h.relative() <= 1.0005).map((sample) => offPath(path, sample));
    expect(gaps[0]).toBeGreaterThan(100);
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeLessThanOrEqual(gaps[i - 1] + 3);
    expect(gaps[Math.floor(gaps.length * 0.8)]).toBeLessThan(gaps[0] * 0.2);
    expect(gaps[gaps.length - 1]).toBeLessThan(1);
    h.expectHome(3);
  });
});

/** Pinch the middle of the view down to `ratio` of the starting finger spread. */
function pinchOut(h: ReturnType<typeof setup>, ratio = 0.2) {
  h.touch('touchstart', [[1, 100, 200], [2, 400, 200]]);
  h.touch('touchmove', [[1, 250 - 150 * ratio, 200], [2, 250 + 150 * ratio, 200]]);
  h.frame();
}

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

describe('dragging with a finger', () => {
  test('rubber bands past an edge and returns without a fling', () => {
    const h = setup();
    h.zoomTo(3);
    const held = h.under(250, 200);
    h.touch('touchstart', [[1, 10, 200]]);
    h.touch('touchmove', [[1, 3010, 200]]);
    h.frame();
    const stretch = h.screenOf({ x: 0, y: 0 }).x;
    expect(stretch).toBeGreaterThan(0);
    expect(stretch).toBeLessThan(WIDTH * 0.35);
    h.run(200);
    h.touch('touchend', []);
    h.run(1500);
    expect(h.screenOf({ x: 0, y: 0 }).x).toBeCloseTo(0, 0);
    expect(h.screenOf(held).x).toBeGreaterThan(250);
    expect(h.runtime.panMomentumActive).toBe(false);
  });

  test('a flick glides and comes to rest inside the bounds', () => {
    const h = setup();
    h.zoomTo(3);
    h.touch('touchstart', [[1, 100, 200]]);
    for (let x = 120; x <= 220; x += 20) {
      clock += 16;
      h.touch('touchmove', [[1, x, 200]]);
    }
    const released = h.centre().x;
    h.touch('touchend', []);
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

  test('a click which stops a touch settle still lets the view come home', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchend', []);
    h.frame(40);
    expect(h.relative()).toBeLessThan(0.999);
    clock += 2000;
    h.mouse('mousedown', 100, 100);
    h.mouse('mouseup', 100, 100);
    h.run(800);
    h.expectHome(3);
  });

  test('vertical drag is locked at minimum zoom when asked', () => {
    const h = setup({ config: { elasticZoom: { lockVerticalPanAtMinimum: true } } });
    h.touch('touchstart', [[1, 250, 200]]);
    h.touch('touchmove', [[1, 320, 290]]);
    h.frame();
    expect(h.centre().x).toBeLessThan(h.home().x);
    expect(h.centre().y).toBeCloseTo(h.home().y, 6);
    h.touch('touchend', []);
    h.run(2000);
    h.expectHome(3);
    h.zoomTo(2);
    const y = h.centre().y;
    h.touch('touchstart', [[1, 250, 200]]);
    h.touch('touchmove', [[1, 250, 250]]);
    h.frame();
    expect(h.centre().y).toBeLessThan(y);
  });
});

describe('other camera controls', () => {
  test('zoom buttons stop hard at fit and cancel a stretched touch', () => {
    const h = setup();
    pinchOut(h);
    h.runtime.world.zoomOut();
    h.run(3000);
    h.expectHome(3);
    h.runtime.world.zoomIn();
    h.run(3000);
    expect(h.relative()).toBeGreaterThan(1.5);
  });

  test('a button pressed below fit cannot come to rest below fit', () => {
    const h = setup();
    pinchOut(h);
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

  test('resizing during a settle leaves a valid view', () => {
    const h = setup();
    pinchOut(h);
    h.touch('touchend', []);
    h.frame(40);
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
    pinchOut(h);
    h.touch('touchend', []);
    h.expectHome();
    delete (window as any).matchMedia;
  });
});

describe.each([1, 0.75, 0.5, 0.25])('visibility ratio %s', (visibilityRatio) => {
  /** How much of the view may be left empty beyond an edge of the content, in pixels. */
  const allowed = (1 - visibilityRatio) * WIDTH;
  const options = { runtimeOptions: { visibilityRatio } };

  /** Zoom in, then drag the content as far right and down as the controller will leave it. */
  function dragAway(h: ReturnType<typeof setup>, zoom: number) {
    if (zoom !== 1) h.zoomTo(zoom);
    h.mouse('mousedown', 10, 10);
    h.frame(16);
    h.mouse('mousemove', 4010, 3010);
    h.frame(16);
    clock += 500;
    h.mouse('mouseup', 4010, 3010);
    h.run(2000);
  }

  test('a mouse drag and release is identical to the default controller', () => {
    const [a, b] = pair(options);
    dragAway(a, 3);
    dragAway(b, 3);
    expect(Array.from(b.runtime.target)).toEqual(Array.from(a.runtime.target));
    expect(b.screenOf({ x: 0, y: 0 }).x).toBeCloseTo(allowed, 0);
  });

  test('zooming in is identical to the default controller', () => {
    const [a, b] = pair(options);
    const steps = notches(15, -100, 330, 140);
    expect(trace(b, steps)).toEqual(trace(a, steps));
  });

  for (const shape of SHAPES) {
    for (const zoom of [1, 1.4, 4]) {
      test(`wheeling out of ${shape.name} dragged away at ${zoom}× fit arrives centred`, () => {
        const h = setup({ ...options, world: shape.world });
        dragAway(h, zoom);
        const middle = { x: shape.world.width / 2, y: shape.world.height / 2 };
        let previous = h.screenOf(middle);
        let scale = h.relative();
        let largest = 0;
        for (const step of notches(40, 100, shape.cursor[0], shape.cursor[1])) {
          step(h);
          expect(h.relative()).toBeGreaterThanOrEqual(1 - 1e-3);
          expect(h.relative()).toBeLessThanOrEqual(scale + 1e-3);
          scale = h.relative();
          const next = h.screenOf(middle);
          largest = Math.max(largest, Math.hypot(next.x - previous.x, next.y - previous.y));
          previous = next;
        }
        h.run(1500);
        h.expectHome(3);
        expect(largest).toBeLessThan(110);
      });
    }
  }

  test('a finger drag rests no further out than the ratio allows', () => {
    const h = setup(options);
    h.zoomTo(3);
    h.touch('touchstart', [[1, 10, 200]]);
    h.touch('touchmove', [[1, 4010, 200]]);
    h.frame();
    expect(h.screenOf({ x: 0, y: 0 }).x).toBeGreaterThan(allowed);
    h.run(200);
    h.touch('touchend', []);
    h.run(2000);
    expect(h.screenOf({ x: 0, y: 0 }).x).toBeCloseTo(allowed, 0);
  });

  test('pinching out past fit still settles centred', () => {
    const h = setup(options);
    dragAway(h, 1.4);
    pinchOut(h);
    h.touch('touchend', []);
    h.run(800);
    h.expectHome(3);
  });
});

describe('custom home positions', () => {
  // The world is 2000 x 1400 in a 500 x 400 view, so the whole of it fits at 0.25.
  const homes = [
    { name: 'a detail', home: { x: 1200, y: 800, width: 600, height: 420 }, rest: { scale: 0.25, x: 1000, y: 700 } },
    { name: 'one half', home: { x: 0, y: 0, width: 1000, height: 1400 }, rest: { scale: 0.25, x: 1000, y: 700 } },
    { name: 'a wide margin', home: { x: -400, y: -300, width: 2800, height: 2000 }, rest: { scale: 500 / 2800, x: 1000, y: 700 } },
    { name: 'a lopsided margin', home: { x: -1200, y: -300, width: 3600, height: 2000 }, rest: { scale: 500 / 3600, x: 600, y: 700 } },
  ];

  for (const { name, home, rest } of homes) {
    function withHome() {
      const h = setup();
      h.runtime.setHomePosition(home);
      h.runtime.goHome();
      return h;
    }
    function expectRest(h: ReturnType<typeof setup>) {
      expect(h.scale() / rest.scale).toBeCloseTo(1, 3);
      expect(h.centre().x).toBeCloseTo(rest.x, 0);
      expect(h.centre().y).toBeCloseTo(rest.y, 0);
    }

    test(`${name}: wheeling out comes to rest fully zoomed out, without reversing`, () => {
      const h = withHome();
      h.zoomTo(2, h.under(400, 300));
      let previous = h.scale();
      for (const step of notches(60, 100, 60, 60)) {
        step(h);
        expect(h.scale()).toBeLessThanOrEqual(previous * 1.001);
        previous = h.scale();
      }
      h.run(1500);
      expectRest(h);
    });

    test(`${name}: pinching out settles in the same place`, () => {
      const h = withHome();
      for (let i = 0; i < 3; i++) {
        pinchOut(h);
        h.touch('touchend', []);
        h.run(800);
      }
      expectRest(h);
    });

    test(`${name}: going home ends where the default controller does`, () => {
      const plain = setup({ config: {} });
      const h = withHome();
      plain.runtime.setHomePosition(home);
      plain.runtime.goHome();
      for (const each of [plain, h]) {
        for (const step of notches(40, 100, 250, 200)) step(each);
        each.runtime.world.goHome(true);
        each.run(1500);
      }
      expect(h.scale() / plain.scale()).toBeCloseTo(1, 3);
      expect(h.centre().x).toBeCloseTo(plain.centre().x, 0);
      expect(h.centre().y).toBeCloseTo(plain.centre().y, 0);
    });
  }
});

function resizeTo(h: ReturnType<typeof setup>, width: number, height: number) {
  const from = h.element.getBoundingClientRect();
  h.element.getBoundingClientRect = () => ({ ...OFFSET, left: OFFSET.x, top: OFFSET.y, width, height }) as DOMRect;
  h.element.width = width;
  h.element.height = height;
  h.runtime.resize(from.width, width, from.height, height);
}

describe('resizing the viewer', () => {
  const sizes = [
    [300, 400],
    [900, 400],
    [250, 200],
    [1000, 800],
    [400, 700],
  ];
  /** Scale relative to fitting the whole 2000 x 1400 world on a canvas of this size. */
  const fitted = (h: ReturnType<typeof setup>, width: number, height: number) =>
    h.scale() / Math.min(width / 2000, height / 1400);
  function expectFitted(h: ReturnType<typeof setup>, width: number, height: number) {
    expect(fitted(h, width, height)).toBeCloseTo(1, 2);
    expect(h.centre().x).toBeCloseTo(1000, -1);
    expect(h.centre().y).toBeCloseTo(700, -1);
  }

  for (const [width, height] of sizes) {
    test(`a fitted view stays fitted at ${width} x ${height}`, () => {
      const h = setup();
      resizeTo(h, width, height);
      h.run(100);
      expectFitted(h, width, height);
    });

    test(`resizing to ${width} x ${height} while wheeling out never leaves the view further out than fit`, () => {
      const h = setup();
      h.zoomTo(1.6, h.under(60, 60));
      for (const step of notches(4, 100, 240, 180)) step(h);
      h.wheel(100, 240, 180);
      h.frame(16);
      resizeTo(h, width, height);
      h.run(100);
      expect(fitted(h, width, height)).toBeGreaterThanOrEqual(0.995);
      for (const step of notches(40, 100, width * 0.8, height * 0.8)) step(h);
      h.run(1500);
      expectFitted(h, width, height);
    });
  }

  test('repeated resizes do not drift', () => {
    const h = setup();
    for (let i = 0; i < 20; i++) {
      const [width, height] = sizes[i % sizes.length];
      resizeTo(h, width, height);
      h.frame(16);
    }
    resizeTo(h, WIDTH, HEIGHT);
    h.run(100);
    expectFitted(h, WIDTH, HEIGHT);
  });

  test('a zoomed view is resized as the default controller does it', () => {
    const [a, b] = pair();
    for (const h of [a, b]) {
      h.zoomTo(3, h.under(100, 100));
      resizeTo(h, 900, 400);
      h.run(100);
    }
    expect(Array.from(b.runtime.target)).toEqual(Array.from(a.runtime.target));
  });

  test('a view at a custom home stays there', () => {
    const h = setup();
    h.runtime.setHomePosition({ x: 1200, y: 800, width: 600, height: 420 });
    h.runtime.goHome();
    resizeTo(h, 900, 400);
    h.run(100);
    const target = h.runtime.getHomeTarget();
    expect(h.scale() / (900 / target.width)).toBeCloseTo(1, 2);
    expect(h.centre().x).toBeCloseTo(1500, -1);
    expect(h.centre().y).toBeCloseTo(1010, -1);
  });
});
