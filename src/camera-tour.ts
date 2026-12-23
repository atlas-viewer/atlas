import type { Runtime } from './renderer/runtime';
import type { PathPoint } from './paths';
import type { Projection } from './types';
import { DnaFactory, type Strand } from './utility/precise-dna';

import { prefersReducedMotion } from './camera-motion';

export type TourChapter<T = unknown> = {
  id?: string;
  data?: T;
  region: 'home' | Projection;
  title?: string;
  duration?: number;
  hold?: number;
};
export type CameraStop<T = unknown> = 'home' | Projection | TourChapter<T>;
export type TourState<T = unknown> = {
  position: PathPoint;
  progress: number;
  index: number;
  chapter: TourChapter<T>;
  playing: boolean;
};
export type ScrollOptions = { smoothing?: number; axis?: 'x' | 'y' };

export type TourOptions = {
  /** Default playback duration, including holds. */
  duration?: number;
  /** Defaults to the live home inset. */
  padding?: Runtime['homePaddingPx'];
  /** Follow straight segments at constant projected speed instead of interpolating between regions. */
  interpolation?: 'smooth' | 'path';
};
export type TourPlayback = {
  /** Time for the whole track, excluding the approach to its first point. */
  duration?: number;
  /** Animate from the current view into the track. */
  approach?: number;
};

/** Monotone cubic Hermite interpolation. Shared tangents prevent stops at intermediate frames. */
function smooth(a: number, b: number, c: number, d: number, t: number) {
  const tangent = (u: number, v: number) => (u * v > 0 ? (2 * u * v) / (u + v) : 0);
  const delta = c - b;
  return b + delta * t * t * (3 - 2 * t) + t * (1 - t) * ((1 - t) * tangent(b - a, delta) - t * tangent(delta, d - c));
}

function blend(a: Projection, b: Projection, c: Projection, d: Projection, t: number): Projection {
  if (t === 0) return b;
  if (t === 1) return c;
  const width = Math.exp(smooth(Math.log(a.width), Math.log(b.width), Math.log(c.width), Math.log(d.width), t));
  const height = (width * b.height) / b.width;
  return {
    x: smooth(a.x + a.width / 2, b.x + b.width / 2, c.x + c.width / 2, d.x + d.width / 2, t) - width / 2,
    y: smooth(a.y + a.height / 2, b.y + b.height / 2, c.y + c.height / 2, d.y + d.height / 2, t) - height / 2,
    width,
    height,
  };
}

