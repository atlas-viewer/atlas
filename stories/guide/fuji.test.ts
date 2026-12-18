import { expect, test } from 'vitest';
import { fujiPoints, fujiRegion, pixelArea } from './fuji';

test('the initial detail frames every handle in image pixels', () => {
  const { x, y, width, height } = fujiRegion;
  for (const [px, py] of fujiPoints) {
    expect(px).toBeGreaterThan(x);
    expect(px).toBeLessThan(x + width);
    expect(py).toBeGreaterThan(y);
    expect(py).toBeLessThan(y + height);
  }
});

test('area includes the closing edge and is independent of winding', () => {
  const triangle: [number, number][] = [
    [12, 8],
    [16, 8],
    [12, 11],
  ];
  expect(pixelArea(triangle)).toBe(6);
  expect(pixelArea(triangle.reverse())).toBe(6);
});
