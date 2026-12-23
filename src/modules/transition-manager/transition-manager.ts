import { rotatePoint } from '../../world-objects/world-object';
import { Runtime } from '../../renderer/runtime';
import { Position } from '../../types';
import { dna, DnaFactory, Strand } from '../../utility/precise-dna';
import { easingFunctions, EasingFunction } from '../../utility/easing-functions';

export type PendingTransition = {
  from: Strand;
  to: Strand;
  elapsed_time: number;
  total_time: number;
  timingFunction: EasingFunction;
  done: boolean;
  constrain: boolean;
  callback?: () => void;
  rotation?: { from: number; to: number; origin: Position };
};

export class TransitionManager {
  runtime: Runtime;
  readonly pendingTransition: PendingTransition;
  private timeline?: { draw: (target: Strand, fraction: number) => void; finish: (completed: boolean) => void };
  private completion?: { promise: Promise<boolean>; resolve: (completed: boolean) => void };
  private transitionStartedAt = -Infinity;

  constructor(runtime: Runtime) {
    this.runtime = runtime;
    this.pendingTransition = {
      from: dna(5),
      to: dna(5),
      elapsed_time: 0,
      done: true,
      total_time: 0,
      timingFunction: easingFunctions.easeInOutQuad,
      constrain: false,
    };
  }

  hasPending() {
    return !this.pendingTransition.done;
  }

  getPendingTransition() {
    return this.pendingTransition;
  }

  getPendingFrom() {
    return this.pendingTransition.from;
  }

  customTransition(func: (transition: PendingTransition) => void) {
    this.pendingTransition.rotation = undefined;
    this.pendingTransition.callback = undefined;
    this.clearResumeState();
    func(this.pendingTransition);
    if (this.hasPending()) {
      this.transitionStartedAt = performance.now();
      this.runtime.invalidate();
    }
  }

  /** Drive a seekable camera track on the same clock as pan and zoom. */
  playTimeline(
    draw: (target: Strand, fraction: number) => void,
    duration: number,
    end: Strand,
    finish: (completed: boolean) => void
  ) {
    this.applyTransition(end, { duration });
    const timeline = { draw, finish };
    this.timeline = timeline;
    return () => {
      if (this.timeline === timeline) this.stopTransition({ preserveResume: false });
    };
  }

  /** Observe the current move, including interruptions from gestures, replacement or disposal. */
  whenFinished(): Promise<boolean> {
    if (!this.hasPending()) return Promise.resolve(true);
    if (!this.completion) {
      let resolve!: (completed: boolean) => void;
      const promise = new Promise<boolean>((done) => {
        resolve = done;
      });
      this.completion = { promise, resolve };
    }
    return this.completion.promise;
  }

  private finishMove(completed: boolean) {
    this.completion?.resolve(completed);
    this.completion = undefined;
    const timeline = this.timeline;
    this.timeline = undefined;
    timeline?.finish(completed);
  }

  private clearResumeState() {
    this.finishMove(false);
    this.lastZoomTo = null;
    this.lastGoToRegion = null;
    this.lastHome = null;
    this.isConstraining = false;
  }

  /** A bare stop keeps the v3 resume target but settles observers as interrupted.
   * Resize explicitly preserves observers, while user gestures discard both. */
  stopTransition(options?: { preserveResume?: boolean }) {
    const preserveResume = options?.preserveResume ?? true;
    if (preserveResume && this.lastHome && this.hasPending()) {
      this.lastHome.transition = {
        duration: Math.max(0, this.pendingTransition.total_time - this.pendingTransition.elapsed_time),
        easing: this.pendingTransition.timingFunction,
      };
    }
    if (!preserveResume) this.clearResumeState();
    else if (!options?.preserveResume || (!this.lastHome && !this.lastGoToRegion)) this.finishMove(false);
    this.pendingTransition.callback = undefined;
    this.pendingTransition.rotation = undefined;
    this.pendingTransition.from = dna(this.runtime.target);
    this.pendingTransition.to = dna(this.runtime.target);
    this.pendingTransition.done = true;
    this.pendingTransition.elapsed_time = 0;
    this.pendingTransition.total_time = 0;
  }