export function createCameraTour<T = unknown>(
  runtime: Runtime,
  stops: readonly CameraStop<T>[],
  options: TourOptions = {}
) {
  if (stops.length < 2) throw new RangeError('A tour needs at least two stops');
  const path = options.interpolation === 'path';
  const chapters: TourChapter<T>[] = stops.map((stop) =>
    typeof stop === 'object' && 'region' in stop ? { ...stop } : { region: stop }
  );
  const ids = new Map<string, number>();
  chapters.forEach(({ id }, i) => {
    if (id === undefined) return;
    if (ids.has(id)) throw new RangeError('Duplicate chapter id: ' + id);
    ids.set(id, i);
  });
  if (options.duration !== undefined && (!Number.isFinite(options.duration) || options.duration < 0))
    throw new RangeError('Invalid tour duration');
  const timed = chapters.some((c) => c.duration !== undefined || c.hold !== undefined);
  const frames = chapters.map(({ region: stop, duration, hold }) => {
    if ([duration, hold].some((t) => t !== undefined && (!Number.isFinite(t) || t < 0)))
      throw new RangeError('Invalid chapter time');
    if (stop === 'home') {
      if (path) throw new RangeError('A path requires explicit regions');
      return undefined;
    }
    if (![stop.x, stop.y, stop.width, stop.height].every(Number.isFinite) || stop.width <= 0 || stop.height <= 0)
      throw new RangeError('Tour regions require finite coordinates and positive dimensions');
    return DnaFactory.projection(stop);
  });
  const last = frames.length - 1;
  const offsets = new Float64Array(frames.length);
  for (let i = 1; i <= last; i++) {
    const a = frames[i - 1],
      b = frames[i];
    const length = path && a && b ? Math.hypot((b[1] - a[1] + b[3] - a[3]) / 2, (b[2] - a[2] + b[4] - a[4]) / 2) : 1;
    offsets[i] =
      offsets[i - 1] + (chapters[i - 1].hold ?? 0) + (chapters[i].duration ?? (timed ? 8000 / last : length));
  }
  if (!Number.isFinite(offsets[last]) || !offsets[last]) throw new RangeError('A path needs distinct positions');
  const span = offsets[last] + (chapters[last].hold ?? 0);
  if (!Number.isFinite(span)) throw new RangeError('Invalid total tour time');
  let index = 0;
  function center(i: number) {
    const frame = frames[i] ?? runtime.homePosition;
    return { x: (frame[1] + frame[3]) / 2, y: (frame[2] + frame[4]) / 2 };
  }
  let position = center(0);
  // Refit only the neighbouring frames. The viewport, rotation and caption can change between seeks.
  const fit = (i: number) => runtime.getHomeTarget({ position: frames[i], paddingPx: options.padding });
  function sample(progress: number) {
    if (progress <= 0) {
      index = 0;
      position = center(0);
      return fit(0);
    }
    if (progress >= offsets[last] / span) {
      index = last;
      position = center(last);
      return fit(last);
    }
    const distance = progress * span;
    let i = 0,
      high = last;
    while (high - i > 1) {
      const mid = (i + high) >>> 1;
      if (offsets[mid] / span <= progress) i = mid;
      else high = mid;
    }
    const departure = offsets[i] + (chapters[i].hold ?? 0);
    const t = distance <= departure ? 0 : (distance - departure) / (offsets[i + 1] - departure);
    // A path announces stops on arrival. Preserve nearest-frame selection for smooth tours.
    index = path || t < 0.5 ? i : i + 1;
    const start = center(i),
      end = center(i + 1);
    if (path || t === 0) {
      position = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    } else {
      const before = i ? center(i - 1) : start,
        after = i + 1 < last ? center(i + 2) : end;
      position = { x: smooth(before.x, start.x, end.x, after.x, t), y: smooth(before.y, start.y, end.y, after.y, t) };
    }
    if (t === 0) return fit(i);
    const b = fit(i),
      c = fit(i + 1);
    if (path) {
      const lerp = (a: number, b: number) => a + (b - a) * t;
      return { x: lerp(b.x, c.x), y: lerp(b.y, c.y), width: lerp(b.width, c.width), height: lerp(b.height, c.height) };
    }
    return blend(i ? fit(i - 1) : b, b, c, i + 1 < last ? fit(i + 2) : c, t);
  }
  let progress = 0;
  const manager = runtime.transitionManager;
  let cancel: (() => void) | undefined;
  const listeners = new Set<(state: TourState<T>) => void>();
  const snapshot = (): TourState<T> => ({ progress, index, chapter: chapters[index], playing: !!cancel, position });
  let current = snapshot();
  const read = () => current;
  const publish = () => {
    current = snapshot();
    if (listeners.size) {
      const state = read();
      listeners.forEach((fn) => fn(state));
    }
  };
  function goTo(target: number | string) {
    const i = typeof target === 'string' ? ids.get(target) : target;
    if (i === undefined || !Number.isInteger(i) || i < 0 || i > last)
      throw new RangeError('Unknown tour chapter: ' + target);
    // Consecutive zero-duration chapters can share an offset. A named jump
    // must still land on the requested chapter.
    seek(offsets[i] / span, i);
  }
  function seek(value: number, chapter?: number) {
    if (!Number.isFinite(value)) throw new RangeError('Tour progress must be finite');
    runtime.panMomentumActive = false;
    manager.stopTransition({ preserveResume: false });
    progress = Math.max(0, Math.min(1, value));
    if (chapter === undefined) {
      runtime.setViewport(sample(progress));
    } else {
      index = chapter;
      position = center(index);
      runtime.setViewport(fit(index));
    }
    runtime.updateControllerPosition();
    publish();
  }
  const tour = {
    read,
    goTo,
    next() {
      goTo(Math.min(last, index + 1));
    },
    previous() {
      goTo(Math.max(0, index - 1));
    },
    get position() {
      return position;
    },
    subscribe(fn: (state: TourState<T>) => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    bindScroll(element: HTMLElement, { smoothing = 0, axis = 'y' }: ScrollOptions = {}) {
      if (!Number.isFinite(smoothing) || smoothing < 0) throw new RangeError('Invalid scroll smoothing');
      let frame = 0,
        previous = 0;
      const paint = (now: number) => {
        if (runtime.isDisposed) return;
        const vertical = axis === 'y';
        const range = vertical
          ? element.scrollHeight - element.clientHeight
          : element.scrollWidth - element.clientWidth;
        const target =
          range > 0 ? Math.max(0, Math.min(1, (vertical ? element.scrollTop : element.scrollLeft) / range)) : 0;
        const delta = target - progress;
        const done = !smoothing || prefersReducedMotion(runtime.motion) || Math.abs(delta) < 0.0003;
        tour.seek(
          done ? target : progress + delta * (1 - Math.exp(-Math.min(64, previous ? now - previous : 16) / smoothing))
        );
        previous = done ? 0 : now;
        frame = done ? 0 : requestAnimationFrame(paint);
      };
      const scroll = () => {
        if (!frame) frame = requestAnimationFrame(paint);
      };
      element.addEventListener('scroll', scroll, { passive: true });
      scroll();
      return runtime.onDispose(() => {
        element.removeEventListener('scroll', scroll);
        cancelAnimationFrame(frame);
      });
    },
    get progress() {
      return progress;
    },
    /** Scrub synchronously. 0 and 1 correspond to the first and last views. */
    seek(value: number) {
      seek(value);
    },
    pause() {
      cancel?.();
    },
    /** Resume at the current progress, or replay at the end. Resolves false on interruption. */
    play({ duration = options.duration ?? (timed ? span : 8000), approach = 0 }: TourPlayback = {}): Promise<boolean> {
      if (![duration, approach].every((v) => Number.isFinite(v) && v >= 0))
        throw new RangeError('Tour times must be finite and non-negative');
      runtime.panMomentumActive = false;
      if (runtime.isDisposed) return Promise.resolve(false);
      if (prefersReducedMotion(runtime.motion)) duration = approach = 0;
      const start = progress === 1 ? 0 : progress;
      const from = { ...runtime.getViewport() };
      // A paused camera already on the track should resume on the next frame.
      if (approach) {
        const to = sample(start);
        const tolerance = to.width * 1e-7;
        if (
          Math.abs(from.x - to.x) < tolerance &&
          Math.abs(from.y - to.y) < tolerance &&
          Math.abs(from.width - to.width) < tolerance &&
          Math.abs(from.height - to.height) < tolerance
        )
          approach = 0;
      }
      const travel = duration * (1 - start);
      const total = travel + approach;
      if (!Number.isFinite(total)) throw new RangeError('Total tour time must be finite');
      function draw(target: Strand, fraction: number) {
        const time = fraction * total;
        progress = time < approach ? start : travel ? Math.min(1, start + (time - approach) / duration) : 1;
        if (fraction === 1) progress = 1;
        const view = sample(progress);
        const rect = time < approach ? blend(from, from, view, view, time / approach) : view;
        target[1] = rect.x;
        target[2] = rect.y;
        target[3] = rect.x + rect.width;
        target[4] = rect.y + rect.height;
        publish();
      }
      if (!total) {
        manager.stopTransition({ preserveResume: false });
        draw(runtime.target, 1);
        runtime.updateNextFrame();
        runtime.updateControllerPosition();
        return Promise.resolve(true);
      }
      return new Promise((resolve) => {
        cancel = manager.playTimeline(draw, total, DnaFactory.projection(fit(last)), (completed) => {
          cancel = undefined;
          publish();
          resolve(completed);
        });
        publish();
      });
    },
  };
  return tour;
}
export type CameraTour<T = unknown> = ReturnType<typeof createCameraTour<T>>;
