import { dna, type Strand } from '../utility/precise-dna';
import type { Projection } from '../types';

/** Affine matrix in Canvas/CSS order: a, b, c, d, e, f. */
export type Matrix = readonly [number, number, number, number, number, number];
export type Point = readonly [number, number];
export const identity: Matrix = [1, 0, 0, 1, 0, 0];
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}
export function inverse(m: Matrix): Matrix {
  const d = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(d) || d === 0) throw new Error('Atlas transform must be invertible');
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}
export function mapPoint(m: Matrix, x: number, y: number): Point {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
export function corners(rect: Projection, m: Matrix = identity): Point[] {
  return [
    mapPoint(m, rect.x, rect.y),
    mapPoint(m, rect.x + rect.width, rect.y),
    mapPoint(m, rect.x + rect.width, rect.y + rect.height),
    mapPoint(m, rect.x, rect.y + rect.height),
  ];
}
export function bounds(points: readonly Point[]): Projection {
  if (!points.length) return { x: 0, y: 0, width: 0, height: 0 };
  let x = Infinity,
    y = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const point of points) {
    x = Math.min(x, point[0]);
    y = Math.min(y, point[1]);
    x2 = Math.max(x2, point[0]);
    y2 = Math.max(y2, point[1]);
  }
  return { x, y, width: x2 - x, height: y2 - y };
}
export function rectFromStrand(p: Strand): Projection {
  return { x: p[1], y: p[2], width: p[3] - p[1], height: p[4] - p[2] };
}
export function intersects(a: Projection, b: Projection): boolean {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}
export function contains(rect: Projection, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x <= rect.x + rect.width && y <= rect.y + rect.height;
}
export function localTransform(
  x: number,
  y: number,
  scale: number,
  rotation: number,
  origin: { x: number; y: number }
): Matrix {
  const r = (rotation * Math.PI) / 180,
    c = Math.cos(r) * scale,
    s = Math.sin(r) * scale;
  return [
    c,
    s,
    -s,
    c,
    x + origin.x * scale - c * origin.x + s * origin.y,
    y + origin.y * scale - s * origin.x - c * origin.y,
  ];
}
/** DNA uses a row-major 3x3 matrix. */
export function fromDna(m?: Strand): Matrix {
  return m ? [m[0], m[3], m[1], m[4], m[2], m[5]] : identity;
}

export function toDna(m: Matrix): Strand {
  return dna([m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1]);
}
