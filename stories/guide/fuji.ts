import type { Point } from 'polygon-editor';

// The visible silhouette of Mount Fuji in JP1847, in pixels of the original scan.
export const fujiRegion = { x: 2125, y: 1550, width: 700, height: 440 };
export const fujiPoints: [number, number][] = [
  [2244, 1834],
  [2288, 1809],
  [2314, 1782],
  [2374, 1739],
  [2431, 1673],
  [2470, 1671],
  [2496, 1705],
  [2593, 1804],
  [2663, 1850],
  [2706, 1867],
  [2622, 1881],
  [2509, 1889],
  [2392, 1887],
];

export function pixelArea(points: Point[]) {
  const twiceArea = points.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length];
    return sum + x * nextY - y * nextX;
  }, 0);
  return Math.round(Math.abs(twiceArea) / 2);
}

export const shapes = [
  ['pen', 'polygon', 'Polygon'],
  ['pencil', 'pen', 'Freehand'],
  ['line', 'line', 'Line'],
  ['box', 'rect', 'Rectangle'],
  ['lineBox', 'oblique', 'Rotated rectangle'],
  ['triangle', 'triangle', 'Triangle'],
  ['hexagon', 'hexagon', 'Hexagon'],
  ['circle', 'circle', 'Circle'],
] as const;
