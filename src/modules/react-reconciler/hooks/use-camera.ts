import { useMemo, useState, useSyncExternalStore } from 'react';
import { useIsomorphicLayoutEffect } from '../utility/react';
import { cameraFor, type CameraState } from '../../../viewport-camera';
import {
  createCameraTour,
  type CameraStop,
  type TourState,
  type CameraTour,
  type TourOptions,
} from '../../../camera-tour';
import type { Runtime } from '../../../renderer/runtime';
import { useRuntime } from './use-runtime';

const connect = Symbol('Atlas camera connection');
const connection = Symbol('Atlas camera attachment');
type Listener = () => void;

/** Stable handle for controls outside the reconciler. Commands need a mounted viewer. */
function createHandle() {
  let current: Runtime | undefined;
  const camera = cameraFor(() => {
    if (!current) throw new Error('Mount the camera on <Atlas camera={camera}> before using it');
    return current;
  });
  let snapshot: CameraState | undefined;
  let unsubscribe: (() => void) | undefined;
  const listeners = new Set<Listener>();
  const attachments = new Set<Listener>();
  function publish() {
    snapshot = current ? camera.read() : undefined;
    listeners.forEach((fn) => fn());
  }
  function attach(runtime: Runtime) {
    if (current) throw new Error('A camera can only control one mounted viewer');
    current = runtime;
    if (listeners.size) unsubscribe = current.addViewportChangeListener(publish);
    publish();
    attachments.forEach((fn) => fn());
    return () => {
      unsubscribe?.();
      current = undefined;
      publish();
      attachments.forEach((fn) => fn());
    };
  }
  const store = {
    [connect]: attach,
    [connection]: {
      read: () => current,
      subscribe(fn: Listener) {
        attachments.add(fn);
        return () => {
          attachments.delete(fn);
        };
      },
    },
    getSnapshot: () => snapshot,
    watch(fn: Listener) {
      listeners.add(fn);
      if (listeners.size === 1 && current) {
        unsubscribe = current.addViewportChangeListener(publish);
        publish();
      }
      return () => {
        listeners.delete(fn);
        if (!listeners.size) unsubscribe?.();
      };
    },
  };
  return Object.assign(camera, store);
}

export type CameraHandle = ReturnType<typeof createHandle>;
export function connectCamera(camera: CameraHandle, runtime: Runtime) {
  return camera[connect](runtime);
}
export function useCamera() {
  const runtime = useRuntime();
  const [handle] = useState(createHandle);
  useIsomorphicLayoutEffect(() => (runtime ? connectCamera(handle, runtime) : undefined), [runtime, handle]);
  return handle;
}

const empty = () => undefined;
/** Returns undefined until the camera mounts. Prefer scalar selectors for hot controls. */
export function useCameraState<T = CameraState>(
  camera: CameraHandle,
  select?: (state: CameraState) => T
): T | undefined {
  return useSelectedSnapshot(camera.watch, camera.getSnapshot, select);
}

// Memoise the selection per store snapshot. Selectors can return derived objects.
function useSelectedSnapshot<S, T>(
  subscribe: (notify: Listener) => () => void,
  getSnapshot: () => S | undefined,
  select?: (snapshot: S) => T
) {
  const read = useMemo(() => {
    let previous: S | undefined;
    let value: T | undefined;
    return () => {
      const snapshot = getSnapshot();
      if (snapshot !== previous) {
        previous = snapshot;
        value = snapshot === undefined ? undefined : select ? select(snapshot) : (snapshot as unknown as T);
      }
      return value;
    };
  }, [getSnapshot, select]);
  return useSyncExternalStore(subscribe, read, read);
}

/** Keep stops stable between renders. A new array starts a new tour.
 * Returns undefined until both a viewer and the stops are available. */
export function useCameraTour<T = unknown>(
  camera: CameraHandle,
  stops: readonly CameraStop<T>[] | undefined,
  { padding, interpolation, duration }: TourOptions = {}
): CameraTour<T> | undefined {
  // React only needs to observe attachment here. Frame updates belong to useTourState.
  const { subscribe, read } = camera[connection];
  const runtime = useSyncExternalStore(subscribe, read, empty);
  const scalar = typeof padding === 'object' ? null : padding;
  const { left, right, top, bottom } = typeof padding === 'object' ? padding : {};
  const tour = useMemo(() => {
    if (!runtime || runtime.isDisposed || !stops) return;
    return createCameraTour(runtime, stops, {
      padding: scalar === null ? { left, right, top, bottom } : scalar,
      interpolation,
      duration,
    });
  }, [runtime, stops, interpolation, duration, scalar, left, right, top, bottom]);
  useIsomorphicLayoutEffect(() => () => tour?.pause(), [tour]);
  return tour;
}

const disconnected = () => empty;

/** Select a chapter or playback flag to avoid rerendering on every progress update. */
export function useTourState<T, S = TourState<T>>(tour: CameraTour<T>, select?: (state: TourState<T>) => S): S;
export function useTourState<T, S = TourState<T>>(
  tour: CameraTour<T> | undefined,
  select?: (state: TourState<T>) => S
): S | undefined;
export function useTourState<T, S = TourState<T>>(
  tour: CameraTour<T> | undefined,
  select?: (state: TourState<T>) => S
) {
  return useSelectedSnapshot(tour?.subscribe ?? disconnected, tour?.read ?? empty, select);
}
