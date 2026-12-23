import type { AtlasPath } from './paths';
import { sceneBounds, type FitTarget } from './core/scene-bounds';
import { createCameraTour, type CameraStop, type CameraTour, type TourOptions } from './camera-tour';
export type { CameraStop, CameraTour, TourOptions, TourPlayback } from './camera-tour';
import type { Runtime, ViewportChangeEvent } from './renderer/runtime';
import { DnaFactory } from './utility/precise-dna';
import { resolveMotion, type CameraMoveOptions } from './camera-motion';
export type { CameraMoveOptions, CameraMotion } from './camera-motion';
import type { Projection } from './types';
import type { WorldObject } from './world-objects/world-object';

/** A point in world units, or in CSS pixels relative to the viewer's top left. */
type Point = { x: number; y: number };

/** Camera operations shared by imperative viewers and React integrations. */
export function createCamera(runtime: Runtime) {
  return cameraFor(() => runtime);
}

export type CameraState = ViewportChangeEvent & {
  /** Magnification relative to the fitted home view. */
  zoom: number;
  /** Native CSS pixels per world unit, expressed as a percentage. */
  zoomPercent: number;
  isHome: boolean;
  flip: boolean;
};

export type CameraDestination = Projection;

export type CameraFitOptions = CameraMoveOptions & NonNullable<Parameters<Runtime['zoomToRegion']>[1]>;

function withOrigin(input?: Point | CameraMoveOptions, options?: CameraMoveOptions): CameraMoveOptions {
  return input && 'x' in input ? { ...options, origin: input } : input ?? options ?? {};
}

