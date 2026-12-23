import { corners, localTransform, multiply, type Matrix } from '../../core/container-geometry';
import type { Projection } from '../../types';
import type { CompositionContext } from '../comparison/geometry';

type ClipEdge = { x: number; y: number; normalX: number; normalY: number };
type Vertex = [x: number, y: number, u: number, v: number];

/** Prepare the convex clip edges in the same pre-view coordinates as the projected tiles. */
export function prepareWebGLComposition(context: CompositionContext, layerBounds?: Projection) {
  const { transform, opacity } = context;
  const polygons = layerBounds ? [...context.clips, corners(layerBounds, transform)] : context.clips;
  const edges: ClipEdge[] = [];
  for (const polygon of polygons) {
    if (polygon.length < 3) return undefined;
    const [originX, originY] = polygon[0];
    let area = 0;
    for (let i = 0; i < polygon.length; i++) {
      const [x, y] = polygon[i];
      const [nextX, nextY] = polygon[(i + 1) % polygon.length];
      area += (x - originX) * (nextY - originY) - (y - originY) * (nextX - originX);
    }
    if (!area) return undefined;
    const winding = Math.sign(area);
    for (let i = 0; i < polygon.length; i++) {
      const [x, y] = polygon[i];
      const [nextX, nextY] = polygon[(i + 1) % polygon.length];
      if (x === nextX && y === nextY) continue;
      edges.push({ x, y, normalX: (y - nextY) * winding, normalY: (nextX - x) * winding });
    }
  }
  return { transform, opacity, edges };
}

export type WebGLComposition = NonNullable<ReturnType<typeof prepareWebGLComposition>>;

function clipVertices(vertices: Vertex[], { x, y, normalX, normalY }: ClipEdge): Vertex[] {
  const distance = (point: Vertex) => (point[0] - x) * normalX + (point[1] - y) * normalY;
  if (vertices.every((vertex) => distance(vertex) >= 0)) return vertices;
  const clipped: Vertex[] = [];
  let previous = vertices[vertices.length - 1];
  let previousDistance = distance(previous);
  for (const vertex of vertices) {
    const currentDistance = distance(vertex);
    if ((previousDistance < 0 && currentDistance > 0) || (previousDistance > 0 && currentDistance < 0)) {
      const fraction = previousDistance / (previousDistance - currentDistance);
      clipped.push([
        previous[0] + fraction * (vertex[0] - previous[0]),
        previous[1] + fraction * (vertex[1] - previous[1]),
        previous[2] + fraction * (vertex[2] - previous[2]),
        previous[3] + fraction * (vertex[3] - previous[3]),
      ]);
    }
    if (currentDistance >= 0) clipped.push(vertex);
    previous = vertex;
    previousDistance = currentDistance;
  }
  return clipped;
}

export function projectComposedTile(
  composition: WebGLComposition,
  rect: Projection,
  rotation: number,
  buffer: Float32Array
): number {
  const { width, height } = rect;
  if (!width || !height) return 0;
  let transform: Matrix = composition.transform;
  if (rotation) {
    const origin = { x: rect.x + width / 2, y: rect.y + height / 2 };
    transform = multiply(transform, localTransform(0, 0, 1, rotation, origin));
  }
  const [topLeft, topRight, bottomRight, bottomLeft] = corners(rect, transform);
  let polygon: Vertex[] = [
    [...topLeft, 0, 0],
    [...topRight, 1, 0],
    [...bottomRight, 1, 1],
    [...bottomLeft, 0, 1],
  ];
  for (const edge of composition.edges) {
    polygon = clipVertices(polygon, edge);
    if (polygon.length < 3) return 0;
  }

  let offset = 0;
  const first = polygon[0];
  for (let i = 1; i < polygon.length - 1; i++) {
    const second = polygon[i];
    const third = polygon[i + 1];
    const area = (second[0] - first[0]) * (third[1] - first[1]) - (second[1] - first[1]) * (third[0] - first[0]);
    if (!area) continue;
    buffer.set(first, offset);
    buffer.set(second, offset + 4);
    buffer.set(third, offset + 8);
    offset += 12;
  }
  return offset / 4;
}
