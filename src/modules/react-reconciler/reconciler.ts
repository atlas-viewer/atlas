import React, { version } from 'react';
import Reconciler_ from 'react-reconciler';
import type { AtlasObjectModel } from '../../aom';
import { supportedEventAttributes, supportedEventMap } from '../../events';
import { BaseObject } from '../../objects/base-object';
import { Box } from '../../objects/box';
import { Geometry } from '../../objects/geometry';
import { TextLabelObject } from '../../objects/text-label';
import { Text } from '../../objects/text';
import { Runtime } from '../../renderer/runtime';
import { CompositeResource } from '../../spacial-content/composite-resource';
import { ImageTexture } from '../../spacial-content/image-texture';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { World } from '../../world';
import { AtlasContainer } from '../../world-objects/container';
import { WorldObject } from '../../world-objects/world-object';
import { Zone } from '../../world-objects/zone';
import { now } from './utility/now';

declare const process: { env: { NODE_ENV?: string } };

interface ComparisonHostLike {
  readonly __isComparisonHost: true;
  readonly controller: any;
  applyProps(props: any): void;
  attach(): void;
  unmount(): void;
  hide(hidden: boolean): void;
}

function isComparisonHost(value: unknown): value is ComparisonHostLike {
  return Boolean(value && typeof value === 'object' && (value as any).__isComparisonHost === true);
}

export type AtlasElementFactory = (props: any, runtime: Runtime) => any;
const customElementFactories = new Map<string, AtlasElementFactory>();

export function registerAtlasElement(type: string, factory: AtlasElementFactory) {
  customElementFactories.set(type, factory);
}

const Reconciler: typeof Reconciler_ | null =
  typeof Reconciler_ === 'function'
    ? Reconciler_
    : typeof (Reconciler_ as any)?.default === 'function'
    ? (Reconciler_ as { default: typeof Reconciler_ }).default
    : null;

// From react-reconciler/constants;
// import { ContinuousEventPriority, DiscreteEventPriority, DefaultEventPriority } from 'react-reconciler/constants'
const ConcurrentRoot = 1;
const ContinuousEventPriority = 8;
const DefaultEventPriority = 32;
const DiscreteEventPriority = 2;
const IdleEventPriority = 268435456;
const LegacyRoot = 0;
const NoEventPriority = 0;

type ZoneHostProps = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  margin?: number;
};

class ZoneHostInstance implements AtlasObjectModel<ZoneHostProps, any> {
  world: World;
  zone: Zone;
  private isRegistered = false;
  private directWorldObjects: WorldObject[] = [];

  constructor(world: World) {
    this.world = world;
    this.zone = new Zone({ id: '' });
  }

  applyProps(props: ZoneHostProps): void {
    this.zone.applyProps({
      id: props.id,
      x: props.x,
      y: props.y,
      width: props.width,
      height: props.height,
      margin: props.margin ?? 0,
    });
  }

  appendChild(item: unknown): void {
    if (!(item instanceof WorldObject)) {
      return;
    }
    this.registerDirectWorldObject(item);
    this.world.appendChild(item);
  }

  removeChild(item: unknown): void {
    if (!(item instanceof WorldObject)) {
      return;
    }
    this.unregisterDirectWorldObject(item);
    this.world.removeChild(item);
  }

  insertBefore(item: unknown, before: unknown): void {
    if (!(item instanceof WorldObject)) {
      return;
    }
    this.registerDirectWorldObject(item);
    if (before instanceof WorldObject) {
      this.world.insertBefore(item, before);
      return;
    }
    this.world.appendChild(item);
  }

  hideInstance(): void {
    // no-op
  }

  attachToWorld(world: World) {
    if (this.world !== world) {
      if (this.isRegistered) {
        this.world.removeZone(this.zone);
        this.isRegistered = false;
      }
      // Children are assembled before the surrounding <world> is attached.
      // Move their scene membership along with the zone, not just its bounds.
      for (const item of this.directWorldObjects) this.world.removeChild(item);
      this.world = world;
      for (const item of this.directWorldObjects) this.world.appendChild(item);
    }
    if (!this.isRegistered) {
      this.world.addZone(this.zone);
      this.isRegistered = true;
    }
  }