export function cameraFor(getRuntime: () => Runtime) {
  let zoomTarget: Runtime['target'] | undefined;
  function interrupt(runtime: Runtime) {
    runtime.panMomentumActive = false;
    runtime.transitionManager.stopTransition({ preserveResume: false });
  }

  function zoom(value: number, absolute: boolean, options: CameraMoveOptions) {
    const runtime = getRuntime();
    if (!Number.isFinite(value) || value <= 0) throw new RangeError('Zoom requires a positive finite factor');
    if (runtime.isDisposed) return Promise.resolve(false);
    const transition = resolveMotion(runtime.motion, 'zoom', options);
    const manager = runtime.transitionManager;
    const pending = manager.getPendingTransition();
    // Repeated relative presses accumulate against the destination, even between frames.
    const fromPos =
      !absolute && transition.duration && !pending.done && pending.to === zoomTarget ? zoomTarget : undefined;
    const factor = absolute ? runtime.getHomeTarget().width / runtime.width / value : 1 / value;
    interrupt(runtime);
    const target = runtime.getZoomedPosition(factor, { origin: options.origin, fromPos });
    if (transition.duration) {
      zoomTarget = target.slice();
      manager.applyTransition(zoomTarget, transition);
    } else {
      runtime.target.set(target);
      runtime.updateControllerPosition();
      runtime.updateNextFrame();
    }
    return manager.whenFinished();
  }

  function pan(runtime: Runtime, center: Point, options?: CameraMoveOptions) {
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) throw new RangeError('Pan requires a finite center');
    if (runtime.isDisposed) return Promise.resolve(false);
    const transition = resolveMotion(runtime.motion, 'pan', options);
    interrupt(runtime);
    const { width, height } = runtime.getViewport();
    const target = DnaFactory.singleBox(width, height, center.x - width / 2, center.y - height / 2);
    const [, bounded] = runtime.constrainBounds(target, { ref: true });
    if (transition.duration) runtime.transitionManager.applyTransition(bounded, transition);
    else {
      runtime.setViewport({ x: bounded[1], y: bounded[2], width, height });
      runtime.updateControllerPosition();
    }
    return runtime.transitionManager.whenFinished();
  }

  function rotate(runtime: Runtime, delta: number, options: CameraMoveOptions) {
    if (!Number.isFinite(delta)) throw new RangeError('Rotation must be finite');
    if (runtime.isDisposed) return Promise.resolve(false);
    const transition = resolveMotion(runtime.motion, 'rotate', options);
    interrupt(runtime);
    if (transition.duration && delta) {
      runtime.transitionManager.rotateBy(delta, options.origin ?? runtime.getViewportCenter(), transition);
    } else {
      runtime.rotateBy(delta, options.origin);
      runtime.updateControllerPosition();
    }
    return runtime.transitionManager.whenFinished();
  }

  const camera = {
    /** Check that an asynchronous target still belongs to this viewer, including nested frames. */
    isMounted(node: WorldObject) {
      const runtime = getRuntime();
      let root = node;
      while (root.__owner.value) root = root.__owner.value;
      return !runtime.isDisposed && root.__world === runtime.world;
    },
    /** Build a reversible track. Creating it leaves the current view untouched. */
    follow(
      path: AtlasPath,
      { width, height = width, ...options }: Omit<TourOptions, 'interpolation'> & { width: number; height?: number }
    ): CameraTour {
      return createCameraTour(
        getRuntime(),
        path.points.map(({ x, y }) => ({ x: x - width / 2, y: y - height / 2, width, height })),
        { ...options, interpolation: 'path' }
      );
    },
    tour<T = unknown>(stops: readonly CameraStop<T>[], options?: TourOptions): CameraTour<T> {
      return createCameraTour(getRuntime(), stops, options);
    },
    /** An independent snapshot, safe to keep across frames. */
    read(): CameraState {
      const runtime = getRuntime();
      const viewport = { ...runtime.getViewport() };
      const scaleFactor = runtime.getScaleFactor();
      return {
        viewport,
        zoom: runtime.getHomeTarget().width / viewport.width,
        zoomPercent: scaleFactor * 100,
        isHome: runtime.isViewportAtHome(),
        center: runtime.getViewportCenter(),
        rotation: runtime.viewRotation,
        flip: runtime.viewFlip,
        scaleFactor,
      };
    },
    /** Return an independent snapshot of the pending transition destination. */
    destination(): CameraDestination | undefined {
      const runtime = getRuntime();
      const pending = runtime.transitionManager.getPendingTransition();
      if (pending.done) return undefined;
      return {
        x: pending.to[1],
        y: pending.to[2],
        width: pending.to[3] - pending.to[1],
        height: pending.to[4] - pending.to[2],
      };
    },
    /** Subscribe to changed rendered views. Returns the unsubscribe function. */
    subscribe(listener: (event: CameraState) => void) {
      return getRuntime().addViewportChangeListener(() => listener(camera.read()));
    },
    /** Whether the viewport matches the current home framing. */
    isHome() {
      return getRuntime().isViewportAtHome();
    },
    /** Set the CSS-pixel inset used by Home and pan constraints without moving the camera. */
    setHomePadding(paddingPx?: Parameters<Runtime['setHomePaddingPx']>[0]) {
      getRuntime().setHomePaddingPx(paddingPx);
    },
    /** Stop motion at the current view. The interrupted command resolves false. */
    stop() {
      const runtime = getRuntime();
      interrupt(runtime);
      return Promise.resolve(!runtime.isDisposed);
    },
    /** Fit the scene, preserving rotation. Duration is in milliseconds. */
    home(options?: CameraMoveOptions) {
      const runtime = getRuntime();
      if (runtime.isDisposed) return Promise.resolve(false);
      const transition = resolveMotion(runtime.motion, 'home', options);
      interrupt(runtime);
      if (transition.duration) runtime.transitionManager.home(transition);
      else runtime.goHome();
      return runtime.transitionManager.whenFinished();
    },
    /** Fit a world region, scene object or clipped local region. A fully clipped local fit resolves false. */
    fit(target: FitTarget, options: CameraFitOptions = {}) {
      const runtime = getRuntime();
      if (
        typeof target !== 'string' &&
        'node' in target &&
        typeof target.node !== 'string' &&
        !camera.isMounted(target.node)
      )
        return Promise.resolve(false);
      const region = sceneBounds(runtime.world, target);
      if (typeof target !== 'string' && 'node' in target && (!region.width || !region.height))
        return Promise.resolve(false);
      if (
        ![region.x, region.y, region.width, region.height].every(Number.isFinite) ||
        region.width <= 0 ||
        region.height <= 0
      )
        throw new RangeError('A region requires finite coordinates and positive dimensions');
      if (runtime.isDisposed) return Promise.resolve(false);
      const transition = resolveMotion(runtime.motion, 'fit', { ...options.transition, ...options });
      runtime.panMomentumActive = false;
      runtime.zoomToRegion(region, { padding: options.padding, transition });
      return runtime.transitionManager.whenFinished();
    },
    /** Magnify by a relative factor (2 doubles the scale) around a world-space point. */
    zoomBy(factor: number, originOrOptions?: Point | CameraMoveOptions, options?: CameraMoveOptions) {
      return zoom(factor, false, withOrigin(originOrOptions, options));
    },
    /** Set magnification relative to the fitted home view. */
    zoomTo(magnification: number, options: CameraMoveOptions = {}) {
      return zoom(magnification, true, options);
    },
    /** Move the viewport by CSS pixels in screen directions, including after rotation. */
    panBy(dx: number, dy: number, options?: CameraMoveOptions) {
      const runtime = getRuntime();
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new RangeError('Pan requires finite distances');
      const from = runtime.viewerToWorld(0, 0);
      const to = runtime.viewerToWorld(dx, dy);
      const center = runtime.getViewportCenter();
      return pan(runtime, { x: center.x + (to.x - from.x), y: center.y + (to.y - from.y) }, options);
    },
    /** Center on a world-space point, subject to pan constraints. */
    panTo(center: Point, options?: CameraMoveOptions) {
      return pan(getRuntime(), center, options);
    },
    /** Rotate clockwise in degrees around a world-space point. */
    rotateBy(degrees: number, originOrOptions?: Point | CameraMoveOptions, options?: CameraMoveOptions) {
      return rotate(getRuntime(), degrees, withOrigin(originOrOptions, options));
    },
    /** Move to an absolute clockwise angle along the shortest arc. */
    rotateTo(degrees: number, options: CameraMoveOptions = {}) {
      const runtime = getRuntime();
      const delta = ((((degrees - runtime.viewRotation + 180) % 360) + 360) % 360) - 180;
      return rotate(runtime, delta, options);
    },
    toWorld({ x, y }: Point) {
      const runtime = getRuntime();
      return runtime.viewerToWorld(x, y);
    },
    toScreen({ x, y }: Point): Point {
      const runtime = getRuntime();
      const result = runtime.worldToViewer(x, y, 0, 0);
      return { x: result.x, y: result.y };
    },
  };
  return camera;
}

export type AtlasCamera = ReturnType<typeof createCamera>;
