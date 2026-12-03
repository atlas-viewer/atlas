/**
 * Opt-in elastic zoom for the popmotion controller, ported from the Swift Atlas viewer.
 *
 * Touch:
 * - Zooming past either scale limit resists instead of stopping.
 * - Below fit, the content eases back towards centre while zooming out.
 * - Letting go settles to fit (or the maximum) with an anchored exponential ease-out.
 * - Drags rubber band at the edges and spring back.
 *
 * Wheel, trackpad and mouse keep the controller's usual curves and hard limits. The one
 * change is that zooming out retraces the path zooming in under the cursor would take, which
 * ends centred at fit.
 *
 * Direct manipulation keeps an unconstrained camera and derives the visible one from it
 * with `present`, so the result depends on where the input is now, not on how it got there.
 */
import type { Runtime } from '../../renderer/runtime';
import { easingFunctions } from '../../utility/easing-functions';
import { dna, DnaFactory, type Strand } from '../../utility/precise-dna';
import { rotatePoint } from '../../world-objects/world-object';
import {
  lerp,
  logLerp,
  recenterAmount,
  resistedReleaseSpeed,
  resistScale,
  rubberBand,
  settleEase,
  stepMomentumAxis,
  unresistScale,
  unrubberBand,
} from './elastic-zoom-math';

export type ElasticZoomOptions = {
  /** How firmly zoom resists past a limit. 0 is no resistance. Default 2.2. */
  resistance?: number;
  /** Ease content back to centre while zooming below fit, and settle there. Default true. */
  recenter?: boolean;
  /** Fraction below fit over which centring completes. Default 0.18. */
  recenterRange?: number;
  /** Duration of the return to fit or to the maximum, in ms. Default 250. */
  settleDuration?: number;
  /** Keep drags horizontal while at minimum zoom. Default false. */
  lockVerticalPanAtMinimum?: boolean;
  /** Edge rubber band reach as a fraction of the viewport. Default 0.35. */
  edgeResistance?: number;
  /** Override the `prefers-reduced-motion` media query. */
  reducedMotion?: boolean;
};

export const defaultElasticZoomOptions: Required<Omit<ElasticZoomOptions, 'reducedMotion'>> = {
  resistance: 2.2,
  recenter: true,
  recenterRange: 0.18,
  settleDuration: 250,
  lockVerticalPanAtMinimum: false,
  edgeResistance: 0.35,
};

export type Point = { x: number; y: number };

type Camera = {
  /** World coordinate at the centre of the viewer. */
  x: number;
  y: number;
  /** CSS pixels per world unit. */
  scale: number;
  /** Degrees, clockwise. */
  rotation: number;
};

type PanSession = {
  kind: 'pan';
  start: Point;
  point: Point;
  /** The world point being held, and where it is relative to the finger. */
  anchor: Point;
  grip: Point;
  camera: Camera;
  lockY: boolean;
  moved: boolean;
  /** The press stopped elastic motion, so the release must finish it. */
  interrupted: boolean;
  samples: Array<Point & { t: number }>;
  rescale?: { from: number; to: number; startedAt: number };
};

type PinchSession = {
  kind: 'pinch';
  camera: Camera;
  anchor: Point;
  mid: Point;
  raw: number;
  ratio: number;
};

/** One finger left after a pinch. It becomes a pan only once it travels. */
type HandoffSession = { kind: 'handoff'; start: Point };

type Session = PanSession | PinchSession | HandoffSession;

const PAN_SLOP_PX = 5;
const HANDOFF_SLOP_PX = 12;
const VELOCITY_WINDOW_MS = 80;
const VELOCITY_REST_MS = 60;
const MIN_FLING_PX_PER_S = 80;
/** How close to the path zooming in would take, in pixels, a view counts as being on it. */
const ON_PATH_PX = 12;

export type ElasticZoomSettings = {
  options: ElasticZoomOptions | (() => ElasticZoomOptions);
  enableMomentum: boolean;
  momentumStrength: number;
  momentumTimeConstant: number;
};

