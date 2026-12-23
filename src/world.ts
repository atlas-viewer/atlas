import type { ComparisonController } from './modules/comparison/comparison';
import {
  compose,
  DnaFactory,
  dna,
  hidePointsOutsideRegion,
  mutate,
  type Strand,
  scale,
  scaleAtOrigin,
  translate,
} from './utility/precise-dna';
import type { SupportedEvents } from './events';
import type { WorldDebugEvent } from './modules/react-reconciler/devtools/types';
import { BaseObject } from './objects/base-object';
import { Geometry } from './objects/geometry';
import type { SpacialContent } from './spacial-content/spacial-content';
import type { Viewer, ViewingDirection } from './types';
import type { AbstractObject } from './world-objects/abstract-object';
import type { Paint, Paintable, PaintSelectionOptions } from './world-objects/paint';
import { WorldObject } from './world-objects/world-object';
import type { ZoneInterface } from './world-objects/zone';

type WorldTarget = { x: number; y: number; width?: number; height?: number };

type WorldProps = {
  width: number;
  height: number;
  viewingDirection: ViewingDirection;
};

export class World extends BaseObject<WorldProps, WorldObject> {
  id = 'world';
  _width: number;
  _height: number;
  aspectRatio: number;
  viewingDirection: ViewingDirection;
  aggregateBuffer = dna(9);
  isDirty = false;
  zones: ZoneInterface[] = [];
  filteredPointsBuffer: Strand;
  selectedZone?: number;
  triggerQueue: Array<[string, any]> = [];
  private wakeupSubscribers = new Set<() => void>();
  activatedEvents: string[] = [];
  _updatedList: any[] = [];
  translationBuffer = dna(9);
  needsRecalculate = true;
  emptyPaintables = [];
  renderOrder: number[] = [];
  debugSubscribers = new Set<(event: WorldDebugEvent) => void>();
  zoneVisibilityFadeDurationMs = 220;
  zoneOutsideOpacity = 0.2;
  zoneVisibilityFade?: {
    zoneId: string;
    startedAt: number;
  };

  get x(): number {
    return 0;
  }
  get y(): number {
    return 0;
  }
  get width(): number {
    return this._width;
  }
  get height(): number {
    return this._height;
  }

  points: Strand;

  // These should be the same size.
  private objects: Array<WorldObject | null> = [];
  subscriptions: Array<(type: string, changes?: unknown) => void> = [];
  private objectSlots = new Map<WorldObject, number>();
  private freeSlots: number[] = [];
  private batchDepth = 0;
  private batchNeedsRepaint = false;

  constructor(width = 0, height = 0, worldObjectCount = 100, viewingDirection: ViewingDirection = 'left-to-right') {
    super();
    this._width = width;
    this._height = height;
    this.aspectRatio = Number.isNaN(width / height) ? 1 : width / height;
    this.viewingDirection = viewingDirection;
    this.points = dna(worldObjectCount * 5);
    this.filteredPointsBuffer = dna(worldObjectCount * 5);
  }

  static withProps(props: WorldProps) {
    const instance = new World();
    instance.applyProps(props);
    return instance;
  }

  applyProps(props: WorldProps) {
    if (
      typeof props.width !== 'undefined' &&
      typeof props.height !== 'undefined' &&
      (props.width !== this._width || props.height !== this._height)
    ) {
      this.resize(props.width, props.height);
    }
    if (props.viewingDirection !== this.viewingDirection) {
      this.viewingDirection = props.viewingDirection;
      this.triggerRepaint();
    }
  }

  propagateTouchEvent(eventName: string, e: TouchEvent, touchTargets: Array<{ x: number; y: number }>, comparison?: ComparisonController, scaleFactor = 1) {
    // if (this.activatedEvents.indexOf(eventName) === -1) return [];

    const targets = [];
    for (const touch of touchTargets) {
      if (Number.isFinite(touch.x) && Number.isFinite(touch.y)) {
        const point = DnaFactory.singleBox(1, 1, touch.x, touch.y);
        targets.push(this.getObjectsAt(point, true, false, comparison, scaleFactor).reverse());
      }
    }

    this.emitDebug({
      type: 'touch',
      at: performance.now(),
      event: eventName,
      touches: touchTargets.length,
    });

    return targets.map((target) =>
      this.propagateEvent(eventName, e, target, {
        bubbles: true,
        cancelable: true,
      })
    );
  }

