import type { WorldObject } from '../world-objects/world-object';
import type { AtlasCamera } from '../viewport-camera';
import type { Projection } from '../types';
import { bounds, corners, inverse, mapPoint, type Point } from './container-geometry';
import { clip, container, placement, worldMatrix } from './scene-bounds';

type XY = { x: number; y: number };
export type VisibleRegion = { polygon: XY[]; bounds: Projection };
type Camera = Pick<AtlasCamera, 'toScreen' | 'toWorld'>;
const xy = ([x, y]: Point) => ({ x, y });

/** Use a viewer or pass { camera, canvas } from your own host. All screen distances are CSS pixels. */
export function createSceneGeometry({ camera, canvas }: { camera: Camera; canvas: HTMLElement }) {
  function screenToLocal(node: WorldObject, point: XY) {
    const { x, y } = camera.toWorld(point);
    return xy(mapPoint(inverse(worldMatrix(node)), x, y));
  }
  return {
    screenToLocal,
    clientToLocal(node: WorldObject, point: Pick<MouseEvent, 'clientX' | 'clientY'>) {
      const rect = canvas.getBoundingClientRect();
      return screenToLocal(node, { x: point.clientX - rect.left, y: point.clientY - rect.top });
    },
    localToScreen(node: WorldObject, point: XY) {
      return camera.toScreen(xy(mapPoint(worldMatrix(node), point.x, point.y)));
    },
    /** Intersect viewport and ancestor clips in order. Returns local coordinates, ignoring occlusion by siblings. */
    visibleRegion(node: WorldObject): VisibleRegion | undefined {
      const { width, height } = canvas.getBoundingClientRect();
      if (!(width > 0 && height > 0)) return;
      let polygon: Point[] = corners({ x: 0, y: 0, width, height }).map(([x, y]) => {
        const world = camera.toWorld({ x, y });
        return [world.x, world.y];
      });
      const chain: WorldObject[] = [];
      for (let current: WorldObject | undefined = node; current; current = current.__owner.value) chain.push(current);
      for (const current of chain.reverse()) {
        if (!current.points[0]) return;
        const transform = inverse(placement(current));
        polygon = polygon.map(([x, y]) => mapPoint(transform, x, y));
        const rect = container(current)
          ? current === node
            ? current.frameBounds()
            : current.clipRect()
          : current === node
          ? { x: 0, y: 0, width: current.width / current.scale, height: current.height / current.scale }
          : undefined;
        if (rect) polygon = clip(polygon, rect);
        if (polygon.length < 3) return;
      }
      const box = bounds(polygon);
      if (box.width <= 0 || box.height <= 0) return;
      return { bounds: box, polygon: polygon.map(xy) };
    },
  };
}
