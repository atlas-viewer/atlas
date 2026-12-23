import { observeRenderer, type RendererChoice, type RendererStatus } from '../../diagnostics';
import { presetRegistry } from './presets/registry';
import { applyInitialView, bindKeyboard, type InitialView, type KeyboardOptions, type NavigatorOptions } from '../../viewer-controls';
import {connectCamera, type CameraHandle} from './hooks/use-camera';
import { DnaFactory, type Projection } from '@atlas-viewer/dna';
import type React from 'react';
import { lazy, memo, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMeasure } from '../../utility/use-measure';
import type { Runtime, RuntimeOptions, ViewerFilters, ViewerMode } from '../../renderer/runtime';
import {
  getNavigatorWorldTransform,
  navigatorToWorldPoint,
  rotatedNavigatorToWorldPoint,
} from '../navigator-renderer/navigator-geometry';
import type { PopmotionControllerConfig } from '../popmotion-controller/popmotion-controller';
import type { AtlasImageLoadErrorEvent } from '../shared/image-load-events';
import type { ImageLoadingConfig } from '../shared/image-loading-config';
import type { AtlasReadyEvent, AtlasReadyRenderer } from '../shared/ready-events';
import type { AtlasWebGLFallbackEvent } from '../webgl-renderer/types';
import { AtlasContext, BoundsContext } from './components/AtlasContext';
import { AtlasWithReconciler } from './components/AtlasWithReconciler';
import { Container } from './components/Container';
import type { DevToolsProps } from './components/DevTools';

const LazyDevTools = lazy(() => import('./components/DevTools').then((m) => ({ default: m.DevTools })));
import { registerAtlasRuntime } from './devtools/registry';
import { useClassname } from './hooks/use-classname';
import { useDiffProps } from './hooks/use-diff-props';
import { ModeContext } from './hooks/use-mode';
import { usePreset } from './hooks/use-preset';
import type { PresetNames, Presets } from './presets';
import type { Preset } from './presets/_types';
import { useIsomorphicLayoutEffect } from './utility/react';
import { installSpacePanShortcut } from './utility/space-pan-shortcut';

function getReadyRenderer(renderer: unknown): AtlasReadyRenderer {
  const maybeRenderer = renderer as {
    renderers?: unknown[];
    constructor?: { name?: string };
  };
  if (Array.isArray(maybeRenderer?.renderers)) {
    return 'composite';
  }
  const constructorName = maybeRenderer?.constructor?.name || '';
  if (constructorName === 'CanvasRenderer') {
    return 'canvas';
  }
  if (constructorName === 'WebGLRenderer') {
    return 'webgl';
  }
  if (constructorName === 'StaticRenderer') {
    return 'static';
  }
  return 'unknown';
}

export type AtlasProps = {
  camera?: CameraHandle;
  initialView?: InitialView;
  keyboard?: boolean | KeyboardOptions;
  motion?: RuntimeOptions['motion'];
  debug?: boolean;
  mode?: ViewerMode;
  /** Enable the Hand tool while keeping selectors mounted in sketch mode. */
  sketchPanOverride?: boolean;
  onCreated?: (ctx: Preset) => void | Promise<void>;
  resetWorldOnChange?: boolean;
  /** auto tries WebGL first. Omitting renderer preserves the existing Canvas default. */
  renderer?: RendererChoice;
  onRendererChange?: (status: RendererStatus) => void;
  unstable_webglRenderer?: boolean;
  onWebGLFallback?: (event: AtlasWebGLFallbackEvent) => void;
  onReady?: (event: AtlasReadyEvent) => void;
  onImageError?: (event: AtlasImageLoadErrorEvent) => void;
  readyResetKey?: string | number;
  resourceTransitionKey?: string | number;
  webglFallbackOnImageLoadError?: boolean;
  // compatibility: webglReadiness?: 'first-meaningful-paint' | 'immediate'
  webglReadiness?: 'first-meaningful-paint' | 'immediate';
  imageLoading?: Partial<ImageLoadingConfig>;
  /** Pause rendering and image requests without unmounting or clearing loaded tiles. */
  idle?: boolean;
  /** Opt in to pausing offscreen viewers using IntersectionObserver. */
  loadWhenVisible?: boolean;
  unstable_noReconciler?: boolean;
  overlayStyle?: any;
  containerStyle?: any;
  containerProps?: any;
  /** @deprecated Popmotion is the default controller. */
  interactionMode?: 'popmotion';
  controllerConfig?: PopmotionControllerConfig;
  renderPreset?: PresetNames | Presets;
  hideInlineStyle?: boolean;
  homeCover?: true | false | 'start' | 'end';
  /** Fit the home bounds after resizing; otherwise preserve the current focal region. */
  homeOnResize?: boolean;
  homePosition?: Projection;
  /**
   * Home padding in CSS pixels. Can be a number (symmetric) or an object with any of
   * `left`, `right`, `top`, `bottom` for per-side CSS pixel margins.
   */
  homePaddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number };
  className?: string;
  background?: string;
  /** Enable the navigator, optionally with its display settings. */
  navigator?: boolean | AtlasProps['navigatorOptions'];
  homePadding?: AtlasProps['homePaddingPx'];
  maxOverZoom?: RuntimeOptions['maxOverZoom'];
  frameMode?: RuntimeOptions['frameMode'];
  dpi?: number;
  enableNavigator?: boolean;
  navigatorOptions?: NavigatorOptions & {
    width?: number;
    /** Called with the final CSS width after a user resize. Pass it back as width to restore it. */
    onResize?: (width: number) => void;
    /** Additional class on the navigator container for CSS customization. */
    className?: string;
    showAnnotations?: boolean;
    resizable?: boolean;
    idleFade?: boolean;
    /** Hide the home navigator after idle at the most zoomed-out scale. Defaults to true. */
    hideAtHomeWhenIdle?: boolean;
    /** Hide at home zoom even while the viewer is active. Defaults to false. */
    hideUnlessZoomed?: boolean;
    idleMs?: number;
    fadeDurationMs?: number;
    opacityActive?: number;
    opacityIdle?: number;
    /** Fallback viewport outline colour. Prefer --atlas-navigator-viewport-stroke for CSS styling. */
    style?: { viewportStroke?: string };
  };
  htmlChildren?: ReactNode;
  children: ReactNode;
  devTools?: boolean | DevToolsProps;
  runtimeOptions?: Partial<RuntimeOptions>;
  filters?: Partial<ViewerFilters>;
  /** Clockwise view rotation in degrees; does not alter scene objects. */
  viewRotation?: number;
};

const filterProperties = [
  'brightness',
  'contrast',
  'grayscale',
  'hueRotate',
  'invert',
  'saturate',
  'sepia',
  'blur',
] as const;