  propagatePointerEvent<Name extends keyof SupportedEvents>(
    eventName: Name,
    e: any,
    x: number,
    y: number,
    opts: { bubbles?: boolean; cancelable?: boolean; comparison?: ComparisonController; scaleFactor?: number } = {}
  ) {
    // @todo re-add activated events, but smarter.
    // if (this.activatedEvents.indexOf(eventName) === -1) return [];
    const point = DnaFactory.singleBox(1, 1, x, y);
    const worldObjects = this.getObjectsAt(point, true, false, opts.comparison, opts.scaleFactor).reverse();

    // Here there is more we can handle.
    // - When a move move event is detected:
    //    - Handle mouse enter / leave
    //    - Handle drag / drag start / drag end / drag-over
    // - When a mouse leave
    //    - Reset mouse over items
    // - When a mouse down event is detected:
    //    - Store click / clickStart / drag items

    const result = this.propagateEvent(eventName, e, worldObjects, opts);
    this.emitDebug({
      type: 'pointer',
      at: performance.now(),
      event: eventName,
      x,
      y,
      targets: result.length,
    });

    return result;
  }

  _propagateEventTargets: any[] = [];
  propagateEvent(
    eventName: string,
    e: any,
    worldObjects: [WorldObject, SpacialContent[]][],
    { bubbles = false, cancelable = false }: { bubbles?: boolean; cancelable?: boolean } = {}
  ) {
    // @todo re-add activated events, but smarter.
    // if (this.activatedEvents.indexOf(eventName) === -1) return [];
    // Modify event if we need to.
    e.atlasTarget = this;

    // Store the stack of targets.
    this._propagateEventTargets.length = 1;
    this._propagateEventTargets[0] = this;

    // Set up a stop propagation
    let stopped = false;
    e.stopPropagation = () => {
      stopped = true;
    };

    const woLen = worldObjects.length;
    for (let w = woLen - 1; w >= 0; w--) {
      // @todo unsure why this was here.
      // if (w === 1) break;
      this._propagateEventTargets.unshift(worldObjects[w][0]);
      const len = worldObjects[w][1].length;
      if (len) {
        for (let i = 0; i < len; i++) {
          this._propagateEventTargets.unshift(worldObjects[w][1][i]);
        }
      }
    }

    const len = this._propagateEventTargets.length;
    let didFire = false;
    for (let i = 0; i < len; i++) {
      e.atlasTarget = this._propagateEventTargets[i];
      e.atlasWorld = this;
      didFire = this._propagateEventTargets[i].dispatchEvent(eventName as any, e) || didFire;
      if (stopped) break;
    }

    if (didFire) {
      this.triggerRepaint();
    }
    return this._propagateEventTargets;
  }

  appendChild(item: WorldObject) {
    const existing = this.objectSlots.get(item);
    if (existing === undefined) {
      this.renderOrder.push(this.appendWorldObject(item) / 5);
      return;
    }
    const orderIndex = this.renderOrder.indexOf(existing);
    if (orderIndex !== -1) this.renderOrder.splice(orderIndex, 1);
    this.renderOrder.push(existing);
    this.triggerRepaint();
  }

  removeChild(item: WorldObject) {
    // v3 allowed a descriptor with a matching id. Reparenting remains identity-only.
    const child = this.objectSlots.has(item)
      ? item
      : item.id && this.objects.find((obj) => obj?.id === item.id);
    if (child) this.detachWorldObject(child, true);
  }

  /** Detach without disposing when reparenting between scene nodes. */
  detachWorldObject(item: WorldObject, dispose = false) {
    const index = this.objectSlots.get(item);
    if (index === undefined) return;

    // A removed object must no longer alias a slot that can be reused.
    item.points = dna(item.points);
    if (dispose) item.dispose();
    item.__world = undefined;
    this.objectSlots.delete(item);
    this.objects[index] = null;
    this.freeSlots.push(index);
    this.renderOrder = this.renderOrder.filter((t) => t !== index);
    this.points[index * 5] = 0;
    for (const zone of this.zones) {
      const zoneIndex = zone.objects.indexOf(item);
      if (zoneIndex !== -1) {
        zone.objects.splice(zoneIndex, 1);
        zone.recalculateBounds();
      }
    }
    this.triggerRepaint();
    this.needsRecalculate = true;
  }