  unmount() {
    if (this.isRegistered) {
      this.world.removeZone(this.zone);
      this.isRegistered = false;
    }
    for (const item of this.directWorldObjects) this.world.removeChild(item);
    this.directWorldObjects = [];
  }

  private registerDirectWorldObject(item: WorldObject) {
    if (this.directWorldObjects.indexOf(item) === -1) {
      this.directWorldObjects.push(item);
    }
    this.zone.addObject(item);
  }

  private unregisterDirectWorldObject(item: WorldObject) {
    this.directWorldObjects = this.directWorldObjects.filter((zoneObject) => zoneObject !== item);
    this.zone.removeObject(item);
  }
}

function appendChild(parent: AtlasObjectModel<any, any>, child: any) {
  if (isComparisonHost(child)) {
    if (!(parent instanceof World)) throw new Error('Comparison must be a direct child of world/root');
    return;
  }
  if (parent instanceof World && child instanceof ZoneHostInstance) {
    child.attachToWorld(parent);
    return;
  }
  if (parent instanceof ZoneHostInstance) {
    parent.appendChild(child);
    return;
  }
  if (parent && parent.appendChild && child) {
    parent.appendChild(child);
  }
}

function removeChild(parent: AtlasObjectModel<any, any>, child: any) {
  if (isComparisonHost(child)) { child.unmount(); return; }
  if (parent instanceof World && child instanceof ZoneHostInstance) {
    child.unmount();
    return;
  }
  if (parent instanceof ZoneHostInstance) {
    parent.removeChild(child);
    return;
  }
  if (parent && parent.removeChild && child) {
    parent.removeChild(child);
    // Container removal also supports imperative reparenting. React has deleted this subtree.
    if (parent instanceof AtlasContainer) child.dispose?.();
  }
}

function removeChildFromContainer(parent: Runtime, child: any) {
  if (child instanceof World) {
    parent.comparison?.destroy();
    for (const zone of [...child.zones]) child.removeZone(zone);
    for (const object of child.getObjects()) {
      if (object) child.removeChild(object);
    }
    return;
  }
  if (isComparisonHost(child)) { child.unmount(); return; }
  if (child instanceof ZoneHostInstance) {
    child.unmount();
    return;
  }
  return removeChild(parent.world, child);
}
function insertInContainerBefore(
  container: Runtime,
  child: AtlasObjectModel<any, any>,
  beforeChild: AtlasObjectModel<any, any>
) {
  if (isComparisonHost(child)) return;
  if (child instanceof ZoneHostInstance) {
    child.attachToWorld(container.world);
    return;
  }
  return insertBefore(container.world, child, beforeChild);
}

function insertBefore(parent: Runtime | AtlasObjectModel<any, any>, child: any, before: any) {
  if (isComparisonHost(child)) {
    if (!(parent instanceof Runtime) && !(parent instanceof World)) throw new Error('Comparison must be a direct child of world/root');
    return;
  }
  if (parent && parent instanceof Runtime) {
    parent = parent.world;
  }
  if (parent instanceof World && child instanceof ZoneHostInstance) {
    return;
  }
  if (parent instanceof ZoneHostInstance) {
    parent.insertBefore(child, before);
    return;
  }
  if (parent && parent.insertBefore) {
    parent.insertBefore(child, before);
  }
}

export function applyProps(instance: any, oldProps: any, newProps: any) {
  if (!newProps) {
    return;
  }
  if (instance.applyProps) {
    instance.applyProps(newProps);
  }

  if (instance instanceof BaseObject) {
    for (const ev of supportedEventAttributes) {
      const event = ev.slice(2).toLowerCase();
      if (newProps[ev] !== oldProps[ev]) {
        if (oldProps[ev]) {
          instance.removeEventListener(event as any, oldProps[ev]);
        }
        if (newProps[ev]) {
          instance.addEventListener(event as any, newProps[ev]);
        }
      }
    }
  }
}

