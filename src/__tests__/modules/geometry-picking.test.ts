import { WorldObject } from '../../world-objects/world-object';
import { World } from '../../world';
import { Geometry } from '../../objects/geometry';
import { DnaFactory } from '@atlas-viewer/dna';

describe('open geometry picking', () => {
  test('picks line segments within a screen-space tolerance, including endpoints', () => {
    const geometry = new Geometry();
    geometry.applyProps({
      points: [
        [-20, -10],
        [-10, -10],
      ],
      open: true,
    });
    expect(geometry.intersects([-15, -8], 2)).toBe(true);
    expect(geometry.intersects([-15, -7], 2)).toBe(false);
    expect(geometry.intersects([-21, -10], 2)).toBe(true);
    expect(geometry.intersects([-5, -10], 2)).toBe(false);
    expect(geometry.getAllPointsAt(DnaFactory.singleBox(1, 1, -15, -8), DnaFactory.singleBox(1, 1), 2)).toHaveLength(1);
  });

  test('does not close an open polyline or fill its interior', () => {
    const geometry = new Geometry();
    geometry.applyProps({
      points: [
        [0, 0],
        [100, 0],
        [100, 100],
      ],
      open: true,
    });
    expect(geometry.intersects([50, 50])).toBe(false);
    expect(geometry.intersects([100, 50])).toBe(true);
  });
});

test('coordinate and style changes update geometry revisions', () => {
  const geometry = new Geometry();
  const points: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
  ];
  geometry.applyProps({ points, style: { backgroundColor: 'red' } });
  let revision = geometry.__revision;
  geometry.applyProps({
    points: [
      [0, 0],
      [20, 0],
      [20, 10],
    ],
    style: { backgroundColor: 'red' },
  });
  expect(geometry.__revision).toBeGreaterThan(revision);
  expect(geometry.boundingBox?.width).toBe(20);
  revision = geometry.__revision;
  geometry.applyProps({ style: { backgroundColor: 'blue' } });
  expect(geometry.__revision).toBeGreaterThan(revision);
});

test('picking uses CSS pixels across object and camera scales', () => {
  const world = new World(500, 500);
  const owner = WorldObject.createWithProps({ id: 'map', x: 20, y: 50, width: 100, height: 100, scale: 2 });
  const line = new Geometry();
  line.applyProps({
    target: { x: 5, y: 10, width: 80, height: 80 },
    open: true,
    points: [
      [0, 10],
      [60, 10],
    ],
  });
  owner.appendChild(line);
  world.appendChild(owner);
  const pick = (y: number, scale: number) =>
    world.getObjectsAt(DnaFactory.singleBox(1, 1, 60, y), true, false, undefined, scale)[0]?.[1];
  expect(pick(93, 1)).toContain(line);
  expect(pick(93, 2)).not.toContain(line);
  expect(pick(97, 0.5)).toContain(line);
});