  insertBefore(item: WorldObject, before: WorldObject) {
    const anchor = this.objectSlots.get(before);
    if (anchor === undefined || item === before) return;
    const existing = this.objectSlots.get(item);
    const slot = existing === undefined ? this.appendWorldObject(item) / 5 : existing;
    const oldOrder = this.renderOrder.indexOf(slot);
    if (oldOrder !== -1) this.renderOrder.splice(oldOrder, 1);
    const anchorOrder = this.renderOrder.indexOf(anchor);
    if (anchorOrder === -1) return;
    this.renderOrder.splice(anchorOrder, 0, slot);
    this.triggerRepaint();
  }

  hideInstance() {
    // not yet implemented.
    // console.warn('hideInstance: Not yet implemented');
  }

  asWorldObject(): WorldObject | null {
    // @todo.
    return null;
  }

  addZone(zone: ZoneInterface) {
    this.zones.push(zone);
  }

  removeZone(zone: ZoneInterface) {
    const index = this.zones.indexOf(zone);
    if (index === -1) {
      return;
    }
    this.zones.splice(index, 1);
    if (typeof this.selectedZone === 'undefined') {
      return;
    }
    if (this.selectedZone === index) {
      this.selectedZone = undefined;
      this.trigger('zone-changed');
      return;
    }
    if (this.selectedZone > index) {
      this.selectedZone -= 1;
    }
  }

  getZoneById(id: string): ZoneInterface | undefined {
    for (const zone of this.zones) {
      if (zone.id === id) {
        return zone;
      }
    }
    return undefined;
  }

  hasZone(id: string): boolean {
    return typeof this.getZoneById(id) !== 'undefined';
  }

  selectZone(id: string | number) {
    if (typeof id === 'string') {
      const zone = this.getZoneById(id);
      if (zone) {
        this.selectedZone = this.zones.indexOf(zone);
        this.zoneVisibilityFade = {
          zoneId: zone.id,
          startedAt: performance.now(),
        };
        this.trigger('zone-changed');
      }
    } else {
      if (this.zones[id]) {
        this.selectedZone = id;
        this.zoneVisibilityFade = {
          zoneId: this.zones[id].id,
          startedAt: performance.now(),
        };
        this.trigger('zone-changed');
      }
    }
  }

  deselectZone() {
    this.selectedZone = undefined;
    this.zoneVisibilityFade = undefined;
    this.trigger('zone-changed');
  }

  getActiveZone(): ZoneInterface | undefined {
    if (typeof this.selectedZone !== 'undefined') {
      return this.zones[this.selectedZone];
    }
    return undefined;
  }

  hasActiveZone(): boolean {
    return typeof this.selectedZone !== 'undefined';
  }

  private checkResizeInternalBuffer(requiredSlots: number) {
    if (this.points.length >= requiredSlots * 5) return;
    const points = dna(Math.max(requiredSlots * 5, this.points.length * 2, 5));
    points.set(this.points);
    this.points = points;
    for (let i = 0; i < this.objects.length; i++) {
      const object = this.objects[i];
      if (object) object.points = points.subarray(i * 5, i * 5 + 5);
    }
    this.filteredPointsBuffer = dna(points.length);
  }

  appendWorldObject(object: WorldObject) {
    const existing = this.objectSlots.get(object);
    if (existing !== undefined) return existing * 5;
    object.__world?.detachWorldObject(object);
    const owner = object.__owner.value;
    if (owner) {
      if (owner.isContainer) {
        owner.removeChild(object as any);
      } else {
        const oldIndex = owner.layers.indexOf(object as any);
        if (oldIndex !== -1) owner.layers.splice(oldIndex, 1);
        owner.invalidateLayerSelection();
        object.__owner.value = undefined;
      }
    }
    const slot = this.freeSlots.pop() ?? this.objects.length;
    this.checkResizeInternalBuffer(slot + 1);
    const pointValues = object.points;
    object.points = this.points.subarray(slot * 5, slot * 5 + 5);
    object.points.set(pointValues);
    this.objects[slot] = object;
    object.__world = this;
    this.objectSlots.set(object, slot);
    this.needsRecalculate = true;
    this.triggerRepaint();
    return slot * 5;
  }

