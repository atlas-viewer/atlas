/**
 * Pure maths for elastic zoom. Ported from the Swift Atlas viewer (Runtime.swift:
 * moveGesture, finishGesture, constrainedCenter and the settle transition).
 *
 * Scales are CSS pixels per world unit. "Excess" is the log of how far a scale is
 * beyond its limit, so that zooming past either limit resists symmetrically.
 */

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Resisted log excess: e / (1 + k|e|). Approaches, but never reaches, 1 / k. */
export function resistExcess(excess: number, resistance: number) {
  return excess / (1 + resistance * Math.abs(excess));
}

/** Inverse of resistExcess, used to grab a view which is already stretched without a jump. */
export function unresistExcess(resisted: number, resistance: number) {
  if (resistance <= 0) return resisted;
  const magnitude = Math.min(Math.abs(resisted), 0.99 / resistance);
  return (Math.sign(resisted) * magnitude) / (1 - resistance * magnitude);
}

/** The scale shown for a requested scale: limit * exp(excess / (1 + k|excess|)). */
export function resistScale(raw: number, min: number, max: number, resistance: number) {
  const limit = clamp(raw, min, max);
  if (limit === raw) return raw;
  return limit * Math.exp(resistExcess(Math.log(raw / limit), resistance));
}

/** The requested scale which resistScale would show as `shown`. */
export function unresistScale(shown: number, min: number, max: number, resistance: number) {
  const limit = clamp(shown, min, max);
  if (limit === shown) return shown;
  return limit * Math.exp(unresistExcess(Math.log(shown / limit), resistance));
}

/** Pan rubber band: travel beyond an edge approaches `reach` and never passes it. */
export function rubberBand(value: number, min: number, max: number, reach: number) {
  const edge = clamp(value, min, max);
  if (edge === value || reach <= 0) return edge;
  const excess = value - edge;
  return edge + excess / (1 + Math.abs(excess) / reach);
}

/** Inverse of rubberBand. Positions beyond the band's reach are treated as 90% of it. */
export function unrubberBand(value: number, min: number, max: number, reach: number) {
  const edge = clamp(value, min, max);
  if (edge === value || reach <= 0) return value;
  const banded = Math.sign(value - edge) * Math.min(Math.abs(value - edge), reach * 0.9);
  return edge + banded / (1 - Math.abs(banded) / reach);
}

export function smoothstep(progress: number) {
  const t = clamp(progress, 0, 1);
  return t * t * (3 - 2 * t);
}

/** How strongly the content is pulled to centre: 0 at fit, 1 once `range` below fit. */
export function recenterAmount(scale: number, fit: number, range: number) {
  if (!(fit > 0) || scale >= fit) return 0;
  if (!(range > 0)) return 1;
  return smoothstep((1 - scale / fit) / range);
}

/** Exponential ease-out which lands exactly on 1. */
export function settleEase(progress: number) {
  return progress >= 1 ? 1 : progress <= 0 ? 0 : 1 - Math.pow(2, -10 * progress);
}

export function lerp(from: number, to: number, t: number) {
  return from + (to - from) * t;
}

/** Interpolate scales so that equal steps are equal zoom ratios. */
export function logLerp(from: number, to: number, t: number) {
  return Math.exp(lerp(Math.log(from), Math.log(to), t));
}

/**
 * One frame of glide plus edge spring for a single axis, in screen pixels and seconds.
 * `stretch` is how far the hard boundary sits from the view centre. Inside the bounds the
 * speed decays exponentially; beyond them a critically damped spring is integrated
 * directly, so dropped frames do not stiffen the return.
 */
export function stepMomentumAxis(
  speed: number,
  stretch: number,
  interval: number,
  decayTime: number,
  springRate = 9
) {
  if (Math.abs(stretch) < 0.01) {
    return { travel: speed * interval, speed: speed * Math.exp(-interval / decayTime) };
  }
  const decay = Math.exp(-springRate * interval);
  const motion = (speed + springRate * stretch) * interval;
  return { travel: (stretch + motion) * decay - stretch, speed: (speed - springRate * motion) * decay };
}

/** Release speed continuing at the slope of the rubber band curve. */
export function resistedReleaseSpeed(speed: number, stretch: number, reach: number) {
  if (!(reach > 0)) return speed;
  const root = Math.max(0, 1 - Math.abs(stretch) / reach);
  return speed * root * root;
}
