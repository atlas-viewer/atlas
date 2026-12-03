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
  /** Replaces linear interpolation between from and to. Receives the eased progress. */
  path?: (target: Strand, step: number) => void;
};

export class TransitionManager {
  runtime: Runtime;
  readonly pendingTransition: PendingTransition;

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
    this.pendingTransition.path = undefined;
    func(this.pendingTransition);
  }

  stopTransition() {
    this.pendingTransition.rotation = undefined;
    this.pendingTransition.path = undefined;
    this.pendingTransition.from = dna(this.runtime.target);
    this.pendingTransition.to = dna(this.runtime.target);
    this.pendingTransition.done = true;
    this.pendingTransition.elapsed_time = 0;
    this.pendingTransition.total_time = 0;
  }

  runTransition(target: Strand, delta: number) {
    if (!this.pendingTransition.done) {
      const transition = this.pendingTransition;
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
      const step = transition.total_time === 0 ? 1 : td === 0 ? 0 : transition.timingFunction(td);

      // Update our target.
      if (transition.path) {
        transition.path(target, step);
      } else {
        target[1] = transition.from[1] + (transition.to[1] - transition.from[1]) * step;
        target[2] = transition.from[2] + (transition.to[2] - transition.from[2]) * step;
        target[3] = transition.from[3] + (transition.to[3] - transition.from[3]) * step;
        target[4] = transition.from[4] + (transition.to[4] - transition.from[4]) * step;
      }

      if (transition.rotation) {
        const { from, to, origin } = transition.rotation;
        const angle = (to - from) * step;
        const [x, y] = rotatePoint(
          (transition.from[1] + transition.from[3]) / 2,
          (transition.from[2] + transition.from[4]) / 2,
          origin.x, origin.y, -angle
        );
        const width = transition.from[3] - transition.from[1];
        const height = transition.from[4] - transition.from[2];
        target[1] = x - width / 2; target[2] = y - height / 2;
        target[3] = x + width / 2; target[4] = y + height / 2;
        this.runtime.viewRotation = from + angle;
      }

      // Update our transition.
      this.pendingTransition.elapsed_time += delta;
      if (this.pendingTransition.elapsed_time >= this.pendingTransition.total_time) {
        this.pendingTransition.done = true;
        this.pendingTransition.callback?.();

        if (this.pendingTransition.constrain) {
          // @todo make this configurable per transition?
          this.constrainBounds({
            transition: {
              duration: this.pendingTransition.total_time === 0 ? 0 : 500,
              easing: easingFunctions.easeOutExpo,
            },
          });
        }
      }
    }
  }

  /** Animate camera rotation along the shortest arc, then settle zoom/pan constraints. */
  rotateTo(degrees: number, {
    origin = { x: (this.runtime.target[1] + this.runtime.target[3]) / 2, y: (this.runtime.target[2] + this.runtime.target[4]) / 2 },
    panPadding = 0,
    transition,
  }: { origin?: Position; panPadding?: number; transition?: { duration?: number; easing?: EasingFunction } } = {}) {
    if (!Number.isFinite(degrees) || !Number.isFinite(origin.x) || !Number.isFinite(origin.y)) {
      throw new RangeError('Rotation and pivot coordinates must be finite');
    }
    const from = this.runtime.viewRotation;
    const delta = ((degrees - from + 180) % 360 + 360) % 360 - 180;
    if (Math.abs(delta) < 1e-6) {
      this.constrainTarget(this.runtime.target, { origin, panPadding });
      return;
    }
    const target = this.runtime.target;
    const width = target[3] - target[1], height = target[4] - target[2];
    const [x, y] = rotatePoint((target[1] + target[3]) / 2, (target[2] + target[4]) / 2, origin.x, origin.y, -delta);
    this.applyTransition(DnaFactory.singleBox(width, height, x - width / 2, y - height / 2), transition, {
      duration: 250,
      easing: easingFunctions.easeOutQuart,
      constrain: false,
      callback: () => this.constrainTarget(this.runtime.target, { origin, panPadding }),
    });
    this.pendingTransition.rotation = { from, to: from + delta, origin: { ...origin } };
    this.runtime.updateNextFrame();
  }

  lastZoomTo: {
    factor: number;
    options: any;
  } | null = null;

  resumeTransition() {
    if (this.lastZoomTo) {
      this.zoomTo(this.lastZoomTo.factor, this.lastZoomTo.options);
    }
    if (this.isConstraining) {
      this.constrainBounds();
    }
    if (this.lastGoToRegion) {
      this.goToRegion(this.lastGoToRegion.target, this.lastGoToRegion.options);
    }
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
    const {
      origin,
      stream = false,
      transition,
    } = options;

    this.lastZoomTo = { factor, options };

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
        }
      },
      { stream: false }
    );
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
    this.isConstraining = true;
    const [isConstrained, constrained] = this.runtime.constrainBounds(this.runtime.target, { panPadding });
    if (isConstrained) {
      this.applyTransition(constrained, transition, {
        duration: 500,
        easing: easingFunctions.easeOutQuart,
        constrain: false,
        callback: () => {
          this.isConstraining = false;
        }
      });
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
    this.isConstraining = true;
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
    this.pendingTransition.rotation = undefined;
    this.pendingTransition.path = undefined;
    this.pendingTransition.from = dna(this.runtime.target);
    this.pendingTransition.to = target;
    if (!stream) {
      this.pendingTransition.elapsed_time = 0;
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
  }

  /** Animate to a target along a custom path, such as a log-space anchored zoom. */
  applyPath(
    to: Strand,
    path: (target: Strand, step: number) => void,
    { duration, easing, callback }: { duration: number; easing: EasingFunction; callback?: () => void }
  ) {
    this.applyTransition(to, undefined, { duration, easing, constrain: false, callback });
    this.pendingTransition.path = path;
    this.runtime.updateNextFrame();
  }

  /** Drop interrupted animations which a resize would otherwise replay. */
  forgetResumableTransitions() {
    this.lastZoomTo = null;
    this.lastGoToRegion = null;
    this.isConstraining = false;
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
    }: {
      transition?: {
        duration?: number;
        easing?: EasingFunction;
      };
    } = {}
  ) {
    this.lastGoToRegion = { target, options: { transition } };
    const clampedRegion = this.runtime.clampRegion(target);
    this.applyTransition(
      DnaFactory.singleBox(clampedRegion.width, clampedRegion.height, clampedRegion.x, clampedRegion.y),
      transition,
      {
        duration: 1000,
        easing: easingFunctions.easeOutExpo,
        constrain: true,
        callback: () => {
          this.lastGoToRegion = null;
        }
      }
    );
    this.runtime.updateNextFrame();
  }
}