  recalculateWorldSize() {
    let didChange = false;
    if (this.needsRecalculate) {
      let newWidth = 0;
      let newHeight = 0;
      const len = this.renderOrder.length;
      for (let _index = 0; _index < len; _index++) {
        const index = this.renderOrder[_index];
        const object = this.objects[index];
        if (object) {
          newWidth = Math.max(newWidth, this.points[index * 5 + 3]);
          newHeight = Math.max(newHeight, this.points[index * 5 + 4]);
        }
      }
      if (newWidth !== this._width) {
        this._width = newWidth;
        didChange = true;
      }
      if (newHeight !== this._height) {
        this._height = newHeight;
        didChange = true;
      }
      if (didChange) {
        this.trigger('recalculate-world-size', {
          width: newWidth,
          height: newHeight,
        });
      }
      this.needsRecalculate = false;
    }
    return didChange;
  }

  /**
   * @deprecated
   */
  addObjectAt(object: AbstractObject, target: WorldTarget): WorldObject {
    // @todo make target optional, default layout management
    //   to be applied that will simply line up all of the
    //   images in a row. The target is mainly to be used
    //   by a builder. Also support adding a world object
    //   here, which is itself an abstract object.

    if (target.width && !target.height) {
      target.height = (target.width / object.width) * object.height;
    } else if (target.height && !target.width) {
      target.width = (target.height / object.height) * object.width;
    }
    if (!target || !target.width || !target.height) {
      target.width = object.width;
      target.height = object.height;
    }

    const { width, x, y } = target;

    const scaleFactor = width / object.width;

    const worldObject = new WorldObject(object);
    const index = this.appendWorldObject(worldObject) / 5;
    this.renderOrder.push(index);
    this.scaleWorldObject(index, scaleFactor);
    this.translateWorldObject(index, x, y);

    return worldObject;
  }

  scaleWorldObject(index: number, factor: number) {
    mutate(
      this.points.subarray(index * 5, index * 5 + 5),
      scaleAtOrigin(factor, this.points[index * 5 + 1], this.points[index * 5 + 2])
    );
    const obj = this.objects[index];
    if (obj) {
      obj.atScale(factor);
      this.triggerRepaint();
    }
  }

  translateWorldObject(index: number, x: number, y: number) {
    mutate(this.points.subarray(index * 5, index * 5 + 5), translate(x, y));
    const obj = this.objects[index];
    if (obj) {
      obj.translate(x, y);
      this.triggerRepaint();
    }
  }

  resize(width: number, height: number) {
    this._width = width;
    this._height = height;

    this.aspectRatio = width / height;

    // @todo what happens when projections are out of bounds?
    // @todo what happens when objects are out of bounds?
    this.triggerRepaint();

    return this;
  }

  getObjects() {
    return this.objects;
  }

  getPoints() {
    return this.points;
  }

  getPointsFromViewer(target: Viewer, aggregate?: Strand) {
    const targetPoints = DnaFactory.singleBox(target.width, target.height, target.x, target.y);
    return this.getPointsAt(targetPoints, aggregate, target.scale);
  }

  addLayoutSubscriber(subscription: (type: string, data: unknown) => void) {
    let active = true;
    // A duplicate registration needs its own identity to preserve dispatch order.
    const listener = this.subscriptions.includes(subscription) ? subscription.bind(null) : subscription;
    this.subscriptions.push(listener);

    return () => {
      if (!active) return;
      active = false;
      const index = this.subscriptions.indexOf(listener);
      if (index !== -1) this.subscriptions.splice(index, 1);
    };
  }

  /** Let rotated objects perform their own culling: their rendered bounds can extend beyond their raw bounds. */
  private forceIncludeRotatedObjects(filteredPoints: Strand) {
    const len = this.objects.length;
    for (let index = 0; index < len; index++) {
      const object = this.objects[index];
      if (!object || object.type !== 'world-object') {
        continue;
      }
      if ((object as WorldObject).selectionRotation()) {
        filteredPoints[index * 5] = 1;
      }
    }
  }