export function activateEvents(world: World, props: any) {
  const keys = Object.keys(props);
  let didActivate = false;
  for (const key of keys) {
    if (supportedEventAttributes.indexOf(key as any) !== -1) {
      const ev = (supportedEventMap as any)[key];
      if (ev) {
        if (world.activatedEvents.indexOf(ev) !== -1) continue;
        didActivate = true;
        world.activatedEvents.push(ev);
      }
    }
  }
  if (didActivate) {
    world.triggerEventActivation();
  }
}

const roots = new Map<any, any>();
const emptyObject = {};

function getOwningWorld(instance: BaseObject<any, any>): World | undefined {
  if (instance instanceof World) return instance;
  let owner = instance instanceof WorldObject ? instance : instance.__owner.value;
  while (owner?.__owner.value) owner = owner.__owner.value;
  return owner?.__world;
}

function createInstance(
  type: string,
  { args = [], ...props }: any,
  runtime: Runtime,
  hostContext?: any,
  internalInstanceHandle?: Reconciler_.Fiber
) {
  if (!(runtime instanceof Runtime) && internalInstanceHandle) {
    const fn = (node: Reconciler_.Fiber): Runtime => {
      if (!node.return) return node.stateNode && node.stateNode.containerInfo;
      else return fn(node.return);
    };
    runtime = fn(internalInstanceHandle);
  }

  let instance: BaseObject<any, any> | ZoneHostInstance | ComparisonHostLike;
  let world: World = runtime.world;
  switch (type) {
    case 'world':
      instance = World.withProps({
        width: props.width,
        height: props.height,
        viewingDirection: 'left-to-right',
      });
      (instance as World).activatedEvents = world.activatedEvents;
      (instance as World).eventHandlers = world.eventHandlers;
      (instance as World).subscriptions = world.subscriptions;
      (instance as World).triggerEventActivation();
      world = instance as World;
      break;
    case 'box':
      instance = new Box();
      break;
    case 'text-label':
      instance = new TextLabelObject();
      break;
    case 'shape':
      instance = new Geometry();
      break;
    case 'worldObject':
    case 'world-object':
      instance = new WorldObject();
      break;
    case 'container':
      instance = new AtlasContainer();
      break;
    case 'zone':
      instance = new ZoneHostInstance(world);
      break;
    case 'worldImage':
    case 'world-image':
      instance = new SingleImage();
      break;
    case 'texture':
      instance = new ImageTexture();
      break;
    case 'compositeImage':
    case 'composite-image':
      // @todo switch to applyProps
      instance = new CompositeResource({
        id: props.id,
        width: props.width,
        height: props.height,
        images: props.images ?? [],
        renderOptions: props.renderOptions,
      });
      break;
    case 'tiledImage':
    case 'tiled-image':
      instance = TiledImage.fromTile(
        props.uri,
        props.display,
        props.tile,
        props.scaleFactor,
        undefined,
        props.format,
        props.useFloorCalc,
        props.version3
      );
      break;
    case 'paragraph':
      instance = new Text();
      (instance as Text).text = props.children;
      break;
    default: {
      const customFactory = customElementFactories.get(type);
      if (customFactory) {
        instance = customFactory(props, runtime);
        break;
      }
      // throw new Error(`Element <${type} /> not found`);
      return;
    }
  }

  activateEvents(world, props);
  applyProps(instance as any, {}, props);

  return instance;
}

function appendChildToContainer(runtime: Runtime, world: any) {
  if (world instanceof World) {
    runtime.world = world;
  } else if (isComparisonHost(world)) {
    // Comparison attaches in commitMount, after the full scene is committed.
  } else if (world instanceof ZoneHostInstance) {
    world.attachToWorld(runtime.world);
  } else if (world instanceof WorldObject) {
    runtime.world.appendChild(world);
  } else if (world) {
    throw new Error('Invalid root');
  }
}