  runTransition(target: Strand, delta: number, frameTime?: number) {
    if (!this.pendingTransition.done) {
      const transition = this.pendingTransition;
      if (frameTime !== undefined) {
        delta = Math.max(0, Math.min(delta, frameTime - this.transitionStartedAt));
      }
      // Clamped to 1: an unusually large single-frame delta (a backgrounded
      // tab resuming, a dropped frame, a GC pause) can otherwise push td
      // past 1, and easing functions like easeOutQuart (1 - (1-x)^4) are
      // only monotonic on [0, 1] -- past that they curve back down instead
      // of staying at the endpoint, so `step` collapses toward 0 right when
      // elapsed_time >= total_time marks the transition done. That leaves
      // `target` stuck wherever that bad step landed it, permanently (since
      // nothing else re-triggers a correction), for example a
      // constrain-bounds snap-back that reports done but never actually
      // arrives back in bounds.
      const rawTd = transition.total_time === 0 ? 0 : (transition.elapsed_time + delta) / transition.total_time;
      const td = rawTd > 1 ? 1 : rawTd;
      const step = transition.total_time === 0 || td === 1 ? 1 : td === 0 ? 0 : transition.timingFunction(td);
      if (this.timeline) {
        this.timeline.draw(target, td);
      } else if (step === 1) {
        for (let i = 1; i <= 4; i++) target[i] = transition.to[i];
      } else {
        for (let i = 1; i <= 4; i++) {
          target[i] = transition.from[i] + (transition.to[i] - transition.from[i]) * step;
        }
      }

      if (transition.rotation) {
        const { from, to, origin } = transition.rotation;
        const angle = (to - from) * step;
        const [x, y] = rotatePoint(
          (transition.from[1] + transition.from[3]) / 2,
          (transition.from[2] + transition.from[4]) / 2,
          origin.x,
          origin.y,
          -angle
        );
        const width = transition.from[3] - transition.from[1];
        const height = transition.from[4] - transition.from[2];
        target[1] = x - width / 2;
        target[2] = y - height / 2;
        target[3] = x + width / 2;
        target[4] = y + height / 2;
        this.runtime.viewRotation = from + angle;
      }

      // Update our transition.
      this.pendingTransition.elapsed_time += delta;
      if (this.pendingTransition.elapsed_time >= this.pendingTransition.total_time) {
        const { callback, constrain, total_time } = transition;
        transition.done = true;
        this.finishMove(true);
        transition.callback = undefined;
        callback?.();

        if (constrain && transition.done) {
          // @todo make this configurable per transition?
          this.constrainBounds({
            transition: {
              duration: total_time === 0 ? 0 : 500,
              easing: easingFunctions.easeOutExpo,
            },
          });
        }
      }
    }
  }

  /** Animate camera rotation along the shortest arc, then settle zoom/pan constraints. */
  rotateTo(
    degrees: number,
    {
      origin = {
        x: (this.runtime.target[1] + this.runtime.target[3]) / 2,
        y: (this.runtime.target[2] + this.runtime.target[4]) / 2,
      },
      panPadding = 0,
      transition,
    }: { origin?: Position; panPadding?: number; transition?: { duration?: number; easing?: EasingFunction } } = {}
  ) {
    if (!Number.isFinite(degrees) || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
      throw new RangeError('Rotation and pivot coordinates must be finite');
    }
    const from = this.runtime.viewRotation;
    const delta = ((((degrees - from + 180) % 360) + 360) % 360) - 180;
    if (Math.abs(delta) < 1e-6) {
      this.constrainTarget(this.runtime.target, { origin, panPadding });
      return;
    }
    this.rotateBy(delta, origin, transition, () => this.constrainTarget(this.runtime.target, { origin, panPadding }));
  }

  rotateBy(
    delta: number,
    origin: Position,
    transition?: { duration?: number; easing?: EasingFunction },
    callback?: () => void
  ) {
    const from = this.runtime.viewRotation;
    const target = this.runtime.target;
    const width = target[3] - target[1],
      height = target[4] - target[2];
    const [x, y] = rotatePoint((target[1] + target[3]) / 2, (target[2] + target[4]) / 2, origin.x, origin.y, -delta);
    this.applyTransition(DnaFactory.singleBox(width, height, x - width / 2, y - height / 2), transition, {
      duration: 250,
      easing: easingFunctions.easeOutQuart,
      constrain: false,
      callback,
    });
    this.pendingTransition.rotation = { from, to: from + delta, origin: { ...origin } };
    this.runtime.updateNextFrame();
  }

  lastZoomTo: {
    factor: number;
    options: any;
  } | null = null;

  // A layout change can replace the target while the original command remains active.
  private retarget(restart: () => void) {
    const completion = this.completion;
    this.completion = undefined;
    restart();
    this.completion = completion;
  }

  resumeTransition() {
    if (this.lastHome) {
      const { transition } = this.lastHome;
      this.retarget(() => this.home(transition));
      return;
    }
    if (this.lastZoomTo) {
      this.zoomTo(this.lastZoomTo.factor, this.lastZoomTo.options);
    }
    if (this.isConstraining) {
      this.constrainBounds();
    }
    if (this.lastGoToRegion) {
      const { target, options } = this.lastGoToRegion;
      this.retarget(() => this.goToRegion(target, options));
    }
  }

  private lastHome: null | { transition?: { duration?: number; easing?: EasingFunction } } = null;

  isGoingHome() {
    return this.lastHome !== null && this.hasPending();
  }

  home(transition?: { duration?: number; easing?: EasingFunction }) {
    this.applyTransition(DnaFactory.projection(this.runtime.getHomeTarget()), transition, {
      duration: 1000,
      easing: easingFunctions.easeInOutSine,
      constrain: false,
      callback: () => {
        this.lastHome = null;
      },
    });
    this.lastHome = { transition };
    this.runtime.updateNextFrame();
  }