function setHomeCoverPosition(
  runtime: Runtime,
  viewportWidth: number,
  viewportHeight: number,
  homeCover: true | 'start' | 'end'
) {
  const worldWidth = runtime.world.width;
  const worldHeight = runtime.world.height;
  if (!(worldWidth > 0 && worldHeight > 0 && viewportWidth > 0 && viewportHeight > 0)) return;
  const worldRatio = worldWidth / worldHeight;
  let viewportRatio = viewportWidth / viewportHeight;

  runtime.manualHomePosition = true;
  if (worldRatio > viewportRatio) {
    viewportRatio = viewportHeight / viewportWidth;
    let x = (worldWidth - worldHeight / viewportRatio) / 2;
    if (homeCover === 'start') x = 0;
    if (homeCover === 'end') x = worldWidth - worldHeight / viewportRatio;
    runtime.setHomePosition({ x, y: 0, width: worldHeight / viewportRatio, height: worldHeight });
    return;
  }

  let y = (worldHeight - worldWidth / viewportRatio) / 2;
  if (homeCover === 'start') y = 0;
  if (homeCover === 'end') y = worldHeight - worldWidth / viewportRatio;
  runtime.setHomePosition({ x: 0, y, width: worldWidth, height: worldWidth / viewportRatio });
}

export const Atlas: React.FC<
  AtlasProps & {
    width: number;
    height: number;
  }