let currentUpdatePriority = NoEventPriority;

const reconciler = Reconciler
  ? Reconciler<
      any,
      any,
      Runtime,
      unknown, // Instance,
      unknown, // TextInstance,
      unknown, // SuspenseInstance,
      unknown, // HydratableInstance,
      unknown, // PublicInstance,
      unknown, // HostContext,
      unknown, // UpdatePayload,
      unknown, // _ChildSet,
      unknown, // TimeoutHandle,
      unknown // NoTimeout
    >({
      unstable_now: now,
      now,
      createInstance,
      removeChild,
      appendChild,
      appendInitialChild: appendChild,
      insertBefore: insertBefore,
      warnsIfNotActing: true,
      supportsMutation: true,
      isPrimaryRenderer: false,
      // @ts-expect-error
      scheduleTimeout: typeof setTimeout !== 'undefined' ? setTimeout : undefined,
      // @ts-expect-error
      cancelTimeout: typeof clearTimeout !== 'undefined' ? clearTimeout : undefined,
      setTimeout: typeof setTimeout !== 'undefined' ? setTimeout : undefined,
      clearTimeout: typeof clearTimeout !== 'undefined' ? clearTimeout : undefined,
      noTimeout: -1,
      appendChildToContainer,
      removeChildFromContainer: removeChildFromContainer,
      createTextInstance() {
        // no-op
      },
      insertInContainerBefore: insertInContainerBefore,
      prepareUpdate(instance: any, type: any, oldProps: any, newProps: any, runtime: Runtime) {
        activateEvents(runtime.world, newProps);
        return newProps;
      },
      commitUpdate(
        instance: any,
        payloadOrType: any,
        typeOrPreviousProps: any,
        previousOrNextProps: any,
        nextProps?: any
      ) {
        const isReact19 = typeof payloadOrType === 'string';
        const previousProps = isReact19 ? typeOrPreviousProps : previousOrNextProps;
        const props = isReact19 ? previousOrNextProps : nextProps;
        if (!instance || !props) return;
        const world = instance instanceof BaseObject ? getOwningWorld(instance) : undefined;
        if (world) activateEvents(world, props);

        const owner = instance.__owner?.value;
        if (owner instanceof AtlasContainer && !(instance instanceof AtlasContainer)) {
          owner.batch(() => applyProps(instance, previousProps, props));
        } else {
          applyProps(instance, previousProps, props);
        }
      },

      finalizeInitialChildren(instance: any) {
        // https://github.com/facebook/react/issues/20271
        // Returning true will trigger commitMount
        return isComparisonHost(instance) || instance?.__handlers;
      },
      commitMount(instance: any) {
        if (isComparisonHost(instance)) instance.attach();
      },
      getChildHostContext() {
        return emptyObject;
      },
      getRootHostContext() {
        return emptyObject;
      },
      prepareForCommit(runtime) {
        runtime.isCommitting = true;
        return null;
      },
      preparePortalMount() {
        // no-op
      },
      hideInstance(instance: BaseObject | ComparisonHostLike) {
        if (isComparisonHost(instance)) { instance.hide(true); return; }
        if (instance && instance.points) {
          instance.points[0] = 0;
        }
        // @todo these are called when a component is suspended
      },
      unhideInstance(instance: BaseObject | ComparisonHostLike, props: any) {
        if (isComparisonHost(instance)) { instance.hide(false); return; }
        if (instance && instance.points) {
          instance.points[0] = 1;
        }
        // @todo these are called when a component is suspended
      },
      getPublicInstance(instance: BaseObject | ComparisonHostLike) {
        return isComparisonHost(instance) ? instance.controller : instance;
      },
      hideTextInstance() {
        throw new Error(
          'Text is not allowed in the react-three-fibre tree. You may have extraneous whitespace between components.'
        );
      },
      resetAfterCommit(runtime) {
        runtime.isCommitting = false;
        runtime.pendingUpdate = true;
        if (runtime.world) {
          if (runtime.world.needsRecalculate) {
            runtime.world.recalculateWorldSize();
            runtime.world.triggerRepaint();
          }
        }
      },
      shouldSetTextContent() {
        return false;
      },
      clearContainer(runtime: Runtime) {
        runtime.comparison?.destroy();
        return false;
      },

      // 0.29.0 and later
      supportsHydration: false,
      supportsPersistence: false,

      detachDeletedInstance(node) {
        // no-op?
      },

      afterActiveInstanceBlur() {
        // no-op
      },

      beforeActiveInstanceBlur() {
        // no-op
      },

      getCurrentEventPriority() {
        // If in the browser, check `window.event` and maybe do something different.
        return DefaultEventPriority;
      },

      getInstanceFromNode(node) {
        throw new Error('Not implemented');
      },

      getInstanceFromScope(scopeInstance) {
        throw new Error('Not implemented');
        // return nodeToInstanceMap.get(scopeInstance) || null;
      },

      prepareScopeUpdate(scopeInstance, instance) {
        throw new Error('Not implemented');
        // nodeToInstanceMap.set(scopeInstance, instance);
      },

      logRecoverableError() {
        // noop
      },

      requestPostPaintCallback() {
        // noop
      },

      rendererPackageName: '@atlas-viewer/atlas',
      rendererVersion: version,

      // React 19.
      shouldAttemptEagerTransition: () => false,
      trackSchedulerEvent: () => {},
      resolveEventType: () => null,
      resolveEventTimeStamp: () => -1.1,
      maySuspendCommit: () => false,
      preloadInstance: () => true, // true indicates already loaded
      startSuspendingCommit() {},
      suspendInstance() {},
      waitForCommitToBeReady: () => null,
      NotPendingTransition: null,
      setCurrentUpdatePriority(newPriority: number) {
        currentUpdatePriority = newPriority;
      },
      getCurrentUpdatePriority() {
        return currentUpdatePriority;
      },
      resolveUpdatePriority() {
        if (currentUpdatePriority !== NoEventPriority) return currentUpdatePriority;

        switch (typeof window !== 'undefined' && window.event?.type) {
          case 'click':
          case 'contextmenu':
          case 'dblclick':
          case 'pointercancel':
          case 'pointerdown':
          case 'pointerup':
            return DiscreteEventPriority;
          case 'pointermove':
          case 'pointerout':
          case 'pointerover':
          case 'pointerenter':
          case 'pointerleave':
          case 'wheel':
            return ContinuousEventPriority;
          default:
            return DefaultEventPriority;
        }
      },
      resetFormInstance() {},
    })
  : null;

if (reconciler) {
  reconciler.injectIntoDevTools({
    bundleType: process.env.NODE_ENV === 'production' ? 0 : 1,
    rendererPackageName: '@atlas-viewer/atlas',
    version,
  });
}

export function unmountComponentAtNode(runtime: Runtime, callback?: (runtime: any) => void) {
  const root = roots.get(runtime);
  if (root) {
    if (!reconciler) return;
    reconciler.updateContainer(null, root, null, () => {
      roots.delete(runtime);
      if (callback) callback(runtime);
    });
  }
}

export const ReactAtlas = {
  render(whatToRender: any, runtime: any) {
    const root = roots.get(runtime);

    if (!reconciler) return;

    if (root) {
      reconciler.updateContainer(whatToRender, root, null);
    } else {
      const newRoot = reconciler.createContainer(
        runtime,
        0,
        null,
        false,
        null,
        '',
        () => {
          // on recoverable error.
        },
        null
      );

      reconciler.updateContainer(whatToRender, newRoot, null);
      roots.set(runtime, newRoot);
    }
  },
  unmountComponentAtNode(runtime: Runtime, callback?: (runtime: any) => void) {
    unmountComponentAtNode(runtime, callback);
  },
};
