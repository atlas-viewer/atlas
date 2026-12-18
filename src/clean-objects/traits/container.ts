import { ContainerDefinition, GenericObject } from './generic-object';
import { dna, dnaLength } from '@atlas-viewer/dna';

export function append(object: GenericObject<ContainerDefinition>, toAppend: GenericObject): void {
  if (object.node.type !== 'container') {
    throw new Error('Can only insert into container');
  }
  if (toAppend.node.parent && !object.node.zone) {
    throw new Error('Can only insert into one container');
  }

  if (dnaLength(object.node.listPoints) === object.node.list.length) {
    // resize, doubles each time
    const points = object.node.listPoints;
    const newPoints = dna(object.node.listPoints.length * 2);
    newPoints.set(points, 0);
    object.node.listPoints = newPoints;
    // And now we need to update the pointers to ALL child elements.
    const len = object.node.list.length;
    for (let index = 0; index < len; index++) {
      const layer = object.node.list[index];
      if (layer && !object.node.zone) {
        layer.points = object.node.listPoints.subarray(index * 5, index * 5 + 5);
      }
    }
  }

  const index = object.node.list.length * 5;
  const pointValues = toAppend.points;

  const slot = object.node.listPoints.subarray(index, index + 5);
  slot.set(pointValues.subarray(0, 5));
  if (!object.node.zone) toAppend.points = slot;

  if (!object.node.zone) {
    toAppend.node.parent = object as any;
  }

  // Child points are local to this container. Keep placement separate from
  // the expanded bounds so a child left of the origin cannot move siblings.
  const originX = object.node.zone ? 0 : object.points[1] + object.node.originOffsetX;
  const originY = object.node.zone ? 0 : object.points[2] + object.node.originOffsetY;
  const factor = object.node.zone ? 1 : object.display.scale;
  object.points[1] = Math.min(object.points[1], originX + pointValues[1] * factor);
  object.points[2] = Math.min(object.points[2], originY + pointValues[2] * factor);
  object.points[3] = Math.max(object.points[3], originX + pointValues[3] * factor);
  object.points[4] = Math.max(object.points[4], originY + pointValues[4] * factor);
  if (!object.node.zone) {
    object.node.originOffsetX = originX - object.points[1];
    object.node.originOffsetY = originY - object.points[2];
  }

  object.node.list.push(toAppend);
  if (object.buffers.filteredPoints.length < object.node.listPoints.length) {
    object.buffers.filteredPoints = dna(object.node.listPoints.length);
  }
  object.node.order.push(index / 5);
}

export function insertBefore(object: GenericObject<ContainerDefinition>, item: GenericObject, before: GenericObject) {
  if (object.node.type !== 'container') {
    throw new Error('Can only insert into container');
  }

  const beforeIndex = object.node.list.indexOf(before);
  if (beforeIndex === -1) {
    return;
  }

  append(object, item);
  const theIdx = object.node.order.pop() as number;
  object.node.order.splice(object.node.order.indexOf(beforeIndex), 0, theIdx);
  object.node.ordered = true;

  // Schedule job to defrag?
}

export function hideInstance(object: GenericObject) {
  object.node.hidden = true;
}
export function unhideInstance(object: GenericObject) {
  object.node.hidden = false;
}

export function remove(object: GenericObject<ContainerDefinition>, item: GenericObject) {
  if (object.node.type !== 'container') {
    throw new Error('Can only remove from container');
  }
  const index = object.node.list.indexOf(item);

  if (index === -1) {
    for (const obj of object.node.list) {
      if (obj && obj.id === item.id) {
        remove(object, obj);
        return;
      }
    }
    return;
  }

  if (!object.node.zone) {
    item.points = item.points.slice() as typeof item.points;
    item.node.parent = undefined;
  }
  object.node.list[index] = null;
  object.node.order = object.node.order.filter((t) => t !== index);
  object.node.listPoints[index * 5] = 0;
}

/** Refresh borrowed zone membership coordinates without reassigning child views. */
export function syncZonePoints(object: GenericObject<ContainerDefinition>) {
  if (!object.node.zone) return;
  for (let i = 0; i < object.node.list.length; i++) {
    const child = object.node.list[i];
    if (child) object.node.listPoints.set(child.points.subarray(0, 5), i * 5);
  }
}
