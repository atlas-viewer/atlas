import { atlas, type AtlasOptions } from './atlas';
import { getRendererStatus, observeRenderer, type RendererChoice, type RendererStatus } from './diagnostics';
import { CompositeRenderer } from './modules/composite-renderer/composite-renderer';
import { OverlayRenderer } from './modules/overlay-renderer/overlay-renderer';
import { StaticRenderer } from './modules/static-renderer/static-renderer';
import {
  WebGLRenderer,
  type WebGLRendererOptions,
  type AtlasWebGLFallbackEvent,
} from './modules/webgl-renderer/webgl-renderer';
import {
  isWebGLCompositionImageCandidate,
  isWebGLImageFastPathCandidate,
} from './modules/webgl-renderer/webgl-eligibility';
import { positionHost } from './modules/shared/positioned-host';
import type { CanvasRenderer } from './modules/canvas-renderer/canvas-renderer';
import type { Paint } from './world-objects/paint';
import { isWarpedImage } from './spacial-content/warped-image';
import type { SpacialContent } from './spacial-content/spacial-content';

export type { RendererChoice, RendererStatus } from './diagnostics';
export type RendererViewerOptions = AtlasOptions & {
  /** Auto tries WebGL2 and falls back to Canvas 2D. */
  renderer?: RendererChoice;
  webglOptions?: Omit<WebGLRendererOptions, 'dpi' | 'onFatalImageError'>;
  onRendererChange?: (status: RendererStatus) => void;
  onWebGLFallback?: (event: AtlasWebGLFallbackEvent) => void;
};

function canCompose([paint, , , context]: Paint) {
  return context?.composition ? isWebGLCompositionImageCandidate(paint) : isWebGLImageFastPathCandidate(paint, 0);
}

function canPaintStatic(paint: SpacialContent, index: number) {
  if (!isWarpedImage(paint)) return true;
  const tile = paint.getWarpTile(index);
  return !!tile?.affine && !tile.resourceMask && !tile.destinationMask;
}

// The permanent input canvas owns the CSS-to-world transform, including explicit
// viewer.resize() calls and hidden hosts where the DOM renderer measures zero.
class ViewerSurfaces extends CompositeRenderer {
  constructor(
    private readonly input: CanvasRenderer,
    primary: StaticRenderer | WebGLRenderer | undefined,
    overlay: NonNullable<AtlasOptions['overlayRenderer']>
  ) {
    super([primary, input, overlay], primary instanceof WebGLRenderer ? canCompose : undefined);
  }
  getScale(width: number, height: number, dpi?: boolean) {
    return this.input.getScale(width, height, dpi);
  }
  getRendererScreenPosition() {
    return this.input.getRendererScreenPosition();
  }
}