  /** Keep an in-flight Home operation aimed at layout-dependent padding. */
  retargetHome() {
    if (!this.isGoingHome()) return;
    const pending = this.pendingTransition;
    this.retarget(() =>
      this.home({
        duration: Math.max(0, pending.total_time - pending.elapsed_time),
        easing: pending.timingFunction,
      })
    );
  }

  zoomTo(
    factor: number,
    options: {
      origin?: Position;
      stream?: boolean;
      minZoomFactor?: number;
      transition?: {
        duration?: number;
        easing?: EasingFunction;
      };
    } = {}
  ) {
    const { origin, stream = false, transition } = options;

    const newPoints = this.runtime.getZoomedPosition(factor, { origin });

    const dist = Math.abs(1 - factor);

    this.applyTransition(
      newPoints,
      transition,
      {
        duration: 2000 * dist,
        easing: easingFunctions.easeOutExpo,
        constrain: true,
        callback: () => {
          this.lastZoomTo = null;
        },
      },
      { stream: false }
    );
    this.lastZoomTo = { factor, options };
  }

  isConstraining = false;

  constrainBounds({
    transition,
    panPadding = 0,
  }: {
    panPadding?: number;
    transition?: {
      duration?: number;
      easing?: EasingFunction;
    };
  } = {}) {
    const [isConstrained, constrained] = this.runtime.constrainBounds(this.runtime.target, { panPadding });
    if (isConstrained) {
      this.applyTransition(constrained, transition, {
        duration: 500,
        easing: easingFunctions.easeOutQuart,
        constrain: false,
        callback: () => {
          this.isConstraining = false;
        },
      });
      this.isConstraining = true;
      this.runtime.updateNextFrame();
      // Main independently fixed the same "isConstraining stuck true
      // forever" bug touch-old fixed (nothing else clears it when there
      // was no correction to make, since the trailing reset below used to
      // run unconditionally even after this branch already started a
      // correction) -- this early return already covers it, so touch-old's
      // more verbose explicit else-branch version isn't needed on top.
      return;
    }

    this.isConstraining = false;
  }

  constrainTarget(
    target: Strand,
    {
      origin,
      transition,
      panPadding = 0,
    }: {
      origin?: Position;
      panPadding?: number;
      transition?: {
        duration?: number;
        easing?: EasingFunction;
      };
    } = {}
  ) {
    const [isConstrained, constrained] = this.runtime.constrainTarget(target, { origin, panPadding });

    if (isConstrained) {
      this.applyTransition(constrained, transition, {
        duration: 500,
        easing: easingFunctions.easeOutQuart,
        constrain: false,
        callback: () => {
          this.isConstraining = false;
        },
      });
      this.isConstraining = true;
      this.runtime.updateNextFrame();
      return;
    }

    this.isConstraining = false;
  }

  applyTransition(
    target: Strand,
    transition?: { duration?: number; easing?: EasingFunction; constrain?: boolean },
    defaults?: {
      duration: number;
      easing: EasingFunction;
      constrain?: boolean;
      callback?: () => void;
    },
    {
      stream,
    }: {
      stream?: boolean;
    } = {}
  ) {
    this.clearResumeState();
    this.pendingTransition.rotation = undefined;
    this.pendingTransition.from = dna(this.runtime.target);
    this.pendingTransition.to = target;
    if (!stream) {
      this.pendingTransition.elapsed_time = 0;
      this.transitionStartedAt = performance.now();
    }
    this.pendingTransition.done = false;
    this.pendingTransition.callback = defaults?.callback;
    this.pendingTransition.total_time =
      typeof transition?.duration !== 'undefined'
        ? transition.duration
        : typeof defaults?.duration !== 'undefined'
        ? defaults.duration
        : 1000;
    this.pendingTransition.constrain =
      typeof transition?.constrain !== 'undefined'
        ? transition.constrain
        : typeof defaults?.constrain !== 'undefined'
        ? defaults.constrain
        : false;
    this.pendingTransition.timingFunction = transition?.easing || defaults?.easing || easingFunctions.easeInOutSine;
    this.runtime.invalidate();
  }

  lastGoToRegion: null | { target: any; options: any } = null;

  goToRegion(
    target: {
      x: number;
      y: number;
      width: number;
      height: number;
      padding?: number;
    },
    {
      transition,
      constrain = true,
    }: {
      transition?: {
        duration?: number;
        easing?: EasingFunction;
      };
      constrain?: boolean;
    } = {}
  ) {
    const clampedRegion = this.runtime.clampRegion(target);
    this.applyTransition(
      DnaFactory.singleBox(clampedRegion.width, clampedRegion.height, clampedRegion.x, clampedRegion.y),
      transition,
      {
        duration: 1000,
        easing: easingFunctions.easeOutExpo,
        constrain,
        callback: () => {
          this.lastGoToRegion = null;
        },
      }
    );
    this.lastGoToRegion = { target, options: { transition, constrain } };
    this.runtime.updateNextFrame();
  }
}
