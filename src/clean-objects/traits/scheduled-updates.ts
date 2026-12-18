import {
  compose,
  getIntersection,
  hidePointsOutsideRegion,
  scale,
  Strand,
  transform,
  translate,
} from '@atlas-viewer/dna';
import { ContainerDefinition, GenericObject, objectForEach } from './generic-object';
import { syncZonePoints } from './container';

export interface ScheduledUpdatesObject {
  scheduledUpdates: {
    list: Array<() => void | Promise<void>>;
  };
}

export function hasScheduledUpdates(t: unknown): t is ScheduledUpdatesObject {
  return (
    t && (t as any).scheduledUpdates && (t as any).scheduledUpdates.list && (t as any).scheduledUpdates.list.length
  );
}

export function getScheduledUpdates(
  object: GenericObject,
  target: Strand,
  scaleFactor: number
): Array<() => void | Promise<void>> {
  const updatedList: Array<() => void | Promise<void>> = [];

  if (hasScheduledUpdates(object)) {
    updatedList.push(...object.scheduledUpdates.list);
  }

  if (object.node.type === 'container') {
    syncZonePoints(object as GenericObject<ContainerDefinition>);
    const intersection = getIntersection(target, object.points, object.buffers.intersectionPoints);
    if (!intersection[0] || intersection[3] <= intersection[1] || intersection[4] <= intersection[2])
      return updatedList;
    const localTarget = transform(
      intersection,
      compose(
        scale(1 / object.display.scale),
        translate(-object.points[1] - object.node.originOffsetX, -object.points[2] - object.node.originOffsetY),
        object.buffers.invertedTransform
      )
    );
    const filteredPoints = hidePointsOutsideRegion(object.node.listPoints, localTarget, object.buffers.filteredPoints);
    objectForEach(object, (obj, index) => {
      if (filteredPoints[index * 5] !== 0 && !obj.node.hidden) {
        updatedList.push(...getScheduledUpdates(obj, localTarget, scaleFactor * object.display.scale));
      }
    });
  }

  return updatedList;
}
