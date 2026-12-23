import {
  identity,
  multiply,
  type Matrix,
  bounds,
  corners,
  localTransform,
  mapPoint,
  rectFromStrand,
  type Point,
} from './container-geometry';
import type { WorldObject } from '../world-objects/world-object';
import type { AtlasContainer } from '../world-objects/container';
import type { SpacialContent } from '../spacial-content/spacial-content';
import type { Projection } from '../types';
import type { World } from '../world';

type Node = WorldObject | SpacialContent;
export type FitTarget = Projection | Node | string | { node: WorldObject | string; region: Projection };

function find(nodes: readonly (Node | null)[], id: string): Node | undefined {
  for (const node of nodes) {
    if (!node) continue;
    if (node.id === id) return node;
    if ('layers' in node) {
      const match = find(node.layers, id);
      if (match) return match;
    }
  }
}

// Clip in each parent's local space before transforming to the next one.
export function clip(points: Point[], rect: Projection) {
  const edges = [rect.x, rect.x + rect.width, rect.y, rect.y + rect.height];
  for (let i = 0; i < 4 && points.length; i++) {
    const axis = i < 2 ? 0 : 1,
      limit = edges[i];
    const inside = (p: Point) => (i % 2 ? p[axis] <= limit : p[axis] >= limit);
    const output: Point[] = [];
    let from = points[points.length - 1];
    for (const to of points) {
      if (inside(from) !== inside(to)) {
        const t = (limit - from[axis]) / (to[axis] - from[axis]);
        output.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
      }
      if (inside(to)) output.push(to);
      from = to;
    }
    points = output;
  }
  return points;
}

export function container(node: Node): node is AtlasContainer {
  return 'isContainer' in node && node.isContainer === true;
}
/** AtlasContainer has an explicit pivot. Legacy page dimensions include scale. */
export function placement(node: WorldObject): Matrix {
  if (container(node)) return node.localMatrix;
  return localTransform(node.x, node.y, node.scale, node.rotation, {
    x: node.width / (2 * node.scale),
    y: node.height / (2 * node.scale),
  });
}

export function worldMatrix(node: WorldObject): Matrix {
  let result = identity;
  for (let current: WorldObject | undefined = node; current; current = current.__owner.value) {
    result = multiply(placement(current), result);
  }
  return result;
}

export function sceneBounds(world: World, target: FitTarget): Projection {
  const local = typeof target !== 'string' && 'node' in target ? target : undefined;
  const source = typeof target !== 'string' && 'node' in target ? target.node : target;
  const node = typeof source === 'string' ? find(world.getObjects(), source) : source;
  if (!node) throw new RangeError('No scene object with this id');
  if (!('points' in node)) return node;
  let polygon: Point[];
  if (local) {
    if (!('layers' in node)) throw new RangeError('Local fits require a world object or container');
    const { region } = local;
    if (
      ![region.x, region.y, region.width, region.height].every(Number.isFinite) ||
      region.width <= 0 ||
      region.height <= 0
    )
      throw new RangeError('A local region requires finite coordinates and positive dimensions');
    const frame = container(node)
      ? node.frameBounds()
      : { x: 0, y: 0, width: node.width / node.scale, height: node.height / node.scale };
    const matrix = placement(node);
    polygon = clip(corners(region), frame).map(([x, y]) => mapPoint(matrix, x, y));
  } else if (container(node)) polygon = corners(node.frameBounds(), node.localMatrix);
  else {
    const rect = rectFromStrand(node.points);
    polygon =
      'rotation' in node && node.rotation
        ? corners(
            rect,
            localTransform(0, 0, 1, node.rotation, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 })
          )
        : corners(rect);
  }
  let parent = node.__owner.value;
  while (parent) {
    if (container(parent)) {
      const crop = parent.clipRect();
      if (crop) polygon = clip(polygon, crop);
    }
    const matrix = placement(parent);
    polygon = polygon.map(([x, y]) => mapPoint(matrix, x, y));
    parent = parent.__owner.value;
  }
  return bounds(polygon);
}