  getScheduledUpdates(target: Strand, scaleFactor: number): Array<() => void | Promise<void>> {
    const filteredPoints = hidePointsOutsideRegion(this.points, target, this.filteredPointsBuffer);
    this.forceIncludeRotatedObjects(filteredPoints);
    const len = this.objects.length;
    this._updatedList = [];

    for (let index = 0; index < len; index++) {
      if (filteredPoints[index * 5] !== 0) {
        if (!this.objects[index]) continue;
        this._updatedList.push(...(this.objects[index] as WorldObject).getScheduledUpdates(target, scaleFactor));
      }
    }
    return this._updatedList;
  }

  private isZoneOutsideVisibilityFading(zone: ZoneInterface): boolean {
    return !!(
      this.zoneVisibilityFade &&
      this.zoneVisibilityFade.zoneId === zone.id &&
      performance.now() - this.zoneVisibilityFade.startedAt < this.zoneVisibilityFadeDurationMs
    );
  }

  private getZoneOutsideVisibility(zone: ZoneInterface): number {
    const dimmedOpacity = this.zoneOutsideOpacity;
    if (!this.zoneVisibilityFade || this.zoneVisibilityFade.zoneId !== zone.id) {
      return dimmedOpacity;
    }
    const elapsed = performance.now() - this.zoneVisibilityFade.startedAt;
    if (elapsed >= this.zoneVisibilityFadeDurationMs) {
      return dimmedOpacity;
    }
    const progress = Math.max(0, Math.min(1, elapsed / this.zoneVisibilityFadeDurationMs));
    return 1 - progress * (1 - dimmedOpacity);
  }

  getObjectsAt(target: Strand, all = false, includeZoneFade = false, comparison?: ComparisonController, scaleFactor = 1): Array<[WorldObject, Paintable[]]> {
    const zone = this.getActiveZone();
    const includeOutsideObjects = zone && includeZoneFade ? this.getZoneOutsideVisibility(zone) > 0 : false;
    const filteredPoints = hidePointsOutsideRegion(this.points, target, this.filteredPointsBuffer);
    this.forceIncludeRotatedObjects(filteredPoints);

    const len = this.renderOrder.length;
    const objects: Array<[WorldObject, Paintable[]]> = [];

    for (let _index = 0; _index < len; _index++) {
      const index = this.renderOrder[_index];
      if (filteredPoints[index * 5] !== 0) {
        const object = this.objects[index];
        if (!object) continue;
        const inZone = !zone || zone.objects.indexOf(object) !== -1 || !!comparison?.includes(object, this);
        if (!inZone && !includeOutsideObjects) {
          continue;
        }
        if (all && comparison && !comparison.accepts(object, this, target[1], target[2])) continue;
        if (all && object.containsPoint && !object.containsPoint(target[1], target[2])) continue;
        if (object.type !== 'world-object') {
          objects.push([object, [object]] as any);
          continue;
        }
        if (all) {
          objects.push([object, object.getObjectsAt(target, all, scaleFactor).filter(paint => !comparison || comparison.accepts(paint.__owner.value || object, this, target[1], target[2]))]);
        } else {
          objects.push([object, this.emptyPaintables]);
        }
      }
    }

    return objects;
  }

  getPointsAt(target: Strand, aggregate?: Strand, scaleFactor = 1, selectionTarget: Strand = target, options?: PaintSelectionOptions): Paint[] {
    const zone = this.getActiveZone();
    const outsideVisibility = zone ? this.getZoneOutsideVisibility(zone) : 0;
    const objects = this.getObjectsAt(selectionTarget, false, true, options?.comparison?.controller);
    const translation = compose(scale(scaleFactor), translate(-target[1], -target[2]), this.translationBuffer);
    const transformer = aggregate ? compose(aggregate, translation, this.aggregateBuffer) : translation;
    const len = objects.length;

    const layers: Paint[] = [];
    for (let index = 0; index < len; index++) {
      if (objects[index]) {
        const worldObject = objects[index][0];
        const paints = worldObject.getAllPointsAt(selectionTarget, transformer, scaleFactor, options);
        const inZone = !zone || zone.objects.indexOf(worldObject) !== -1 || !!options?.comparison?.controller.includes(worldObject, this);
        const zoneVisibilityAlpha = inZone ? 1 : outsideVisibility;
        for (let i = 0; i < paints.length; i++) {
          (paints[i][0] as any).__zoneVisibilityAlpha = zoneVisibilityAlpha;
        }
        if (options?.comparison) {
          const { controller, width, height } = options.comparison;
          layers.push(...paints.map(paint => [paint[0], paint[1], paint[2], { ...paint[3], ...controller.layerContext(paint[0].__owner.value || worldObject, this, width, height) }] as Paint));
        } else layers.push(...paints);
      }
    }
    if (zone && this.isZoneOutsideVisibilityFading(zone)) {
      this.triggerRepaint();
    }
    return layers;
  }

