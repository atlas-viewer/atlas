import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PresetNames, Presets } from '../presets';
import type { Preset, PresetArgs } from '../presets/_types';
import { getPreset, type PresetFactory } from '../presets/registry';
import { deferToMicrotask } from '../../../utility/defer-to-microtask';

const defaultArgs = {};

export function usePreset(
  renderPreset: PresetNames | Presets | undefined,
  options: {
    width: number;
    height: number;
    forceRefresh?: any;
    /** Capture world-space camera state separately from the CSS surface dimensions. */
    onBeforeUnmount?: (preset: Preset) => void;
    /** @deprecated Popmotion is the default controller. */
    interactionMode?: 'popmotion';
    controllerConfig?: PresetArgs['controllerConfig'];
    unstable_webglRenderer?: boolean;
    onWebGLFallback?: PresetArgs['onWebGLFallback'];
    onImageError?: PresetArgs['onImageError'];
    imageLoading?: PresetArgs['imageLoading'];
    idle?: boolean;
    loadWhenVisible?: boolean;
    webglFallbackOnImageLoadError?: PresetArgs['webglFallbackOnImageLoadError'];
    webglReadiness?: PresetArgs['webglReadiness'];
    runtimeOptions?: PresetArgs['runtimeOptions'];
  }
) {
  const overlayRef = useRef<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>();
  const parityCanvasRef = useRef<HTMLCanvasElement>();
  const navigatorRef = useRef<HTMLCanvasElement>();
  const containerRef = useRef<HTMLElement>();
  const viewport = useRef<
    PresetArgs['viewport'] & {
      didUpdate?: boolean;
    }
  >({
    x: 0,
    y: 0,
    width: options.width,
    height: options.height,
    scale: 1,
    didUpdate: true,
  });
  const liveCallbacksRef = useRef<{
    onWebGLFallback?: PresetArgs['onWebGLFallback'];
    onImageError?: PresetArgs['onImageError'];
  }>({
    onWebGLFallback: options.onWebGLFallback,
    onImageError: options.onImageError,
  });

  const [presetName = 'default-preset', presetArgs = defaultArgs] = Array.isArray(renderPreset)
    ? renderPreset || []
    : [renderPreset];

  const [preset, setPreset] = useState<Preset | null>(null);
  const idleRef = useRef(options.idle);
  const visibleRef = useRef(true);

  useLayoutEffect(() => {
    liveCallbacksRef.current.onWebGLFallback = options.onWebGLFallback;
    liveCallbacksRef.current.onImageError = options.onImageError;
    idleRef.current = options.idle;
  }, [options.onImageError, options.onWebGLFallback, options.idle]);

  useLayoutEffect(() => {
    const canvasElement = canvasRef.current;
    const containerElement = containerRef.current;
    const overlayElement = overlayRef.current;
    const navigatorElement = navigatorRef.current;
    const presetFn = getPreset(presetName as string | PresetFactory);

    const createdPreset = presetFn({
      containerElement,
      canvasElement,
      parityCanvasElement: parityCanvasRef.current,
      overlayElement,
      navigatorElement,
      viewport: viewport.current,
      dpi: window.devicePixelRatio || 1,
      forceRefresh: options.forceRefresh,
      controllerConfig: options.controllerConfig,
      unstable_webglRenderer: options.unstable_webglRenderer,
      onWebGLFallback: (event) => {
        if (liveCallbacksRef.current.onWebGLFallback) {
          liveCallbacksRef.current.onWebGLFallback(event);
        }
      },
      onImageError: (event) => {
        if (liveCallbacksRef.current.onImageError) {
          liveCallbacksRef.current.onImageError(event);
        }
      },
      imageLoading: options.imageLoading,
      webglFallbackOnImageLoadError: options.webglFallbackOnImageLoadError,
      webglReadiness: options.webglReadiness,
      runtimeOptions: options.runtimeOptions,
      ...(presetArgs || {}),
    });

    // Gate the first populated frame while waiting for the observer's initial result.
    createdPreset.runtime.setIdle(!!options.idle || (!!options.loadWhenVisible && typeof IntersectionObserver !== 'undefined'));
    // React StrictMode (dev only) synchronously double-invokes this effect on
    // mount: mount -> cleanup -> mount again, all before any microtask runs.
    // Exposing `createdPreset` via setPreset() immediately would let the
    // *first* (about-to-be-destroyed) preset flow downstream and spawn its
    // own reconciler tree / fire onCreated, racing the real, surviving
    // instance from the second invocation. Deferring past a microtask lets
    // the synchronous double-invoke finish first, so a preset torn down by
    // its own cleanup is never published to the rest of the tree. See
    // deferToMicrotask's own tests for the defer/cancel logic in isolation.
    const cancelDeferredSetPreset = deferToMicrotask(() => setPreset(createdPreset));

    return () => {
      cancelDeferredSetPreset();
      if (createdPreset) {
        options.onBeforeUnmount?.(createdPreset);
        const currentViewport = options.onBeforeUnmount ? undefined : createdPreset.runtime.getViewport();
        viewport.current = {
          ...viewport.current,
          ...currentViewport,
          didUpdate: true,
        };
        createdPreset.unmount();

        if (canvasElement) {
          canvasElement.height = 0;
          canvasElement.width = 0;
        }
        if (overlayElement) {
          overlayElement.innerHTML = '';
        }
        if (navigatorElement) {
          navigatorElement.height = 0;
          navigatorElement.width = 0;
        }
      }
    };
  }, [
    presetName,
    presetArgs,
    options.unstable_webglRenderer,
    options.controllerConfig,
    options.imageLoading,
    options.webglFallbackOnImageLoadError,
    options.webglReadiness,
  ]);

  useLayoutEffect(() => {
    if (!preset) return;
    const element = preset.canvas || preset.container;
    const observe = !!options.loadWhenVisible && !!element && typeof IntersectionObserver !== 'undefined';
    visibleRef.current = !observe;
    preset.runtime.setIdle(!!idleRef.current || !visibleRef.current);
    if (!observe) return;

    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!active || !entry) return;
      visibleRef.current = entry.isIntersecting;
      preset.runtime.setIdle(!!idleRef.current || !entry.isIntersecting);
    });
    observer.observe(element!);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [preset, options.loadWhenVisible]);

  useLayoutEffect(() => {
    preset?.runtime.setIdle(!!options.idle || !visibleRef.current);
  }, [preset, options.idle]);

  const refs = useMemo(
    () => ({
      canvas: canvasRef,
      parityCanvas: parityCanvasRef,
      overlay: overlayRef,
      container: containerRef,
      navigator: navigatorRef,
    }),
    []
  );

  return [presetName, preset, viewport, refs] as const;
}