/** Switch drawing backends without remounting the scene, camera, input handlers or extensions. */
export function createRendererViewer(host: HTMLElement, options: RendererViewerOptions = {}) {
  if (host.tagName.toLowerCase() === 'canvas') throw new TypeError('Renderer switching requires a container');
  const doc = host.ownerDocument;
  const overlay = doc.createElement('div');
  const plane =
    'position:absolute;inset:0;width:100%;height:100%;overflow:hidden;pointer-events:none;isolation:isolate';
  overlay.style.cssText = plane;
  const overlayRenderer = options.overlayRenderer ?? new OverlayRenderer(overlay, { box: false, text: true });
  const release = positionHost(host);
  let requested = options.renderer ?? 'auto';
  let primary: StaticRenderer | WebGLRenderer | undefined;
  let layer: HTMLElement | undefined;
  let surfaces: ViewerSurfaces | undefined;
  let stopObserving: (() => void) | undefined;
  const settings = options.rendererOptions;
  const dpi = options.dpi ?? settings?.dpi ?? window.devicePixelRatio ?? 1;
  function mount() {
    try {
      return atlas(host, {
        ...options,
        overlayRenderer,
        rendererOptions: {
          box: true,
          polygon: true,
          readiness: 'immediate',
          ...settings,
          shouldPaintImage(paint, index) {
            if (settings?.shouldPaintImage && !settings.shouldPaintImage(paint, index)) return false;
            if (!surfaces) return requested === 'canvas';
            if (primary instanceof StaticRenderer) return !canPaintStatic(paint, index);
            return !primary || surfaces.usingCompositionFallback || !isWebGLImageFastPathCandidate(paint, index);
          },
        },
      });
    } catch (error) {
      release();
      throw error;
    }
  }
  const viewer = mount();
  const { runtime, canvas, renderer } = viewer;
  canvas.style.position = 'relative';
  if (!options.overlayRenderer) host.insertBefore(overlay, canvas.nextSibling);

  function apply(choice: RendererChoice, forceCanvas = false) {
    if (runtime.isDisposed) throw new Error('Viewer is disposed');
    if (!['auto', 'canvas', 'webgl', 'dom'].includes(choice)) throw new RangeError('Unknown renderer');
    const wantsGPU = choice === 'webgl' || choice === 'auto';
    let next: StaticRenderer | WebGLRenderer | undefined;
    let nextLayer: HTMLElement | undefined;
    let failure: AtlasWebGLFallbackEvent | undefined;

    if (choice === 'dom' || (wantsGPU && !forceCanvas)) {
      const element = doc.createElement(choice === 'dom' ? 'div' : 'canvas');
      element.style.cssText = plane;
      element.style.background = options.background ?? '#000';
      element.setAttribute('aria-hidden', 'true');
      host.insertBefore(element, canvas);
      try {
        if (choice === 'dom') {
          next = new StaticRenderer(element, {
            background: 'transparent',
            setDraggableFalse: true,
            shouldPaintImage: canPaintStatic,
          });
        } else {
          next = new WebGLRenderer(element as HTMLCanvasElement, {
            dpi,
            imageLoading: settings?.imageLoading,
            imageResourceStore: settings?.imageResourceStore,
            onImageError: settings?.onImageError,
            ...options.webglOptions,
            onFatalImageError(event) {
              if (!next) {
                failure = event;
                return;
              }
              // Shader uploads can fail during a paint. Finish that pass before disposing the GL resources.
              queueMicrotask(() => {
                if (runtime.isDisposed || primary !== next) return;
                apply(choice, true);
                options.onWebGLFallback?.(event);
              });
            },
          });
        }
        nextLayer = element;
      } catch (error) {
        element.remove();
        if (choice === 'dom') throw error;
        failure ??= { from: 'webgl', to: 'canvas', reason: 'webgl-context-unavailable', error };
      }
    }

    stopObserving?.();
    if (primary instanceof WebGLRenderer) primary.dispose();
    else primary?.reset();
    layer?.remove();
    primary = next;
    layer = nextLayer;
    requested = choice;
    canvas.dataset.background = primary ? 'transparent' : options.background ?? '#000';
    surfaces = new ViewerSurfaces(renderer, primary, overlayRenderer);
    runtime.renderer = surfaces;
    surfaces.setInvalidate(runtime.invalidate);
    surfaces.setIdle(runtime.idle);
    runtime.resetReadyState();
    viewer.invalidate();
    if (options.onRendererChange) stopObserving = observeRenderer(runtime, choice, options.onRendererChange);
    if (failure) options.onWebGLFallback?.(failure);
    return getRendererStatus(runtime, requested);
  }
  viewer.onDestroy(() => {
    stopObserving?.();
    overlay.remove();
    layer?.remove();
    release();
  });
  try {
    apply(requested);
  } catch (error) {
    viewer.destroy();
    throw error;
  }
  return Object.assign(viewer, {
    getRendererStatus: () => getRendererStatus(runtime, requested),
    setRenderer(choice: RendererChoice) {
      if (!runtime.isDisposed && requested === choice && (primary || choice === 'canvas'))
        return getRendererStatus(runtime, requested);
      return apply(choice);
    },
  });
}
export type RendererViewer = ReturnType<typeof createRendererViewer>;
