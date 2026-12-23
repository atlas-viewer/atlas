import { Runtime } from '../../../renderer/runtime';
import { World } from '../../../world';
import { BrowserEventManager } from '../../browser-event-manager/browser-event-manager';
import { CanvasRenderer } from '../../canvas-renderer/canvas-renderer';
import { CompositeRenderer } from '../../composite-renderer/composite-renderer';
import { HomeNavigatorRenderer, type HomeNavigatorOptions } from '../../navigator-renderer/home-navigator-renderer';
import { OverlayRenderer } from '../../overlay-renderer/overlay-renderer';
import { popmotionController } from '../../popmotion-controller/popmotion-controller';
import {
  isWebGLCompositionImageCandidate,
  isWebGLImageFastPathCandidate,
} from '../../webgl-renderer/webgl-eligibility';
import { WebGLRenderer } from '../../webgl-renderer/webgl-renderer';
import { unmountComponentAtNode } from '../reconciler';
import type { Preset, PresetArgs } from './_types';

function canPaintOnWebGL([paint, , , context]: import('../../../world-objects/paint').Paint) {
  return context?.composition ? isWebGLCompositionImageCandidate(paint) : isWebGLImageFastPathCandidate(paint, 0);
}

export type DefaultPresetName = 'default-preset';

export type DefaultPresetOptions = {
  maxTextureCacheBytes?: number;
  maxCanvasCacheBytes?: number;
  imageResourceStore?: import('../../shared/image-resource-store').ImageResourceStore;
  /** @deprecated Popmotion is the default controller. */
  interactionMode?: 'popmotion';
  controllerConfig?: any;
  unstable_webglRenderer?: boolean;
  interactive?: boolean;
  dpi?: number;
  debug?: boolean;
  canvasBox?: boolean;
  polygon?: boolean;
  navigatorRendererOptions?: Pick<HomeNavigatorOptions, 'viewportStroke' | 'onRequestRender'>;
  navigatorShowAnnotations?: boolean;
};

export function defaultPreset({
  interactive = true,
  viewport,
  forceRefresh,
  canvasElement,
  parityCanvasElement,
  overlayElement,
  controllerConfig,
  unstable_webglRenderer,
  dpi,
  debug,
  canvasBox = true,
  polygon = true,
  navigatorElement,
  runtimeOptions,
  onWebGLFallback,
  onImageError,
  imageLoading,
  imageResourceStore,
  maxCanvasCacheBytes,
  webglFallbackOnImageLoadError,
  webglReadiness,
  maxTextureCacheBytes,
  navigatorRendererOptions,
  navigatorShowAnnotations = false,
}: PresetArgs & DefaultPresetOptions): Preset {
  if (!canvasElement) {
    throw new Error('Invalid container');
  }

  canvasElement.style.userSelect = 'none';

  const controller = interactive
    ? popmotionController({
        minZoomFactor: 0.5,
        maxZoomFactor: 3,
        enableClickToZoom: false,
        parentElement: canvasElement,
        ...(controllerConfig || {}),
      })
    : undefined;

  let baseRenderer: CanvasRenderer | WebGLRenderer;
  let parityCanvasRenderer: CanvasRenderer | undefined;

  if (unstable_webglRenderer) {
    try {
      baseRenderer = new WebGLRenderer(canvasElement, {
        dpi,
        onFatalImageError: onWebGLFallback,
        onImageError,
        imageLoading,
        imageResourceStore,
        fallbackOnImageLoadError: webglFallbackOnImageLoadError,
        readiness: webglReadiness,
        maxTextureCacheBytes,
      });
    } catch (error) {
      baseRenderer = new CanvasRenderer(canvasElement, {
        dpi,
        debug,
        box: canvasBox,
        polygon,
        imageLoading,
        imageResourceStore,
        maxCanvasCacheBytes,
        onImageError,
      });
    }
  } else {
    baseRenderer = new CanvasRenderer(canvasElement, {
      dpi,
      debug,
      box: canvasBox,
      polygon,
      imageLoading,
      imageResourceStore,
      maxCanvasCacheBytes,
      onImageError,
    });
  }

  const usingWebGL = baseRenderer instanceof WebGLRenderer;

  if (usingWebGL && parityCanvasElement) {
    try {
      parityCanvasRenderer = new CanvasRenderer(parityCanvasElement, {
        dpi,
        debug,
        box: canvasBox,
        polygon,
        paintImages: true,
        shouldPaintImage: (paint, index) =>
          renderer.usingCompositionFallback || !isWebGLImageFastPathCandidate(paint, index),
        readiness: 'immediate',
        imageLoading,
        imageResourceStore,
        maxCanvasCacheBytes,
        onImageError,
      });
    } catch {
      parityCanvasRenderer = undefined;
    }
  }

  const shouldRenderBoxesInOverlay = usingWebGL && !parityCanvasRenderer ? true : !canvasBox;
  const runtimeRef: { current?: Runtime } = {};
  const externalNavigatorRenderRequest = navigatorRendererOptions?.onRequestRender;
  const navigatorRenderer = navigatorElement
    ? new HomeNavigatorRenderer(navigatorElement, {
        showAnnotations: navigatorShowAnnotations,
        imageRequestPool: imageResourceStore ? baseRenderer.imageRequestPool : undefined,
        viewportStroke: navigatorRendererOptions?.viewportStroke,
        sharedCanvasRenderer: baseRenderer instanceof CanvasRenderer ? baseRenderer : undefined,
        onRequestRender: () => {
          externalNavigatorRenderRequest?.();
          runtimeRef.current?.updateNextFrame();
        },
      })
    : undefined;

  const renderer: CompositeRenderer = new CompositeRenderer(
    [
      baseRenderer,
      parityCanvasRenderer,
      overlayElement
        ? new OverlayRenderer(overlayElement, {
            box: shouldRenderBoxesInOverlay,
            text: true,
            triggerResize: forceRefresh,
          })
        : undefined,
      navigatorRenderer,
    ],
    parityCanvasRenderer ? canPaintOnWebGL : undefined
  );

  const runtime = new Runtime(
    renderer,
    new World(1024, 1024),
    viewport,
    controller ? [controller] : [],
    runtimeOptions
  );
  runtimeRef.current = runtime;

  const em = new BrowserEventManager(canvasElement, runtime, { preventWheelDefault: interactive });

  return {
    name: 'default-preset',
    em,
    runtime,
    renderer,
    controller,
    canvas: canvasElement,
    parityCanvas: parityCanvasRenderer ? parityCanvasElement : undefined,
    navigator: navigatorElement,
    unmount() {
      runtime.comparison?.destroy();
      unmountComponentAtNode(runtime);
      runtime.dispose();
      if (em) {
        em.stop();
      }
    },
  };
}
