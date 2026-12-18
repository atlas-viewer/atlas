import { inverse, mapPoint, type Point } from '../../core/container-geometry';
import type { CompositionContext } from '../comparison/geometry';

/** Express the intersection of the container clips in the overlay's local pixels. */
export function compositionClipPath(context: CompositionContext, x: number, y: number, scale: number) {
  const [first, ...rest] = context.clips;
  if (!first) return '';
  const polygon = rest.reduce(intersectPolygons, first);
  if (polygon.length < 3) return 'polygon(0px 0px, 0px 0px, 0px 0px)';

  const toLocal = inverse(context.transform);
  const points = polygon.map(([clipX, clipY]) => {
    const [localX, localY] = mapPoint(toLocal, clipX, clipY);
    return `${(localX - x) / scale}px ${(localY - y) / scale}px`;
  });
  return `polygon(${points.join(', ')})`;
}

function intersectPolygons(subject: readonly Point[], clip: readonly Point[]): readonly Point[] {
  if (clip.length < 3) return [];
  const [originX, originY] = clip[0];
  const signedArea = clip.reduce((sum, [x, y], index) => {
    const [nextX, nextY] = clip[(index + 1) % clip.length];
    return sum + (x - originX) * (nextY - originY) - (y - originY) * (nextX - originX);
  }, 0);
  if (signedArea === 0) return [];
  const direction = Math.sign(signedArea);
  let polygon = subject;
  for (let index = 0; index < clip.length && polygon.length; index++) {
    const [ax, ay] = clip[index];
    const [bx, by] = clip[(index + 1) % clip.length];
    const distance = ([x, y]: Point) => direction * ((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    const clipped: Point[] = [];
    let previous = polygon[polygon.length - 1];
    let previousDistance = distance(previous);
    for (const point of polygon) {
      const currentDistance = distance(point);
      if (currentDistance >= 0 !== previousDistance >= 0) {
        const fraction = previousDistance / (previousDistance - currentDistance);
        clipped.push([
          previous[0] + fraction * (point[0] - previous[0]),
          previous[1] + fraction * (point[1] - previous[1]),
        ]);
      }
      if (currentDistance >= 0) clipped.push(point);
      previous = point;
      previousDistance = currentDistance;
    }
    polygon = clipped;
  }
  return polygon;
}
