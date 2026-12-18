/** A point in a local or world coordinate system. */
export type PathPoint = Readonly<{ x: number; y: number }>;
export type AtlasPath = ReturnType<typeof createPath>;

/** Snapshot a polyline. Progress is a fraction of total distance, independent of timing. */
export function createPath(input: readonly PathPoint[]) {
  const points: PathPoint[] = [];
  const offsets: number[] = [];
  let length = 0;
  for (const { x, y } of input) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('Expected finite path coordinates');
    const last = points[points.length - 1];
    if (last) {
      const distance = Math.hypot(x - last.x, y - last.y);
      if (!distance) continue;
      length += distance;
    }
    offsets.push(length);
    points.push(Object.freeze({ x, y }));
  }
  if (!length || !Number.isFinite(length))
    throw new RangeError('Expected a finite path with at least two distinct points');
  function segment(progress: number) {
    if (!Number.isFinite(progress)) throw new RangeError('Expected finite path progress');
    const distance = Math.max(0, Math.min(progress, 1)) * length;
    let left = 0,
      right = points.length - 1;
    while (right - left > 1) {
      const mid = (left + right) >>> 1;
      if (offsets[mid] <= distance) left = mid;
      else right = mid;
    }
    return {
      left,
      a: points[left],
      b: points[right],
      t: (distance - offsets[left]) / (offsets[right] - offsets[left]),
    };
  }
  function interpolate({ a, b, t }: ReturnType<typeof segment>) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return {
    points: Object.freeze(points),
    length,
    pointAt(progress: number) {
      return interpolate(segment(progress));
    },
    /** Vertices from the start up to and including the interpolated point at progress. */
    pointsTo(progress: number): readonly PathPoint[] {
      const part = segment(progress);
      if (progress >= 1) return points;
      const prefix = points.slice(0, part.left + 1);
      if (part.t > 0) prefix.push(interpolate(part));
      return prefix;
    },
    /** At a corner, use the outgoing segment. */
    tangentAt(progress: number) {
      const { a, b } = segment(progress);
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
    },
    closestPoint(point: PathPoint) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new RangeError('Expected a finite point');
      let best = { x: points[0].x, y: points[0].y, distance: Infinity, progress: 0 };
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          dx = b.x - a.x,
          dy = b.y - a.y;
        const size = offsets[i] - offsets[i - 1];
        const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (size * size)));
        const x = a.x + t * dx,
          y = a.y + t * dy,
          distance = Math.hypot(point.x - x, point.y - y);
        if (distance < best.distance) best = { x, y, distance, progress: (offsets[i - 1] + t * size) / length };
      }
      return best;
    },
  };
}
