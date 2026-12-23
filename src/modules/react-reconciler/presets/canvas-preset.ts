import { Runtime } from '../../../renderer/runtime';
import { World } from '../../../world';
import { BrowserEventManager } from '../../browser-event-manager/browser-event-manager';
import { CanvasRenderer } from '../../canvas-renderer/canvas-renderer';
import { CompositeRenderer } from '../../composite-renderer/composite-renderer';
import { HomeNavigatorRenderer, type HomeNavigatorOptions } from '../../navigator-renderer/home-navigator-renderer';
import { OverlayRenderer } from '../../overlay-renderer/overlay-renderer';
import { popmotionController } from '../../popmotion-controller/popmotion-controller';
import { unmountComponentAtNode } from '../reconciler';
import type { Preset, PresetArgs } from './_types';

export type CanvasPresetName = 'canvas-preset';

export type CanvasPresetOptions = {
  maxCanvasCacheBytes?: number;
  imageResourceStore?: import('../../shared/image-resource-store').ImageResourceStore;
  /** @deprecated Popmotion is the default controller. */
  interactionMode?: 'popmotion';
  controllerConfig?: any;
  interactive?: boolean;
  dpi?: number;
  debug?: boolean;
  canvasBox?: boolean;
  polygon?: boolean;
  navigatorRendererOptions?: Pick<HomeNavigatorOptions, 'viewportStroke' | 'onRequestRender'>;
  navigatorShowAnnotations?: boolean;
};

/**
 * Lightweight 2D Canvas preset that omits WebGLRenderer and StaticRenderer.
 */
export function canvasPreset({
  interactive = true,
  viewport,
  forceRefresh,
  canvasElement,
  overlayElement,
  controllerConfig,
  dpi,
  debug,
  canvasBox = true,
  polygon = true,
  navigatorElement,
  runtimeOptions,
  onImageError,
  imageLoading,
  imageResourceStore,
  maxCanvasCacheBytes,
  navigatorRendererOptions,
  navigatorShowAnnotations = false,
}: PresetArgs & CanvasPresetOptions): Preset {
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

  const baseRenderer = new CanvasRenderer(canvasElement, {
    dpi,
    debug,
    box: canvasBox,
    polygon,
    imageLoading,
    imageResourceStore,
    maxCanvasCacheBytes,
    onImageError,
  });

  const runtimeRef: { current?: Runtime } = {};
  const externalNavigatorRenderRequest = navigatorRendererOptions?.onRequestRender;
  const navigatorRenderer = navigatorElement
    ? new HomeNavigatorRenderer(navigatorElement, {
        showAnnotations: navigatorShowAnnotations,
        imageRequestPool: imageResourceStore ? baseRenderer.imageRequestPool : undefined,
        viewportStroke: navigatorRendererOptions?.viewportStroke,
        sharedCanvasRenderer: baseRenderer,
        onRequestRender: () => {
          externalNavigatorRenderRequest?.();
          runtimeRef.current?.updateNextFrame();
        },
      })
    : undefined;

  const renderer = new CompositeRenderer([
    baseRenderer,
    overlayElement
      ? new OverlayRenderer(overlayElement, {
          box: !canvasBox,
          text: true,
          triggerResize: forceRefresh,
        })
      : undefined,
    navigatorRenderer,
  ]);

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
    name: 'canvas-preset',
    em,
    runtime,
    renderer,
    controller,
    canvas: canvasElement,
    parityCanvas: undefined,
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