export function createElasticZoom(runtime: Runtime, settings: ElasticZoomSettings) {
  let session: Session | undefined;
  let momentum: { x: number; y: number } | undefined;
  let settling = false;
  let size = viewSize();

  const now = () => performance.now();

  function options() {
    const value = typeof settings.options === 'function' ? settings.options() : settings.options;
    return { ...defaultElasticZoomOptions, ...value };
  }

  function reducesMotion() {
    const override = options().reducedMotion;
    if (override !== undefined) return override;
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  // Camera geometry. These follow Runtime.viewerToWorld, including rotation and flip.

  function viewSize() {
    const bounds = runtime.getRendererScreenPosition();
    if (bounds?.width && bounds.height) return { width: bounds.width, height: bounds.height };
    const scale = runtime.getScaleFactor();
    return { width: runtime.width * scale, height: runtime.height * scale };
  }

  function read(): Camera {
    const target = runtime.target;
    return {
      x: (target[1] + target[3]) / 2,
      y: (target[2] + target[4]) / 2,
      scale: runtime.getScaleFactor(),
      rotation: runtime.viewRotation,
    };
  }

  function strandFor(camera: Camera): Strand {
    const view = viewSize();
    const width = view.width / camera.scale;
    const height = view.height / camera.scale;
    return DnaFactory.singleBox(width, height, camera.x - width / 2, camera.y - height / 2);
  }

  /** An empty world or a hidden viewer has no fit to be elastic around. */
  function hasFit() {
    return runtime.world.width > 0 && runtime.world.height > 0 && fit(runtime.viewRotation).scale > 0;
  }

  function writeStrand(target: Strand, camera: Camera) {
    const next = strandFor(camera);
    target[1] = next[1];
    target[2] = next[2];
    target[3] = next[3];
    target[4] = next[4];
    // Only the angle changes here; the centre is already part of the camera.
    if (camera.rotation !== runtime.viewRotation) runtime.viewRotation = camera.rotation;
  }

  function write(camera: Camera) {
    if (!(camera.scale > 0) || !Number.isFinite(camera.x + camera.y + camera.scale)) return;
    writeStrand(runtime.target, camera);
    runtime.updateControllerPosition();
    runtime.updateNextFrame();
  }

  function toWorld(camera: Camera, point: Point): Point {
    const view = viewSize();
    const x = (runtime.viewFlip ? view.width - point.x : point.x) - view.width / 2;
    const y = point.y - view.height / 2;
    const [dx, dy] = rotatePoint(x / camera.scale, y / camera.scale, 0, 0, -camera.rotation);
    return { x: camera.x + dx, y: camera.y + dy };
  }

  function toViewer(camera: Camera, world: Point): Point {
    const view = viewSize();
    const [dx, dy] = rotatePoint(world.x - camera.x, world.y - camera.y, 0, 0, camera.rotation);
    const x = view.width / 2 + dx * camera.scale;
    return { x: runtime.viewFlip ? view.width - x : x, y: view.height / 2 + dy * camera.scale };
  }

  /** The camera moved so that `world` sits under `point`. */
  function keep(camera: Camera, world: Point, point: Point): Camera {
    const current = toWorld(camera, point);
    return { ...camera, x: camera.x + world.x - current.x, y: camera.y + world.y - current.y };
  }

  const viewCentre = (): Point => {
    const view = viewSize();
    return { x: view.width / 2, y: view.height / 2 };
  };

  // Fit and limits.

  function activeZone() {
    const zone = runtime.world.getActiveZone?.();
    if (!zone) return undefined;
    zone.recalculateBounds();
    return zone.points[0] ? zone : undefined;
  }

  function fit(rotation: number): Camera & { region: Point } {
    const zone = activeZone();
    const { target: home, content } = zone
      ? { target: runtime.getHomeTarget({ rotation, position: zone.points }), content: zone.points }
      : runtime.getMinimumZoomTarget({ rotation });
    const view = viewSize();
    return {
      x: home.x + home.width / 2,
      y: home.y + home.height / 2,
      scale: Math.min(view.width / home.width, view.height / home.height),
      rotation,
      region: { x: (content[1] + content[3]) / 2, y: (content[2] + content[4]) / 2 },
    };
  }

  function limits(camera: Camera) {
    const fitted = fit(camera.rotation).scale;
    const under = Number.isFinite(runtime.options.maxUnderZoom) ? Math.max(0, runtime.options.maxUnderZoom) : 1;
    const min = Math.max(1e-9, fitted * under);
    const { maxScale } = runtime.getScaleLimits(strandFor(camera));
    return { min, max: Math.max(min, fitted, Number.isFinite(maxScale) ? maxScale : fitted) };
  }

  function recenters() {
    return options().recenter && runtime.options.maxUnderZoom === 1;
  }

  /** The camera at this scale which keeps the content where it sits at fit. */
  function centred(camera: Camera): Camera {
    const home = fit(camera.rotation);
    return keep(camera, home.region, toViewer(home, home.region));
  }

  /** Apply pan limits, either hard or as a rubber band, or undo the rubber band. */
  function constrain(camera: Camera, mode: 'hard' | 'band' | 'unband'): Camera {
    const view = viewSize();
    const width = view.width / camera.scale;
    const height = view.height / camera.scale;
    const bounds = runtime.getBounds({ target: strandFor(camera), padding: 0, rotation: camera.rotation });
    // Pan bounds apply in the rotated view axes.
    const [px, py] = rotatePoint(camera.x, camera.y, 0, 0, camera.rotation);
    const reach = options().edgeResistance;
    const axis = (value: number, min: number, max: number, length: number) => {
      if (mode === 'band') return rubberBand(value, min, max, length * reach);
      if (mode === 'unband') return unrubberBand(value, min, max, length * reach);
      return Math.max(min, Math.min(max, value));
    };
    const x = axis(px - width / 2, bounds.minX, bounds.maxX, width) + width / 2;
    const y = axis(py - height / 2, bounds.minY, bounds.maxY, height) + height / 2;
    const [nx, ny] = rotatePoint(x, y, 0, 0, -camera.rotation);
    return { ...camera, x: nx, y: ny };
  }

  /** The visible camera for an unconstrained one. */
  function present(camera: Camera, rubberBands: boolean): Camera {
    const next = constrain(camera, rubberBands ? 'band' : 'hard');
    if (!recenters()) return next;
    const amount = recenterAmount(camera.scale, fit(camera.rotation).scale, options().recenterRange);
    if (!amount) return next;
    const centre = centred(next);
    return { ...next, x: lerp(next.x, centre.x, amount), y: lerp(next.y, centre.y, amount) };
  }

  /** An unconstrained camera which `present` shows as `shown`, so a grab does not jump. */
  function invert(shown: Camera, rubberBands: boolean): Camera {
    let next = shown;
    if (recenters()) {
      const amount = recenterAmount(shown.scale, fit(shown.rotation).scale, options().recenterRange);
      if (amount > 0 && amount < 0.999) {
        const centre = centred(shown);
        next = {
          ...shown,
          x: (shown.x - amount * centre.x) / (1 - amount),
          y: (shown.y - amount * centre.y) / (1 - amount),
        };
        // Unblending amplifies small differences. Below fit anything further out than the
        // band can show is noise from a camera this module did not produce.
        if (!rubberBands) next = constrain(next, 'hard');
      }
    }
    return rubberBands ? constrain(next, 'unband') : next;
  }

  function samePlace(a: Camera, b: Camera) {
    return (
      Math.abs(Math.log(a.scale / b.scale)) < 1e-4 &&
      Math.hypot(a.x - b.x, a.y - b.y) * a.scale < 0.5 &&
      Math.abs(a.rotation - b.rotation) < 1e-3
    );
  }

  function constrained(camera: Camera, pivot: Point): Camera {
    const range = limits(camera);
    const scale = Math.max(range.min, Math.min(range.max, camera.scale));
    const next = scale === camera.scale ? camera : keep({ ...camera, scale }, toWorld(camera, pivot), pivot);
    return constrain(next, 'hard');
  }

  function outsideLimits(camera: Camera) {
    const range = limits(camera);
    return camera.scale < range.min * (1 - 1e-4) || camera.scale > range.max * (1 + 1e-4);
  }

  function belowFit(camera: Camera) {
    return recenters() && camera.scale < fit(camera.rotation).scale * (1 - 1e-4);
  }

  function atMinimum(camera: Camera) {
    return camera.scale <= limits(camera).min * 1.005;
  }

  // Motion.

  /** Interpolate between cameras: log scale, and the anchor travels in a straight line on screen. */
  function between(from: Camera, to: Camera, t: number, anchor?: Point): Camera {
    if (t >= 1) return to;
    const next: Camera = {
      x: lerp(from.x, to.x, t),
      y: lerp(from.y, to.y, t),
      scale: logLerp(from.scale, to.scale, t),
      rotation: lerp(from.rotation, to.rotation, t),
    };
    if (!anchor) return next;
    const start = toViewer(from, anchor);
    const end = toViewer(to, anchor);
    return keep(next, anchor, { x: lerp(start.x, end.x, t), y: lerp(start.y, end.y, t) });
  }

  function animate(
    to: Camera,
    { duration, anchor, easing, settle }: { duration: number; anchor?: Point; easing: (t: number) => number; settle: boolean }
  ) {
    runtime.transitionManager.stopTransition();
    runtime.transitionManager.forgetResumableTransitions();
    const from = read();
    if (duration <= 0 || reducesMotion() || samePlace(from, to)) {
      settling = false;
      write(to);
      return;
    }
    settling = settle;
    runtime.transitionManager.applyPath(strandFor(to), (target, t) => writeStrand(target, between(from, to, t, anchor)), {
      duration,
      easing,
      callback: () => {
        settling = false;
      },
    });
  }

  function settle(to: Camera, anchor?: Point) {
    animate(to, { duration: options().settleDuration, anchor, easing: settleEase, settle: true });
  }

  function stopMomentum() {
    if (!momentum) return;
    momentum = undefined;
    runtime.panMomentumActive = false;
  }

  function cancel() {
    session = undefined;
    settling = false;
    stopMomentum();
  }

  /** Stop everything before direct manipulation. Returns true if elastic motion was interrupted. */
  function grab() {
    const interrupted = settling || !!momentum || session?.kind === 'handoff';
    session = undefined;
    settling = false;
    stopMomentum();
    runtime.transitionManager.stopTransition();
    runtime.transitionManager.forgetResumableTransitions();
    return interrupted;
  }

  /** Where the view should come to rest once input is over. */
  function finish({
    pivot,
    pinch,
    velocity = { x: 0, y: 0 },
    rotation,
    cancelled = false,
  }: {
    pivot: Point;
    /** The scale was being manipulated, so it must be returned to its limits. */
    pinch: boolean;
    velocity?: Point;
    rotation?: number;
    cancelled?: boolean;
  }) {
    const shown = read();
    const returnsHome = pinch && belowFit(shown);
    if (rotation !== undefined) {
      const angle = shown.rotation + ((((rotation - shown.rotation + 180) % 360) + 360) % 360) - 180;
      const home = fit(angle);
      if (pinch && recenters() && (returnsHome || shown.scale < home.scale)) {
        settle(home);
        return;
      }
      const anchor = toWorld(shown, pivot);
      const turned = keep({ ...shown, rotation: angle }, anchor, pivot);
      settle(pinch ? constrained(turned, pivot) : constrain(turned, 'hard'), anchor);
      return;
    }
    if (returnsHome) {
      settle(fit(shown.rotation));
      return;
    }
    const target = pinch ? constrained(shown, pivot) : constrain(shown, 'hard');
    const speed = Math.hypot(velocity.x, velocity.y);
    const canFling = !pinch && settings.enableMomentum && speed >= MIN_FLING_PX_PER_S;
    const sameScale = target.scale === shown.scale;
    if (sameScale && !cancelled && !reducesMotion() && (canFling || !samePlace(target, shown))) {
      runtime.transitionManager.stopTransition();
      const stretch = overscroll(shown);
      const view = viewSize();
      const reach = options().edgeResistance;
      momentum = canFling
        ? {
            x: resistedReleaseSpeed(velocity.x, stretch.x, view.width * reach),
            y: resistedReleaseSpeed(velocity.y, stretch.y, view.height * reach),
          }
        : { x: 0, y: 0 };
      runtime.panMomentumActive = true;
      runtime.updateNextFrame();
    } else if (!samePlace(target, shown)) {
      settle(target, toWorld(shown, pivot));
    }
  }

  /** Screen offset from the view centre to where it would sit against the hard pan limits. */
  function overscroll(shown: Camera): Point {
    const edge = toViewer(shown, constrain(shown, 'hard'));
    const centre = viewCentre();
    return { x: edge.x - centre.x, y: edge.y - centre.y };
  }

  function stepMomentum(delta: number) {
    if (!momentum) return;
    // Something else has taken the camera.
    if (runtime.transitionManager.hasPending()) {
      stopMomentum();
      return;
    }
    const interval = Math.max(0, Math.min(delta, 50)) / 1000;
    const shown = read();
    const stretch = overscroll(shown);
    const decay = Math.max(0.001, settings.momentumTimeConstant / 1000);
    const x = stepMomentumAxis(momentum.x, stretch.x, interval, decay);
    const y = stepMomentumAxis(momentum.y, stretch.y, interval, decay);
    const centre = viewCentre();
    const next = keep(shown, shown, { x: centre.x + x.travel, y: centre.y + y.travel });
    if (Math.hypot(x.speed, y.speed) < 14 && Math.hypot(stretch.x, stretch.y) < 0.75) {
      stopMomentum();
      write(constrain(next, 'hard'));
      return;
    }
    momentum = { x: x.speed, y: y.speed };
    write(next);
  }

  // One finger or mouse drag.

  function beginPan(point: Point, interrupted: boolean) {
    const shown = read();
    const camera = invert(shown, true);
    // Coming back from below fit the zoom centres on the view, not on the finger, so a drag
    // which carries on from a pinch still arrives where the content sits at fit.
    const held = interrupted && belowFit(shown) ? viewCentre() : point;
    const pan: PanSession = {
      kind: 'pan',
      start: point,
      point,
      anchor: toWorld(camera, held),
      grip: { x: held.x - point.x, y: held.y - point.y },
      camera,
      lockY: options().lockVerticalPanAtMinimum && atMinimum(shown),
      moved: false,
      interrupted,
      samples: [{ ...point, t: now() }],
    };
    if (interrupted && (outsideLimits(shown) || belowFit(shown))) {
      pan.rescale = { from: shown.scale, to: constrained(shown, point).scale, startedAt: now() };
      if (reducesMotion()) pan.rescale.startedAt = -Infinity;
    }
    session = pan;
  }

  function updatePan(pan: PanSession) {
    const point = pan.lockY ? { x: pan.point.x, y: pan.start.y } : pan.point;
    if (pan.rescale) {
      const duration = options().settleDuration;
      const progress = duration > 0 ? (now() - pan.rescale.startedAt) / duration : 1;
      pan.camera = { ...pan.camera, scale: logLerp(pan.rescale.from, pan.rescale.to, settleEase(progress)) };
      if (progress >= 1) pan.rescale = undefined;
    }
    pan.camera = keep(pan.camera, pan.anchor, { x: point.x + pan.grip.x, y: point.y + pan.grip.y });
    write(present(pan.camera, true));
  }

  function panStart(point: Point) {
    const interrupted = grab();
    if (hasFit()) beginPan(point, interrupted);
  }

  /** Returns true once the drag has visibly started. */
  function panMove(point: Point) {
    if (session?.kind === 'handoff') {
      if (Math.hypot(point.x - session.start.x, point.y - session.start.y) < HANDOFF_SLOP_PX) return false;
      // Take over from wherever the settle has reached, without jumping to the finger.
      grab();
      beginPan(point, true);
      (session as unknown as PanSession).moved = true;
    }
    if (session?.kind !== 'pan') return false;
    const pan = session;
    if (!pan.moved && Math.hypot(point.x - pan.start.x, point.y - pan.start.y) === 0) return false;
    pan.moved = true;
    pan.point = point;
    const t = now();
    pan.samples.push({ ...point, t });
    while (pan.samples.length > 2 && t - pan.samples[0].t > 140) pan.samples.shift();
    updatePan(pan);
    return true;
  }

  function releaseVelocity(pan: PanSession): Point {
    const still = { x: 0, y: 0 };
    const last = pan.samples[pan.samples.length - 1];
    if (!last || now() - last.t > VELOCITY_REST_MS) return still;
    let first = pan.samples[0];
    for (let i = pan.samples.length - 2; i >= 0; i--) {
      first = pan.samples[i];
      if (last.t - first.t >= VELOCITY_WINDOW_MS) break;
    }
    const span = (last.t - first.t) / 1000;
    if (span <= 0.008 || Math.hypot(last.x - first.x, last.y - first.y) < PAN_SLOP_PX) return still;
    const strength = Math.max(0, settings.momentumStrength);
    return {
      x: ((last.x - first.x) / span) * strength,
      y: pan.lockY ? 0 : ((last.y - first.y) / span) * strength,
    };
  }

  function panEnd(cancelled = false) {
    if (session?.kind === 'handoff') {
      // The settle started when the first finger lifted.
      session = undefined;
      return;
    }
    if (session?.kind !== 'pan') return;
    const pan = session;
    session = undefined;
    const travelled = Math.hypot(pan.point.x - pan.start.x, pan.point.y - pan.start.y) >= PAN_SLOP_PX;
    // A click must not move a view it did not drag, unless it stopped our own motion.
    if (!travelled && !pan.interrupted) return;
    finish({
      pivot: pan.point,
      pinch: pan.interrupted && (!!pan.rescale || outsideLimits(read())),
      velocity: cancelled ? undefined : releaseVelocity(pan),
      cancelled,
    });
  }

  // Two fingers.

  function pinchStart(mid: Point) {
    grab();
    if (!hasFit()) return;
    const shown = read();
    const camera = invert(shown, true);
    const range = limits(shown);
    session = {
      kind: 'pinch',
      camera,
      anchor: toWorld(camera, mid),
      mid,
      raw: unresistScale(shown.scale, range.min, range.max, options().resistance),
      ratio: 1,
    };
  }

  function updatePinch(pinch: PinchSession) {
    const rotation = runtime.viewRotation;
    const range = limits({ ...pinch.camera, rotation });
    const scale = resistScale(pinch.raw * pinch.ratio, range.min, range.max, options().resistance);
    pinch.camera = keep({ ...pinch.camera, scale, rotation }, pinch.anchor, pinch.mid);
    write(present(pinch.camera, true));
  }

  /** `ratio` is the finger separation now divided by the separation at the start. */
  function pinchMove(mid: Point, ratio: number) {
    if (session?.kind !== 'pinch' || !(ratio > 0) || !Number.isFinite(ratio)) return;
    session.mid = mid;
    session.ratio = ratio;
    updatePinch(session);
  }

  /** Re-apply the pinch after something else changed the rotation. */
  function pinchRefresh() {
    if (session?.kind === 'pinch') updatePinch(session);
  }

  function pinchEnd({
    cancelled = false,
    rotation,
    remaining,
  }: { cancelled?: boolean; rotation?: number; remaining?: Point } = {}) {
    if (session?.kind !== 'pinch') return;
    const pinch = session;
    session = undefined;
    finish({ pivot: pinch.mid, pinch: true, rotation, cancelled });
    if (remaining) session = { kind: 'handoff', start: remaining };
  }

  // Wheel, trackpad and mouse. The controller moves these as usual; only the end of a
  // zoom out changes, so that it arrives at fit already centred.

  /**
   * Where zooming in from fit, with the cursor held at `point`, would be at this scale:
   * anchored there and kept inside the pan limits all the way in.
   */
  function pathFromFit(point: Point, scale: number, rotation: number): Camera {
    const home = fit(rotation);
    let camera: Camera = { x: home.x, y: home.y, scale: home.scale, rotation };
    const distance = Math.log(scale / home.scale);
    if (!(distance > 0)) return camera;
    // Limits are applied as the view grows, so walk the path. Steps are finer than a wheel notch.
    const steps = Math.min(400, Math.ceil(distance / 0.02));
    const ratio = Math.exp(distance / steps);
    for (let i = 0; i < steps; i++) {
      const anchor = toWorld(camera, point);
      camera = constrain(keep({ ...camera, scale: camera.scale * ratio }, anchor, point), 'hard');
    }
    return camera;
  }

  /** The size of what the pan limits apply to, along the view's axes, in world units. */
  function boundedSize(rotation: number): Point {
    const zone = activeZone();
    const width = zone ? zone.points[3] - zone.points[1] : runtime.world.width;
    const height = zone ? zone.points[4] - zone.points[2] : runtime.world.height;
    const angle = (rotation * Math.PI) / 180;
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    return { x: width * cos + height * sin, y: width * sin + height * cos };
  }

  /**
   * Adjust where a zoom out under the cursor is heading. Each of the view's axes is decided on
   * its own. While the content still fills the view along an axis, the zoom is left alone, so
   * the point under the cursor stays there until an edge arrives. Once it no longer fills the
   * view, that axis joins the path zooming in from fit with the cursor here would have taken,
   * so in and out retrace each other and end centred. Any distance still off that path shrinks
   * evenly with the scale and is gone at fit. A low visibility ratio lets content sit further
   * off, so joining starts that much sooner. `shift` is how much of that distance this step
   * removed, in screen pixels.
   */
  function retraced(from: Strand, to: Strand, point: Point): { target: Strand; shift: number } {
    const unchanged = { target: to, shift: 0 };
    if (!recenters() || !hasFit()) return unchanged;
    const rotation = runtime.viewRotation;
    const cameraOf = (target: Strand): Camera => ({
      x: (target[1] + target[3]) / 2,
      y: (target[2] + target[4]) / 2,
      scale: runtime.renderer.getScale(target[3] - target[1], target[4] - target[2]),
      rotation,
    });
    const now = cameraOf(from);
    const next = cameraOf(to);
    const fitted = fit(rotation).scale;
    const atFit = next.scale <= fitted * (1 + 1e-3);
    if (!atFit && next.scale >= now.scale * (1 - 1e-6)) return unchanged;

    const view = viewSize();
    const content = boundedSize(rotation);
    const ratio = runtime.options.visibilityRatio;
    const hidden = Number.isFinite(ratio) ? Math.min(1, Math.abs(1 - ratio)) : 0;
    const joins = (axis: 'x' | 'y') => {
      const length = axis === 'x' ? view.width : view.height;
      return atFit || content[axis] * next.scale <= length * (1 + hidden) * (1 + 1e-6);
    };
    const turned = (camera: Camera) => {
      const [x, y] = rotatePoint(camera.x, camera.y, 0, 0, rotation);
      return { x, y };
    };
    const current = turned(now);
    const here = turned(pathFromFit(point, Math.max(fitted, now.scale), rotation));
    const there = turned(pathFromFit(point, atFit ? fitted : next.scale, rotation));
    const result = turned(next);
    const removed = { x: 0, y: 0 };
    let changed = false;
    for (const axis of ['x', 'y'] as const) {
      const off = current[axis] - here[axis];
      if (!joins(axis)) {
        // Still filling the view: leave the zoom alone, unless the view is on the path it came in
        // by, which can slide along an edge where the point under the cursor cannot stay put.
        if (Math.abs(off) * now.scale <= ON_PATH_PX) {
          changed ||= Math.abs(there[axis] + off - result[axis]) * next.scale > 0.01;
          result[axis] = there[axis] + off;
        }
        continue;
      }
      changed = true;
      const length = axis === 'x' ? view.width : view.height;
      // Measure from where this axis joined, or from here if it already had.
      const start = Math.min(now.scale, (length * (1 + hidden)) / content[axis]);
      const remaining = 1 - fitted / start;
      const share = atFit || !(remaining > 1e-3) ? 0 : Math.max(0, Math.min(1, (1 - fitted / next.scale) / remaining));
      result[axis] = there[axis] + off * share;
      removed[axis] = off * (1 - share);
    }
    if (!changed) return unchanged;

    const [x, y] = rotatePoint(result.x, result.y, 0, 0, -rotation);
    const goal = atFit ? { ...next, x, y } : constrain({ ...next, x, y }, 'hard');

    // Move the target rather than rebuild it, so the zoom curve is left exactly as it was.
    const moved = dna(to);
    moved[1] += goal.x - next.x;
    moved[2] += goal.y - next.y;
    moved[3] += goal.x - next.x;
    moved[4] += goal.y - next.y;
    return { target: moved, shift: Math.hypot(removed.x, removed.y) * next.scale };
  }

  /** Come back inside the limits, if a touch left the view outside them. */
  function rest() {
    cancel();
    if (!hasFit()) return;
    const shown = read();
    if (belowFit(shown)) settle(fit(shown.rotation));
    else if (outsideLimits(shown)) settle(constrained(shown, viewCentre()));
  }

  function frame(delta: number) {
    const next = viewSize();
    const resized = Math.abs(next.width - size.width) > 0.5 || Math.abs(next.height - size.height) > 0.5;
    size = next;
    // Fingers or a mouse button still in control carry on; anything running by itself starts over.
    const handled = session?.kind === 'pan' || session?.kind === 'pinch';
    if (resized && !handled && (session || momentum || settling)) {
      cancel();
      runtime.transitionManager.stopTransition();
      const shown = read();
      write(belowFit(shown) ? fit(shown.rotation) : constrained(shown, viewCentre()));
      return;
    }
    if (settling && !runtime.transitionManager.hasPending()) settling = false;
    if (session?.kind === 'pan' && session.rescale) {
      updatePan(session);
    }
    stepMomentum(delta);
  }

  return {
    retraced,
    rest,
    reducesMotion,
    panStart,
    panMove,
    panEnd,
    pinchStart,
    pinchMove,
    pinchRefresh,
    pinchEnd,
    frame,
    cancel,
    /** Keep a programmatic zoom (buttons, double click) within the limits. */
    limitZoom(target: Strand, origin?: Point) {
      const scale = runtime.renderer.getScale(target[3] - target[1], target[4] - target[2]);
      const { minScale, maxScale } = runtime.getScaleLimits(target);
      if (scale >= minScale * (1 - 1e-4) && scale <= maxScale * (1 + 1e-4)) return undefined;
      return runtime.constrainTarget(target, { origin })[1];
    },
    get phase(): 'idle' | 'settle' | 'momentum' | Session['kind'] {
      if (session) return session.kind;
      if (momentum) return 'momentum';
      return settling ? 'settle' : 'idle';
    },
  };
}

export type ElasticZoom = ReturnType<typeof createElasticZoom>;