  _alreadyFlushed: any = [];
  flushSubscriptions() {
    if (this.triggerQueue.length) {
      this._alreadyFlushed = [];
      const queueLen = this.triggerQueue.length;
      for (let x = 0; x < queueLen; x++) {
        if (this._alreadyFlushed.indexOf(this.triggerQueue[x][0]) !== -1) {
          continue;
        }
        if (typeof this.triggerQueue[x][1] === 'undefined') {
          this._alreadyFlushed.push(this.triggerQueue[x][0]);
        }
        // A listener can unsubscribe itself or register another listener during delivery.
        const [type, data] = this.triggerQueue[x];
        for (const listener of this.subscriptions.slice()) listener(type, data);
      }
      this.triggerQueue = [];
    }
  }

  addWakeupSubscriber(callback: () => void) {
    this.wakeupSubscribers.add(callback);
    return () => { this.wakeupSubscribers.delete(callback); };
  }

  trigger<T>(type: string, data?: T) {
    this.emitDebug({
      type: 'trigger',
      at: performance.now(),
      event: type,
      data,
    });
    this.triggerQueue.push([type, data]);
    for (const callback of this.wakeupSubscribers) callback();
  }

  triggerEventActivation() {
    this.trigger('event-activation');
  }

  /** Coalesce repaint notifications while applying a synchronous group of scene edits. */
  batch<T>(callback: () => T): T {
    this.batchDepth++;
    try {
      return callback();
    } finally {
      this.batchDepth--;
      if (!this.batchDepth && this.batchNeedsRepaint) {
        this.batchNeedsRepaint = false;
        this.trigger('repaint');
      }
    }
  }

  triggerRepaint() {
    if (this.batchDepth) {
      this.batchNeedsRepaint = true;
      return;
    }
    this.trigger('repaint');
  }

  gotoRegion(data: {
    x: number;
    y: number;
    height: number;
    width: number;
    padding?: number;
    paddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number };
    nudge?: boolean;
    immediate?: boolean;
  }) {
    this.trigger('goto-region', data);
  }

  goHome(immediate = false, paddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number }) {
    this.trigger('go-home', {
      immediate,
      paddingPx,
    });
  }

  zoomTo(factor: number, point?: { x: number; y: number }, stream?: boolean) {
    this.trigger('zoom-to', {
      point,
      factor,
      stream,
    });
  }

  zoomIn(point?: { x: number; y: number }) {
    this.trigger('zoom-to', {
      point,
      factor: 0.5,
    });
  }

  zoomOut(point?: { x: number; y: number }) {
    this.trigger('zoom-to', {
      point,
      factor: 2,
    });
  }

  /** Animate view rotation by a relative angle; defaults to a clockwise quarter turn. */
  rotateBy(degrees = 90, point?: { x: number; y: number }, immediate = false) {
    this.trigger('rotate-by', { degrees, point, immediate });
  }

  constraintBounds(immediate?: boolean) {
    this.trigger('constrain-bounds', { immediate });
  }

  hasPendingAnimation() {
    return !!(
      this.zoneVisibilityFade &&
      performance.now() - this.zoneVisibilityFade.startedAt < this.zoneVisibilityFadeDurationMs
    );
  }

  addDebugSubscriber(callback: (event: WorldDebugEvent) => void) {
    this.debugSubscribers.add(callback);
    return () => {
      this.removeDebugSubscriber(callback);
    };
  }

  removeDebugSubscriber(callback: (event: WorldDebugEvent) => void) {
    this.debugSubscribers.delete(callback);
  }

  private emitDebug(event: WorldDebugEvent) {
    if (this.debugSubscribers.size === 0) {
      return;
    }
    for (const callback of this.debugSubscribers) {
      callback(event);
    }
  }
}
