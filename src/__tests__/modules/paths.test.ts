import { expect, test } from 'vitest';
import { createPath } from '../../paths';

test('path sampling uses distance, snapshots its input and skips repeated points', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 3, y: 0 };
  const c = { x: 3, y: 9 };
  const path = createPath([a, b, b, c]);
  a.x = 10;
  expect(path.length).toBe(12);
  expect(path.pointAt(-1)).toEqual({ x: 0, y: 0 });
  expect(path.pointAt(0.5)).toEqual({ x: 3, y: 3 });
  expect(path.pointAt(2)).toEqual(c);
  expect(path.tangentAt(0.25)).toEqual({ x: 0, y: 1 });
  expect(path.closestPoint({ x: 8, y: 3 })).toEqual({ x: 3, y: 3, distance: 5, progress: 0.5 });
  expect(path.closestPoint({ x: -5, y: 0 }).progress).toBe(0);
  expect(() => path.pointAt(NaN)).toThrow(RangeError);
  expect(() => path.closestPoint({ x: Infinity, y: 1 })).toThrow(RangeError);
  expect(() => createPath([c, c])).toThrow(RangeError);
  expect(() => createPath([a, { x: NaN, y: 3 }])).toThrow(RangeError);
});