> = memo(function Atlas(props) {
  let {
    camera, initialView, keyboard, motion,
    htmlChildren,
    renderer,
    onRendererChange,
    renderPreset: _renderPreset,
    onCreated,
    mode: _mode = 'explore',
    sketchPanOverride,
    resetWorldOnChange = true,
    // eslint-disable-next-line
    unstable_webglRenderer = false,
    onWebGLFallback,
    onReady,
    onImageError,
    readyResetKey,
    resourceTransitionKey,
    webglFallbackOnImageLoadError = false,
    webglReadiness,
    imageLoading,
    idle = false,
    loadWhenVisible = false,
    // eslint-disable-next-line
    unstable_noReconciler = false,
    hideInlineStyle = false,
    interactionMode: _interactionMode,
    controllerConfig,
    children,
    overlayStyle,
    containerStyle,
    navigator,
    enableNavigator,
    className,
    containerProps = {},
    homePosition,
    homeOnResize,
    homeCover,
    background,
    navigatorOptions,
    runtimeOptions: baseRuntimeOptions,
    maxOverZoom,
    frameMode,
    homePadding,
    dpi,
    debug,
    filters,
    homePaddingPx,
    devTools,
    viewRotation,
    ...restProps
  } = props;

  const legacyPreset = Array.isArray(_renderPreset) ? _renderPreset[0] : _renderPreset;
  const requestedRenderer = renderer ?? (legacyPreset === 'static-preset' ? 'dom' : unstable_webglRenderer ? 'webgl' : 'canvas');
  unstable_webglRenderer = requestedRenderer === 'webgl' || requestedRenderer === 'auto';
  if (navigator !== undefined) {
    enableNavigator = !!navigator;
    if (typeof navigator === 'object') navigatorOptions = { ...navigatorOptions, ...navigator };
  }
  homePaddingPx = homePadding ?? homePaddingPx;
  const runtimeOptions = useMemo(() => ({
    ...baseRuntimeOptions,
    ...(motion !== undefined && {motion}),
    ...(maxOverZoom !== undefined && { maxOverZoom }),
    ...(frameMode !== undefined && { frameMode }),
  }), [baseRuntimeOptions, maxOverZoom, frameMode, motion]);

  useDiffProps(props, 'Atlas.tsx', props.debug);

  const [mode, setMode] = useState(_mode);
  const [activeWebGL, setActiveWebGL] = useState(unstable_webglRenderer);
  const fallbackLockedRef = useRef(false);
  const webgl = unstable_webglRenderer && (activeWebGL || !fallbackLockedRef.current);
  const previousOrientation = useRef<{ rotation:number; flip:boolean; width:number; height:number }>();
  const restoreOnLayout = useRef<{ runtime: Runtime; viewport: Projection; width:number; height:number }>();
  const pendingRestoreViewportRef = useRef<Projection | null>(null);
  const currentRuntimeRef = useRef<Runtime | null>(null);
  const readyResetBaselineRef = useRef<string | number | undefined>(undefined);
  const lastReadyNotifiedCycleRef = useRef<number | undefined>(undefined);
  // Reference to the current HTML Canvas element
  // Set by React by passing <canvas ref={...} />
  // Used to instantiate the controller and viewer with the correct HTML element.
  const [isReady, setIsReady] = useState(false);
  const navigatorIdleTimer = useRef<number | undefined>(undefined);
  const [isNavigatorIdle, setIsNavigatorIdle] = useState(false);
  const [isNavigatorDragging, setIsNavigatorDragging] = useState(false);
  const [isNavigatorHiddenAtHome, setIsNavigatorHiddenAtHome] = useState(false);
  const [navigatorUserWidth, setNavigatorUserWidth] = useState<number | undefined>();
  const navigatorDraggingRef = useRef(false);

  useIsomorphicLayoutEffect(() => {
    setNavigatorUserWidth(undefined);
  }, [navigatorOptions?.width]);

  const navigatorStyleViewportStroke = navigatorOptions?.style?.viewportStroke;

  const resolvedNavigatorOptions = useMemo(
    () => ({
      width: navigatorOptions?.width ?? 120,
      showAnnotations: navigatorOptions?.showAnnotations ?? false,
      resizable: navigatorOptions?.resizable ?? true,
      idleFade: navigatorOptions?.idleFade ?? true,
      hideAtHomeWhenIdle: navigatorOptions?.hideAtHomeWhenIdle ?? true,
      hideUnlessZoomed: navigatorOptions?.hideAtHome ?? navigatorOptions?.hideUnlessZoomed ?? false,
      idleMs: navigatorOptions?.idleMs ?? 800,
    }),
    [
      navigatorOptions?.idleFade,
      navigatorOptions?.hideAtHomeWhenIdle,
      navigatorOptions?.hideAtHome, navigatorOptions?.hideUnlessZoomed,
      navigatorOptions?.idleMs,
      navigatorOptions?.width,
      navigatorOptions?.showAnnotations,
      navigatorOptions?.resizable,
    ]
  );

  const renderPreset = useMemo<PresetNames | Presets>(() => {
    let presetName: PresetNames = 'default-preset';
    let presetOptions: Record<string, unknown> = {};
    let hasExplicitPresetOptions = false;

    if (Array.isArray(_renderPreset)) {
      presetName = _renderPreset[0];
      presetOptions = { ...(_renderPreset[1] || {}) };
      hasExplicitPresetOptions = true;
    } else if (typeof _renderPreset === 'string') {
      presetName = _renderPreset;
    }

    if (renderer) {
      // The lightweight canvas entry only registers the Canvas preset.
      presetName = renderer === 'dom' && presetRegistry['static-preset'] ? 'static-preset' : 'default-preset';
      // Legacy static embeds must leave scrolling to the surrounding page.
      if (presetName === 'static-preset') {
        presetOptions.interactive ??= true;
        hasExplicitPresetOptions = true;
      }
      delete presetOptions.unstable_webglRenderer;
    }

    if (dpi !== undefined) {
      presetOptions.dpi = dpi;
      hasExplicitPresetOptions = true;
    }

    if (debug) {
      presetOptions.debug = debug;
      hasExplicitPresetOptions = true;
    }

    if (presetName === 'default-preset') {
      if (navigatorStyleViewportStroke !== undefined) {
        const existingNavigatorRendererOptions = (presetOptions.navigatorRendererOptions || {}) as Record<
          string,
          unknown
        >;
        presetOptions.navigatorRendererOptions = {
          ...existingNavigatorRendererOptions,
          viewportStroke: navigatorStyleViewportStroke,
        };
        hasExplicitPresetOptions = true;
      }
    }

    if (hasExplicitPresetOptions) {
      return [presetName, presetOptions as any] as Presets;
    }

    return renderer ? presetName : _renderPreset || 'default-preset';
  }, [_renderPreset, renderer, debug, dpi, navigatorStyleViewportStroke]);

  // This is an HTML element that sits above the Canvas element that is passed to the controller.
  // Additional non-canvas drawn elements can be placed here and positioned. CSS is applied to this
  // element by this component to absolutely position it. The overlay is updated if the "bounds" change
  // on the parent element and matches the size of it.

  // This measures the height and width of the Atlas element.
  const [_ref, bounds, forceRefresh] = useMeasure({ scroll: true });
  const outerContainerRef = useRef<HTMLDivElement>();
  const ref = (component: HTMLDivElement) => {
    outerContainerRef.current = component;
    _ref(component);
  };

  const handleWebGLFallback = useCallback(
    (event: AtlasWebGLFallbackEvent) => {
      // defaultPreset creates Canvas on the same surface if no WebGL context could be opened.
      if (event.reason === 'webgl-context-unavailable') {
        onWebGLFallback?.(event);
        return;
      }
      if (fallbackLockedRef.current) {
        return;
      }

      fallbackLockedRef.current = true;
      if (currentRuntimeRef.current && !pendingRestoreViewportRef.current) {
        // compatibility: pendingRestoreViewportRef.current = currentRuntimeRef.current.getViewport();
        pendingRestoreViewportRef.current = currentRuntimeRef.current.getViewport();
      }
      setActiveWebGL(false);
      if (onWebGLFallback) {
        onWebGLFallback(event);
      }
    },
    [onWebGLFallback]
  );

  const handleCreated = useCallback(
    (ctx: Preset) => {
      if (pendingRestoreViewportRef.current) {

        if (previousOrientation.current) {
          // Reconciliation may commit after onCreated, when the initial world size would reset the camera.
          const { width, height } = previousOrientation.current;
          const rt = ctx.runtime;
          const viewport = pendingRestoreViewportRef.current;
          const restore = { runtime: rt, viewport, width, height };
          restoreOnLayout.current = restore;
          // Matching the preset's placeholder dimensions produces no layout event.
          // Expire the snapshot once content paints or the viewer moves while loading.
          const release = rt.registerHook('useAfterFrame', () => {
            const view = rt.getViewport();
            if (restoreOnLayout.current === restore) {
              const unmoved = view.x === viewport.x && view.y === viewport.y &&
                view.width === viewport.width && view.height === viewport.height;
              if (unmoved && !rt.world.getObjects().some(Boolean)) return;
              restoreOnLayout.current = undefined;
            }
            release();
          });
          ctx.runtime.viewRotation = previousOrientation.current.rotation;
          ctx.runtime.viewFlip = previousOrientation.current.flip;
          previousOrientation.current = undefined;
        }
        ctx.runtime.setViewport(pendingRestoreViewportRef.current);
        ctx.runtime.updateNextFrame();
        pendingRestoreViewportRef.current = null;
      }

      if (onCreated) {
        return onCreated(ctx);
      }
    },
    [onCreated]
  );

  const [presetName, preset, viewport, refs] = usePreset(renderPreset, {
    width: restProps.width,
    height: restProps.height,
    forceRefresh,
    controllerConfig,
    unstable_webglRenderer: webgl,
    onBeforeUnmount({ runtime }) {
      // StrictMode can discard a preset before publication. Only save a live camera.
      if (runtime !== currentRuntimeRef.current || previousOrientation.current) return;
      pendingRestoreViewportRef.current = { ...runtime.getViewport() };
      previousOrientation.current = {
        rotation: runtime.viewRotation,
        flip: runtime.viewFlip,
        width: runtime.world.width,
        height: runtime.world.height,
      };
    },
    onWebGLFallback: handleWebGLFallback,
    onImageError,
    webglFallbackOnImageLoadError,
    webglReadiness,
    imageLoading,
    idle,
    loadWhenVisible,
    runtimeOptions,
  });

  const rendererListener = useRef(onRendererChange);
  rendererListener.current = onRendererChange;
  const reportRenderer = !!onRendererChange;
  useEffect(() => {
    if (!preset || preset.runtime.isDisposed || !reportRenderer) return;
    return observeRenderer(preset.runtime, requestedRenderer, status => rendererListener.current?.(status));
  }, [preset, requestedRenderer, reportRenderer]);

  useIsomorphicLayoutEffect(() => camera && preset ? connectCamera(camera,preset.runtime) : undefined, [camera,preset]);

  useEffect(()=>{
    const node=preset?.canvas ?? refs.container.current;
    if (node && preset) return bindKeyboard(node, preset.runtime, keyboard ?? !!preset.controller);
  },[preset, keyboard, refs]);
  // Keep the initializer stable across renders with new padding/position object identities.
  // Remounting the non-reconciler canvas would reset a user-controlled camera.
  const initialFrame = useRef({homeCover, homePaddingPx, homePosition, initialView});
  initialFrame.current = {homeCover, homePaddingPx, homePosition, initialView};
  const initializeViewport = useCallback(
    (ctx: Preset) => {
      const {homeCover, homePaddingPx, homePosition, initialView} = initialFrame.current;
      const runtime = ctx.runtime;
      runtime.setHomePaddingPx(homePaddingPx);
      if (homeCover) {
        setHomeCoverPosition(runtime, viewport.current.width, viewport.current.height, homeCover);
      } else {
        runtime.manualHomePosition = !!homePosition;
        runtime.setHomePosition(homePosition);
      }
      runtime.goHome();
      // Presets start with placeholder dimensions. Wait for asynchronous
      // content and the layout's home reset before applying the opening view.
      if (initialView && !unstable_noReconciler && !runtime.world.getObjects().some(Boolean)) {
        const remove = runtime.registerHook('useBeforeFrame', () => {
          if (!runtime.world.getObjects().some(Boolean) || runtime.world.needsRecalculate) return;
          remove();
          applyInitialView(runtime, initialView);
        }, { continuous: false });
      } else {
        applyInitialView(runtime, initialView);
      }
    },
    [viewport, unstable_noReconciler]
  );

  useEffect(() => {
    if (!preset) {
      return;
    }
    return registerAtlasRuntime(preset);
  }, [preset]);

  // This holds the class name for the container. This is changes when the
  // editing mode changes.
  const [containerClassName, setContainerClassName] = useState('');

  useEffect(() => {
    setMode(_mode);
  }, [_mode]);

  useIsomorphicLayoutEffect(() => {
    if (preset && sketchPanOverride !== undefined) preset.runtime.setSketchPanOverride(sketchPanOverride);
  }, [preset, sketchPanOverride]);

  useIsomorphicLayoutEffect(() => {
    setIsReady(false);
    currentRuntimeRef.current = preset ? preset.runtime : null;
    readyResetBaselineRef.current = undefined;
    lastReadyNotifiedCycleRef.current = undefined;
  }, [preset]);

  useEffect(() => {
    if (!unstable_webglRenderer) {
      fallbackLockedRef.current = false;
      setActiveWebGL(false);
      return;
    }

    if (!fallbackLockedRef.current) {
      setActiveWebGL(true);
    }
  }, [unstable_webglRenderer]);

  useEffect(() => {
    if (!preset || !onReady) {
      return;
    }

    const runtime = preset.runtime;
    return runtime.world.addLayoutSubscriber((type) => {
      // compatibility: if (type !== 'ready')
      if (type !== 'ready') {
        return;
      }

      const readyState = runtime.getReadyState();
      if (lastReadyNotifiedCycleRef.current === readyState.cycle) {
        return;
      }
      lastReadyNotifiedCycleRef.current = readyState.cycle;
      if (!readyState.timestamp) {
        return;
      }
      onReady({
        runtimeId: runtime.id,
        cycle: readyState.cycle,
        reason: readyState.reason,
        renderer: getReadyRenderer(runtime.renderer),
        timestamp: readyState.timestamp,
      });
    });
  }, [preset, onReady]);

  useIsomorphicLayoutEffect(() => {
    if (!preset) {
      return;
    }
    // A resource change already resets readiness. Coalesce both keys in the same commit.
    const resourceChanged = preset.runtime.setResourceTransitionKey(resourceTransitionKey);
    const previous = readyResetBaselineRef.current;
    readyResetBaselineRef.current = readyResetKey;
    if (resourceChanged || (previous !== undefined && readyResetKey !== undefined && previous !== readyResetKey)) {
      lastReadyNotifiedCycleRef.current = undefined;
      if (!resourceChanged) preset.runtime.resetReadyState('ready-reset-key-change');
    }
  }, [preset, readyResetKey, resourceTransitionKey]);

  // This changes the mutable state object with the position (top/left/width/height) of the
  // canvas element on the page. This is used in the editing tools such as BoxDraw for comparing
  // positions.
  useEffect(() => {
    if (preset && preset.em) {
      preset.em.updateBounds();
    }
  }, [preset, bounds]);

  useEffect(() => {
    if (!preset) {
      return;
    }
    preset.runtime.setOptions(runtimeOptions || {});
  }, [preset, runtimeOptions]);

  // This changes the mode in the state object when the prop passed in changes. This will
  // be picked up by the renderer on the next method. There is not current way to detect this change.
  // @todo create a mode change event.
  useEffect(() => {
    if (preset && preset.runtime) {
      preset.runtime.mode = mode;
    }
    if (isReady && preset) {
      preset.ready = true;
    }
  }, [preset, isReady, mode]);

  useEffect(() => {
    if (preset) {
      // Home cover handled separately.
      if (!homeCover) {
        preset.runtime.manualHomePosition = !!homePosition;
        preset.runtime.setHomePosition(homePosition);
      }
    }
  }, [preset, homeCover, homePosition]);

  // Home padding: apply to runtime when preset or prop changes.
  useEffect(() => {
    if (preset) {
      preset.runtime.setHomePaddingPx(homePaddingPx);
    }
  }, [preset, homePaddingPx]);

  useEffect(() => {
    if (preset && viewRotation !== undefined) preset.runtime.viewRotation = viewRotation;
  }, [preset, viewRotation]);

  useEffect(() => {
    if (filters && preset) {
      const rt: Runtime = preset.runtime;
      let didUpdate = false;
      rt.hookOptions.enableFilters = true;

      for (const property of filterProperties) {
        if (filters[property]) {
          if (filters[property] !== preset.runtime.hookOptions.filters[property]) {
            rt.hookOptions.filters[property] = filters[property] as number;
            didUpdate = true;
          }
        } else if (rt.hookOptions.filters[property]) {
          rt.hookOptions.filters[property] = 0;
          didUpdate = true;
        }
      }

      if (didUpdate) {
        rt.updateNextFrame();
      }
    } else {
      if (preset) {
        const rt: Runtime = preset.runtime;
        for (const property of filterProperties) {
          rt.hookOptions.filters[property] = 0;
        }
        rt.hookOptions.enableFilters = false;
        rt.updateNextFrame();
      }
    }
  }, [preset, filters]);

  function recalculateHomeCover() {
    if (preset) {
      if (preset.overlay) {
        preset.overlay.style.width = `${bounds.width}px`;
        preset.overlay.style.height = `${bounds.height}px`;
      }

      if (preset.container) {
        preset.container.style.width = `${bounds.width}px`;
        preset.container.style.height = `${bounds.height}px`;
      }

      if (homeCover) {
        setHomeCoverPosition(preset.runtime, viewport.current.width, viewport.current.height, homeCover);
      }
    }
  }

  // When the bounds of the container change, we need to reflect those changes in the overlay.
  // @todo move to canvas.
  useIsomorphicLayoutEffect(() => {
    recalculateHomeCover();
  }, [preset, runtimeOptions.maxOverZoom, bounds.height, bounds.width, homeCover]);

  const getNavigatorRenderer = () => {
    if (!preset) {
      return undefined;
    }
    const renderer = preset.renderer as {
      renderers?: Array<{
        invalidateWorldLayer?: () => void;
        setRegion?: (region: { x: number; y: number; width: number; height: number }) => void;
        setShowAnnotations?: (showAnnotations: boolean) => void;
      }>;
    };
    if (!Array.isArray(renderer.renderers)) {
      return undefined;
    }
    return renderer.renderers.find((item) => typeof item.invalidateWorldLayer === 'function');
  };

  const getRendererDpi = useCallback(() => {
    if (!preset) {
      return window.devicePixelRatio || 1;
    }
    const renderer = preset.renderer as {
      dpi?: number;
      renderers?: Array<{ dpi?: number }>;
    };
    const primaryRenderer = Array.isArray(renderer.renderers) ? renderer.renderers[0] : renderer;
    const dpi = primaryRenderer?.dpi;
    if (typeof dpi === 'number' && Number.isFinite(dpi) && dpi > 0) {
      return dpi;
    }
    return window.devicePixelRatio || 1;
  }, [preset]);

  useEffect(() => {
    if (!preset) return;
    const rt = preset.runtime;
    const previousWidth = viewport.current.width;
    const previousHeight = viewport.current.height;
    const canvasWidth = restProps.width;
    const canvasHeight = restProps.height;
    const didDimensionChange = previousWidth !== canvasWidth || previousHeight !== canvasHeight;
    if (!didDimensionChange && !viewport.current.didUpdate) {
      if (homeCover && homeOnResize) rt.goHome();
      return;
    }

    viewport.current.width = canvasWidth;
    viewport.current.height = canvasHeight;
    recalculateHomeCover();
    if (preset.container) {
      preset.container.style.width = canvasWidth + 'px';
      preset.container.style.height = canvasHeight + 'px';
    }
    if (preset.canvas) {
      const ratio = getRendererDpi();
      preset.canvas.width = canvasWidth * ratio;
      preset.canvas.height = canvasHeight * ratio;
      preset.canvas.style.width = canvasWidth + 'px';
      preset.canvas.style.height = canvasHeight + 'px';
      const context = preset.canvas.getContext('2d');
      if (context) {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.scale(ratio, ratio);
      }
      if (preset.parityCanvas) {
        preset.parityCanvas.width = canvasWidth * ratio;
        preset.parityCanvas.height = canvasHeight * ratio;
        preset.parityCanvas.style.width = canvasWidth + 'px';
        preset.parityCanvas.style.height = canvasHeight + 'px';
        const parityContext = preset.parityCanvas.getContext('2d');
        if (parityContext) {
          parityContext.setTransform(1, 0, 0, 1, 0, 0);
          parityContext.scale(ratio, ratio);
        }
      }
    }
    preset.em?.updateBounds();
    if (didDimensionChange) {
      rt.resize(previousWidth, canvasWidth, previousHeight, canvasHeight);
      if (homeOnResize) rt.goHome();
    }
    recalculateNavigatorDimensions();
    viewport.current.didUpdate = false;
    rt.updateNextFrame();
  }, [preset, restProps.width, restProps.height, getRendererDpi, homeOnResize, homeCover]);

  const getNavigatorRegion = useCallback(
    (runtime: Runtime) => runtime.getHomeTarget({ cover: !!homeCover }),
    [homeCover]
  );

  const recalculateNavigatorDimensions = () => {
    if (preset && preset.navigator) {
      const region = getNavigatorRegion(preset.runtime);
      const ratio = getRendererDpi();
      const configuredWidth = Math.min(
        Math.max(1, navigatorUserWidth ?? resolvedNavigatorOptions.width),
        Math.max(1, restProps.width - 20)
      );
      const maxNavigatorHeight = Math.max(1, restProps.height - 20);
      let canvasWidth = configuredWidth;
      let canvasHeight = (configuredWidth * restProps.height) / Math.max(1, restProps.width);

      if (canvasHeight > maxNavigatorHeight) {
        const scale = maxNavigatorHeight / canvasHeight;
        canvasHeight = maxNavigatorHeight;
        canvasWidth = Math.max(1, configuredWidth * scale);
      }

      const backingWidth = canvasWidth * ratio;
      const backingHeight = canvasHeight * ratio;
      const resized = preset.navigator.width !== backingWidth || preset.navigator.height !== backingHeight;
      if (resized) {
        preset.navigator.width = backingWidth;
        preset.navigator.height = backingHeight;
      }
      preset.navigator.style.width = canvasWidth + 'px';
      preset.navigator.style.height = canvasHeight + 'px';

      const navigatorRenderer = getNavigatorRenderer();
      navigatorRenderer?.setRegion?.(region);
      if (resized && navigatorRenderer && navigatorRenderer.invalidateWorldLayer) {
        navigatorRenderer.invalidateWorldLayer();
      }
    }
  };

  useIsomorphicLayoutEffect(() => {
    if (preset) {
      recalculateNavigatorDimensions();
      const rt = preset.runtime;
      let lastRotation = rt.viewRotation;
      const unsubscribeFrame = rt.registerHook('useBeforeFrame', () => {
        if (rt.viewRotation !== lastRotation) {
          lastRotation = rt.viewRotation;
          recalculateNavigatorDimensions();
        }
      });
      const unsubscribeLayout = rt.world.addLayoutSubscriber((type) => {
        if (type === 'repaint') {
          const navigatorRenderer = getNavigatorRenderer();
          if (navigatorRenderer && navigatorRenderer.invalidateWorldLayer) {
            navigatorRenderer.invalidateWorldLayer();
          }
        }
        if (type === 'recalculate-world-size' || type === 'zone-changed') {
          recalculateHomeCover();
          if (homeCover && homeOnResize) rt.goHome();
          recalculateNavigatorDimensions();
        }
      });
      return () => {
        unsubscribeFrame();
        unsubscribeLayout();
      };
    }
  }, [preset, restProps.width, restProps.height, resolvedNavigatorOptions.width, navigatorUserWidth, getNavigatorRegion, getRendererDpi, bounds.width, bounds.height, homeCover, homeOnResize]);

  useIsomorphicLayoutEffect(() => {
    getNavigatorRenderer()?.setShowAnnotations?.(resolvedNavigatorOptions.showAnnotations);
  }, [preset, resolvedNavigatorOptions.showAnnotations]);

  useIsomorphicLayoutEffect(() => {
    if (!preset || !enableNavigator) {
      setIsNavigatorHiddenAtHome(false);
      return;
    }

    const runtime = preset.runtime;
    const syncNavigatorVisibility = () => {
      const hideAtHome = runtime.isViewportAtHomeZoomLevel({ cover: !!homeCover });
      setIsNavigatorHiddenAtHome((prev) => (prev === hideAtHome ? prev : hideAtHome));
    };

    syncNavigatorVisibility();
    const unsubscribeLayout = runtime.world.addLayoutSubscriber(syncNavigatorVisibility);
    const unsubscribeFrame = runtime.registerHook('useAfterFrame', syncNavigatorVisibility);
    return () => {
      unsubscribeLayout();
      unsubscribeFrame();
    };
  }, [preset, enableNavigator, homeCover]);

  const Canvas = useCallback(
    function Canvas(props: { children: React.ReactElement }): JSX.Element {
      const activate = () => {
        setIsReady(true);
      };

      useEffect(() => {
        if (!preset) {
          return;
        }

        initializeViewport(preset);

        const result = handleCreated && handleCreated(preset);
        return void (result && result.then ? result.then(activate) : activate());
      }, []);

      return props.children;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preset, handleCreated, initializeViewport]
  );

  useEffect(() => {
    if (preset) {
      const rt = preset.runtime;
      return rt.world.addLayoutSubscriber((type) => {
        if (type !== 'recalculate-world-size') return;
        const restore = restoreOnLayout.current;
        const firstLayout = restore?.runtime === rt && rt.world.width > 0 && rt.world.height > 0;
        if (firstLayout) restoreOnLayout.current = undefined;
        if (firstLayout && rt.world.width === restore.width && rt.world.height === restore.height) {
          rt.setViewport(restore.viewport);
          rt.updateControllerPosition();
          rt.updateNextFrame();
        } else if (resetWorldOnChange) {
          rt.goHome();
        }
      });
    }
  }, [preset, resetWorldOnChange]);

  useEffect(() => {
    const root = outerContainerRef.current;
    if (!root || !preset) return;
    return installSpacePanShortcut(root, preset.runtime, (nextMode) => {
      setMode(nextMode);
      setContainerClassName(`mode-${nextMode}`);
    });
  }, [preset]);

  const markNavigatorActive = useCallback(() => {
    if (!enableNavigator || !resolvedNavigatorOptions.idleFade) {
      return;
    }
    setIsNavigatorIdle(false);
    if (typeof navigatorIdleTimer.current !== 'undefined') {
      window.clearTimeout(navigatorIdleTimer.current);
    }
    navigatorIdleTimer.current = window.setTimeout(() => {
      if (!navigatorDraggingRef.current) {
        setIsNavigatorIdle(true);
      }
    }, resolvedNavigatorOptions.idleMs);
  }, [enableNavigator, resolvedNavigatorOptions.idleFade, resolvedNavigatorOptions.idleMs]);

  useEffect(
    () => () => {
      if (typeof navigatorIdleTimer.current !== 'undefined') {
        window.clearTimeout(navigatorIdleTimer.current);
        navigatorIdleTimer.current = undefined;
      }
    },
    []
  );

  useEffect(() => {
    if (!preset?.canvas || !enableNavigator || !resolvedNavigatorOptions.idleFade) {
      return;
    }

    const element = preset.canvas;
    const activate = () => markNavigatorActive();
    const eventNames = [
      'pointerdown',
      'pointermove',
      'pointerup',
      'touchstart',
      'touchmove',
      'touchend',
      'wheel',
    ] as const;

    for (const eventName of eventNames) {
      element.addEventListener(eventName, activate, { passive: true });
    }
    markNavigatorActive();

    return () => {
      for (const eventName of eventNames) {
        element.removeEventListener(eventName, activate);
      }
    };
  }, [preset, enableNavigator, resolvedNavigatorOptions.idleFade, markNavigatorActive]);

  useEffect(() => {
    if (!preset?.navigator || !enableNavigator) {
      return;
    }

    const navigatorCanvas = preset.navigator;
    const runtime = preset.runtime;
    const drag = {
      active: false,
      pointerId: -1,
      offsetX: 0,
      offsetY: 0,
      startClientX: 0,
      startClientY: 0,
      startWorldX: 0,
      startWorldY: 0,
    };

    const setDragging = (dragging: boolean) => {
      navigatorDraggingRef.current = dragging;
      setIsNavigatorDragging(dragging);
    };

    const getWorldPointFromEvent = (event: PointerEvent) => {
      const rect = navigatorCanvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return { x: 0, y: 0 };
      }
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const region = getNavigatorRegion(runtime);
      const transform = getNavigatorWorldTransform(
        region.width,
        region.height,
        rect.width,
        rect.height,
        region.x,
        region.y
      );
      return runtime.viewRotation
        ? rotatedNavigatorToWorldPoint(transform, localX, localY, runtime.viewRotation)
        : navigatorToWorldPoint(transform, localX, localY);
    };

    const moveViewport = (
      worldX: number,
      worldY: number,
      {
        preserveOffset = true,
        constrainAfterMove = false,
      }: { preserveOffset?: boolean; constrainAfterMove?: boolean } = {}
    ) => {
      const viewport = runtime.getViewport();
      const nextX = preserveOffset ? worldX - drag.offsetX : worldX - viewport.width / 2;
      const nextY = preserveOffset ? worldY - drag.offsetY : worldY - viewport.height / 2;
      const proposed = DnaFactory.singleBox(viewport.width, viewport.height, nextX, nextY);
      const [, constrained] = runtime.constrainBounds(proposed, { ref: true });

      runtime.setViewport({
        x: constrained[1],
        y: constrained[2],
        width: constrained[3] - constrained[1],
        height: constrained[4] - constrained[2],
      });
      runtime.updateControllerPosition();
      runtime.updateNextFrame();

      if (constrainAfterMove) {
        runtime.world.constraintBounds(true);
      }
    };
    const getZoneAtWorldPoint = (worldX: number, worldY: number) => {
      for (const zone of runtime.world.zones) {
        zone.recalculateBounds();
        if (zone.points[0] === 0) {
          continue;
        }
        if (
          worldX >= zone.points[1] &&
          worldX <= zone.points[3] &&
          worldY >= zone.points[2] &&
          worldY <= zone.points[4]
        ) {
          return zone;
        }
      }
      return undefined;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return;
      }

      markNavigatorActive();
      const worldPoint = getWorldPointFromEvent(event);
      const viewport = runtime.getViewport();
      const centerX = viewport.x + viewport.width / 2;
      const centerY = viewport.y + viewport.height / 2;
      const angle = (runtime.viewRotation * Math.PI) / 180;
      const dx = worldPoint.x - centerX;
      const dy = worldPoint.y - centerY;
      const hitX = centerX + dx * Math.cos(angle) - dy * Math.sin(angle);
      const hitY = centerY + dx * Math.sin(angle) + dy * Math.cos(angle);
      const isInsideViewport =
        hitX >= viewport.x &&
        hitY >= viewport.y &&
        hitX <= viewport.x + viewport.width &&
        hitY <= viewport.y + viewport.height;

      drag.active = true;
      drag.pointerId = event.pointerId;
      drag.startClientX = event.clientX;
      drag.startClientY = event.clientY;
      drag.startWorldX = worldPoint.x;
      drag.startWorldY = worldPoint.y;

      if (isInsideViewport) {
        drag.offsetX = worldPoint.x - viewport.x;
        drag.offsetY = worldPoint.y - viewport.y;
      } else {
        drag.offsetX = viewport.width / 2;
        drag.offsetY = viewport.height / 2;
        moveViewport(worldPoint.x, worldPoint.y, {
          preserveOffset: true,
          constrainAfterMove: true,
        });
      }

      setDragging(true);
      navigatorCanvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      event.stopPropagation();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!drag.active || event.pointerId !== drag.pointerId) {
        return;
      }
      const worldPoint = getWorldPointFromEvent(event);
      moveViewport(worldPoint.x, worldPoint.y, {
        preserveOffset: true,
      });
      markNavigatorActive();
      event.preventDefault();
      event.stopPropagation();
    };

    const finishDrag = (event: PointerEvent) => {
      if (!drag.active || event.pointerId !== drag.pointerId) {
        return;
      }
      const worldPoint = getWorldPointFromEvent(event);
      const dragDistance = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY);
      let didNavigateToZone = false;
      if (dragDistance < 4) {
        const zone = getZoneAtWorldPoint(drag.startWorldX, drag.startWorldY);
        if (zone) {
          didNavigateToZone = runtime.goToZone(zone.id);
          if (didNavigateToZone) {
            runtime.updateNextFrame();
          }
        }
      }
      drag.active = false;
      drag.pointerId = -1;
      setDragging(false);
      if (!didNavigateToZone) {
        runtime.world.constraintBounds(true);
      }
      if (navigatorCanvas.hasPointerCapture(event.pointerId)) {
        navigatorCanvas.releasePointerCapture(event.pointerId);
      }
      markNavigatorActive();
      event.preventDefault();
      event.stopPropagation();
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (!drag.active || event.pointerId !== drag.pointerId) {
        return;
      }
      drag.active = false;
      drag.pointerId = -1;
      setDragging(false);
      if (navigatorCanvas.hasPointerCapture(event.pointerId)) {
        navigatorCanvas.releasePointerCapture(event.pointerId);
      }
      markNavigatorActive();
    };

    navigatorCanvas.addEventListener('pointerdown', onPointerDown);
    navigatorCanvas.addEventListener('pointermove', onPointerMove);
    navigatorCanvas.addEventListener('pointerup', finishDrag);
    navigatorCanvas.addEventListener('pointercancel', onPointerCancel);

    return () => {
      setDragging(false);
      navigatorCanvas.removeEventListener('pointerdown', onPointerDown);
      navigatorCanvas.removeEventListener('pointermove', onPointerMove);
      navigatorCanvas.removeEventListener('pointerup', finishDrag);
      navigatorCanvas.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [preset, enableNavigator, markNavigatorActive, getNavigatorRegion]);

  const { height: _, width: __, ...canvasProps } = restProps;
  const widthClassName = useClassname([restProps.width, restProps.height]);
  let isInteractive = true;
  // if we have a render preset and that render preset sets interactive to false, then... disable it
  if (
    renderPreset &&
    Array.isArray(renderPreset) &&
    renderPreset.length > 1 &&
    (renderPreset[1] as any).interactive === false
  ) {
    isInteractive = false;
  }

  // use css custom prop if set, otherwise background prop, or default
  background = background ?? '#000';
  if (outerContainerRef.current) {
    const computed = getComputedStyle(outerContainerRef.current);
    background = computed.getPropertyValue('--atlas-background') || background;
  }

  const autoDevToolsProps = typeof devTools === 'object' ? devTools : undefined;
  const navigatorContainerStyle = useMemo(
    () =>
      ({
        ...(navigatorOptions?.position && {
          '--atlas-navigator-left': navigatorOptions.position.endsWith('left')?'10px':'auto',
          '--atlas-navigator-right': navigatorOptions.position.endsWith('right')?'10px':'auto',
          '--atlas-navigator-top': navigatorOptions.position.startsWith('top')?'10px':'auto',
          '--atlas-navigator-bottom':navigatorOptions.position.startsWith('bottom')?'10px':'auto',
        }),
        ...(navigatorOptions?.fadeDurationMs !== undefined && {
          '--atlas-navigator-fade-duration': `${navigatorOptions.fadeDurationMs}ms`,
        }),
        ...(navigatorOptions?.opacityActive !== undefined && {
          '--atlas-navigator-opacity-active': `${navigatorOptions.opacityActive}`,
        }),
        ...(navigatorOptions?.opacityIdle !== undefined && {
          '--atlas-navigator-opacity-idle': `${navigatorOptions.opacityIdle}`,
        }),
      } as React.CSSProperties),
    [navigatorOptions?.position,navigatorOptions?.fadeDurationMs, navigatorOptions?.opacityActive, navigatorOptions?.opacityIdle]
  );

  const startNavigatorResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = preset?.navigator?.getBoundingClientRect().width || resolvedNavigatorOptions.width;
    let nextWidth = startWidth;
    const onMove = (move: PointerEvent) => {
      const maxWidth = Math.max(80, Math.min(restProps.width - 20, 480));
      nextWidth = Math.min(maxWidth, Math.max(80, startWidth + startX - move.clientX));
      setNavigatorUserWidth(nextWidth);
    };
    const onEnd = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      if (nextWidth !== startWidth) navigatorOptions?.onResize?.(nextWidth);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };
  const resizeNavigatorWithKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const current = navigatorUserWidth ?? resolvedNavigatorOptions.width;
    const direction = event.key === 'ArrowLeft' ? 10 : -10;
    const nextWidth = Math.min(Math.max(80, restProps.width - 20), Math.max(80, current + direction));
    if (nextWidth !== current) {
      setNavigatorUserWidth(nextWidth);
      navigatorOptions?.onResize?.(nextWidth);
    }
  };

  const shouldHideNavigator =
    isNavigatorHiddenAtHome &&
    (resolvedNavigatorOptions.hideUnlessZoomed ||
      (resolvedNavigatorOptions.idleFade && resolvedNavigatorOptions.hideAtHomeWhenIdle && isNavigatorIdle));

  return (
    <Container
      ref={ref}
      className={[
        'atlas',
        hideInlineStyle ? '' : `atlas-width-${widthClassName}`,
        containerClassName,
        className,
        `atlas-${presetName}`,
      ]
        .filter(Boolean)
        .join(' ')
        .trim()}
      style={{
        ...containerStyle,
        ...(mode === 'sketch' ? { touchAction: 'none' } : {}),
        ...(hideInlineStyle ? {} : { width: restProps.width, height: restProps.height }),
      }}
    >
      {presetName === 'static-preset' ? (
        <Container className="atlas-static-container" ref={refs.container as any} tabIndex={(keyboard ?? !!preset?.controller) ? 0 : undefined} {...containerProps} />
      ) : (
        <>
          <canvas
            key={webgl ? 'webgl-canvas' : 'canvas-canvas'}
            className="atlas-canvas"
            part="atlas-canvas"
            tabIndex={0}
            {...canvasProps}
            {...containerProps}
            ref={refs.canvas as any}
            data-background={background}
          />
          {webgl ? (
            <canvas
              key="parity-canvas"
              className="atlas-parity-canvas"
              /*@ts-expect-error*/
              part="atlas-parity-canvas"
              aria-hidden="true"
              data-background="transparent"
              ref={refs.parityCanvas as any}
            />
          ) : null}
        </>
      )}
      <Container
        className={['atlas-overlay', isInteractive ? 'atlas-overlay--interactive' : '']
          .filter(Boolean)
          .join(' ')
          .trim()}
        style={{ ...(overlayStyle || {}) }}
        ref={refs.overlay as any}
      >
        {unstable_noReconciler ? (
          <Canvas>
            <BoundsContext.Provider value={bounds}>
              <ModeContext.Provider value={mode}>
                <AtlasContext.Provider value={preset}>{children}</AtlasContext.Provider>
              </ModeContext.Provider>
            </BoundsContext.Provider>
          </Canvas>
        ) : null}
      </Container>
      {!unstable_noReconciler && (
        <AtlasWithReconciler
          bounds={bounds}
          preset={preset}
          mode={mode}
          setIsReady={setIsReady}
          onCreated={handleCreated}
          initializeViewport={initializeViewport}
        >
          {children}
        </AtlasWithReconciler>
      )}
      {enableNavigator ? (
        <Container
          className={[
            'atlas-navigator',
            navigatorOptions?.className,
            shouldHideNavigator ? 'atlas-navigator--hidden-at-home' : '',
            resolvedNavigatorOptions.idleFade && isNavigatorIdle ? 'atlas-navigator--idle' : '',
            isNavigatorDragging ? 'atlas-navigator--dragging' : '',
          ]
            .filter(Boolean)
            .join(' ')
            .trim()}
          style={navigatorContainerStyle}
        >
          <canvas
            className="atlas-navigator-canvas"
            {...{ part: "atlas-navigator-canvas" }}
            ref={refs.navigator as any}
            aria-label="Navigator preview"
          />
          {resolvedNavigatorOptions.resizable ? (
            <div
              className="atlas-navigator-resize"
              role="separator"
              tabIndex={0}
              aria-label="Resize navigator"
              aria-orientation="vertical"
              aria-valuemin={80}
              aria-valuemax={Math.max(80, restProps.width - 20)}
              aria-valuenow={Math.round(navigatorUserWidth ?? resolvedNavigatorOptions.width)}
              onPointerDown={startNavigatorResize}
              onKeyDown={resizeNavigatorWithKeyboard}
            />
          ) : null}
        </Container>
      ) : null}
      {/* compatibility: {devTools ? <DevTools */}
      {devTools ? (
        <Suspense fallback={null}>
          <LazyDevTools {...autoDevToolsProps} runtimeId={autoDevToolsProps?.runtimeId || preset?.runtime.id} />
        </Suspense>
      ) : null}
      {hideInlineStyle ? (
        // We still need this, even if inline styles are hidden, this classname is unique to this viewport.
        <style>{`.atlas-width-${widthClassName} { width: ${restProps.width}px; height: ${restProps.height}px; }`}</style>
      ) : (
        <style>{`
        .atlas { position: relative; display: flex; background: ${background}; z-index: var(--atlas-z-index, 10); -webkit-touch-callout: none; -webkit-user-select: none; -moz-user-select: none; -ms-user-select: none; user-select: none; }
        .atlas-width-${widthClassName} { width: ${restProps.width}px; height: ${restProps.height}px; }
        .atlas-canvas { flex: 1 1 0px; }
        .atlas-parity-canvas { position: absolute; top: 0; left: 0; pointer-events: none; }
        .atlas-canvas:focus, .atlas-static-container:focus { outline: none }
        .atlas-canvas:focus-visible, .atlas-canvas-container:focus-visible { outline: var(--atlas-focus, 2px solid darkorange) }
        .atlas-static-preset { touch-action: inherit; }
        .atlas-static-container { position: relative; overflow: hidden; flex: 1 1 0px; }
        .atlas-overlay { position: absolute; top: 0; left: 0; right: 0; bottom: 0; overflow: hidden; }
        /** setting the pointer events to none means that Atlas will own the touch and mousewheel events **/
        .atlas-overlay--interactive { pointer-events: none; }
        .atlas-static-image { position: absolute; user-select: none; transform-origin: 0px 0px; }
        .atlas-navigator { position: absolute; top: var(--atlas-navigator-top, 10px); right: var(--atlas-navigator-right, 10px); left: var(--atlas-navigator-left); bottom: var(--atlas-navigator-bottom); opacity: var(--atlas-navigator-opacity-active, .94); transition: opacity var(--atlas-navigator-fade-duration, 250ms) ease; z-index: var(--atlas-navigator-z-index, 30); }
        .atlas-navigator--idle { opacity: var(--atlas-navigator-opacity-idle, 0.55); }
        .atlas-navigator--hidden-at-home { opacity: 0; pointer-events: none; }
         .atlas-navigator-canvas { width: 100%; height: 100%; display: block; cursor: grab; touch-action: none; background: var(--atlas-navigator-background, ${background}); border-radius: var(--atlas-navigator-radius, 6px); border: var(--atlas-navigator-border, 1px solid rgba(0, 0, 0, 0.7)); box-shadow: var(--atlas-navigator-shadow, 0 6px 16px rgba(2, 6, 23, 0.45)); box-sizing: border-box; }
        .atlas-navigator--dragging .atlas-navigator-canvas { cursor: grabbing; }
        .atlas-navigator-resize { position: absolute; bottom: 0; left: 0; width: 18px; height: 18px; cursor: nesw-resize; touch-action: none; }
        .atlas-navigator-resize::after { content: ''; position: absolute; bottom: 4px; left: 4px; width: 8px; height: 8px; border-left: 2px solid var(--atlas-navigator-resize-color, white); border-bottom: 2px solid var(--atlas-navigator-resize-color, white); }
      `}</style>
      )}
      {htmlChildren}
    </Container>
  );
});
