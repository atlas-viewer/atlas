import { easingFunctions, type EasingFunction, type EasingFunctionNames } from './utility/easing-functions';

const defaults = { zoom: 320, home: 600, fit: 1000, pan: 250, rotate: 250 };
type Action = keyof typeof defaults;
type Easing = EasingFunction | EasingFunctionNames;

/** Default camera durations in milliseconds. Set false to skip camera animations. */
export type CameraMotion =
  | false
  | (Partial<Record<Action, number>> & {
      easing?: Easing;
      reducedMotion?: 'system' | 'never';
    });

export type CameraMoveOptions = {
  /** World-space pivot for zoom and rotation. */
  origin?: { x: number; y: number };
  duration?: number;
  easing?: Easing;
};

export function prefersReducedMotion(motion?: CameraMotion) {
  return (
    motion === false ||
    (motion?.reducedMotion !== 'never' && !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

export function resolveMotion(motion: CameraMotion | undefined, action: Action, options: CameraMoveOptions = {}) {
  const settings = motion || undefined;
  // Historically only region fits animated by default.
  const duration = options.duration ?? settings?.[action] ?? (settings || action === 'fit' ? defaults[action] : 0);
  if (!Number.isFinite(duration) || duration < 0) throw new RangeError('Duration must be finite and non-negative');
  const curve = options.easing ?? settings?.easing ?? (action === 'zoom' ? 'easeOutCubic' : 'easeInOutSine');
  const easing = typeof curve === 'function' ? curve : easingFunctions[curve];
  if (typeof easing !== 'function') throw new RangeError('Unknown camera easing');
  if (options.origin && (!Number.isFinite(options.origin.x) || !Number.isFinite(options.origin.y))) {
    throw new RangeError('Camera origin must be finite');
  }
  return { duration: duration && prefersReducedMotion(motion) ? 0 : duration, easing };
}
