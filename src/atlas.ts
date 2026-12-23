import {
  createAnchor,
  createPopup,
  type AtlasAnchor,
  type AtlasPopup,
  type AtlasPopupOptions,
  type AnchorOptions,
} from './popup';
import { layoutImages, type ImageLayoutOptions } from './image-layout';
export type { TourChapter, TourState, ScrollOptions } from './camera-tour';
import { observeInset, type InsetOptions } from './home-inset';
export { observeInset, type InsetOptions } from './home-inset';
export type { CameraMotion, CameraMoveOptions, CameraFitOptions } from './viewport-camera';
import {
  applyInitialView,
  bindKeyboard,
  type InitialView,
  type KeyboardOptions,
  type NavigatorOptions,
} from './viewer-controls';
export type { InitialView, KeyboardOptions, NavigatorOptions } from './viewer-controls';
import { mountHomeNavigator } from './modules/navigator-renderer/attach-home-navigator';
import { createCamera, type AtlasCamera } from './viewport-camera';
export {
  createCamera,
  type AtlasCamera,
  type CameraStop,
  type CameraState,
  type CameraDestination,
  type CameraTour,
  type TourOptions,
  type TourPlayback,
} from './viewport-camera';
import { loadIIIFImageResource, type IIIFResourceOptions } from './modules/iiif/image-resource';
import { BrowserEventManager } from './modules/browser-event-manager/browser-event-manager';
import { CanvasRenderer, type CanvasRendererOptions } from './modules/canvas-renderer/canvas-renderer';
import {
  popmotionController,
  type PopmotionControllerConfig,
} from './modules/popmotion-controller/popmotion-controller';
import { CompositeRenderer } from './modules/composite-renderer/composite-renderer';
import type { Renderer } from './renderer/renderer';
import { Runtime, type RuntimeOptions } from './renderer/runtime';
import type { Projection } from './types';
import { World } from './world';
import { WorldObject } from './world-objects/world-object';
import type { ImageService } from '@iiif/presentation-3';
import {
  createImage,
  placeImage,
  type ImageDescriptor,
  type ImagePlacement,
  type CreateImageOptions,
} from './create-image';
export { createImage, type ImageDescriptor, type ImagePlacement, type CreateImageOptions } from './create-image';

export type AtlasImageOptions = Omit<AtlasOptions, 'world'> & {
  /** Cancel loading before the viewer is created. Use destroy() after creation. */
  signal?: AbortSignal;
};

export type AtlasIIIFOptions = AtlasImageOptions &
  Pick<IIIFResourceOptions, 'format' | 'renderOptions' | 'timeout' | 'fallback'>;
export type AddIIIFOptions = ImagePlacement & IIIFResourceOptions;

export type AtlasOptions = {
  /** An existing scene, or an empty world when omitted. */
  world?: World;
  /** Initial camera in world coordinates. Supplying it disables automatic home fitting. */
  viewport?: Projection;
  /** Install pan, zoom, touch and scene events. Defaults to true. */
  interactive?: boolean;
  /** Add a draggable overview in the viewer container. Requires a non-canvas host. */
  navigator?: boolean | NavigatorOptions;
  initialView?: InitialView;
  motion?: RuntimeOptions['motion'];
  /** Enable focused canvas shortcuts (+, −, Home and arrow keys). Defaults to interactive. */
  keyboard?: boolean | KeyboardOptions;
  /** Keep the center and CSS scale when resizing, including with an explicit viewport. */
  preserveScaleOnResize?: boolean;
  /** Optional scene overlay. Its lifecycle is owned by the viewer. */
  overlayRenderer?: Renderer;
  /** Observe the element's CSS size. Defaults to true. */
  autoResize?: boolean;
  /** Initial size in CSS pixels; otherwise measured from the element. */
  width?: number;
  height?: number;
  /** Canvas background, including 'transparent'. Defaults to black. */
  background?: string;
  /** Accessible name for the canvas. */
  label?: string;
  /** Padding in CSS pixels when fitting the scene. */
  homePadding?: Runtime['homePaddingPx'];
  maxOverZoom?: number;
  frameMode?: RuntimeOptions['frameMode'];
  dpi?: number;
  /** Alias for homePadding. */
  homePaddingPx?: Runtime['homePaddingPx'];
  /** Canvas options. DPI defaults to window.devicePixelRatio. */
  rendererOptions?: CanvasRendererOptions;
  controllerConfig?: PopmotionControllerConfig;
  runtimeOptions?: Partial<RuntimeOptions>;
};

export type ViewerPopupOptions = Omit<AtlasPopupOptions, 'camera' | 'container'> & { container?: HTMLElement };
export type ViewerAnchorOptions = AnchorOptions & { container?: HTMLElement };

export type AtlasViewer = {
  popup(options: ViewerPopupOptions): AtlasPopup;
  anchor(element: HTMLElement, options: ViewerAnchorOptions): AtlasAnchor;
  camera: AtlasCamera;
  observeInset(element: HTMLElement, options: InsetOptions): () => void;
  /** Register cleanup for an extension. The returned function disposes it early. */
  onDestroy(cleanup: () => void): () => void;
  addImages(
    inputs: readonly (string | ImageDescriptor)[],
    options?: ImageLayoutOptions & { signal?: AbortSignal }
  ): Promise<WorldObject[]>;
  addImage(input: ImageDescriptor): WorldObject;
  addImage(url: string, options?: CreateImageOptions): Promise<WorldObject>;
  addIIIF(input: string | ImageService, options?: AddIIIFOptions): Promise<WorldObject>;
  remove(node: WorldObject): void;
  batch<T>(callback: () => T): T;
  /** Request one frame after external scene or buffer edits. */
  invalidate(): void;
  canvas: HTMLCanvasElement;
  world: World;
  runtime: Runtime;
  renderer: CanvasRenderer;
  /** Absent when interactive is false. */
  em?: BrowserEventManager;
  /** Remeasure, or set the drawing size in CSS pixels. Does not change the host's CSS. */
  resize(width?: number, height?: number): void;
  /** Stop rendering, requests and listeners. Removes only a canvas created by atlas(). */
  destroy(): void;
};

/** Create a Canvas 2D viewer without React or a reconciler. Call destroy() on unmount. */
export function atlas(element: HTMLElement, options: AtlasOptions = {}): AtlasViewer {
  if (!element || typeof element.getBoundingClientRect !== 'function') {
    throw new TypeError('atlas() requires a container or canvas element');
  }
  const dpi = options.dpi ?? options.rendererOptions?.dpi ?? window.devicePixelRatio ?? 1;
  const positive = (value: number, name: string) => {
    if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be a positive finite number`);
    return value;
  };
  positive(dpi, 'dpi');
  if (options.width !== undefined) positive(options.width, 'width');
  if (options.height !== undefined) positive(options.height, 'height');
  if (options.viewport) {
    positive(options.viewport.width, 'viewport.width');
    positive(options.viewport.height, 'viewport.height');
    if (!Number.isFinite(options.viewport.x) || !Number.isFinite(options.viewport.y)) {
      throw new RangeError('viewport coordinates must be finite');
    }
  }

  const ownsCanvas = element.tagName.toLowerCase() !== 'canvas';
  if (!ownsCanvas && options.navigator)
    throw new Error('navigator requires a container. Use attachHomeNavigator with a separate canvas.');
  const canvas = ownsCanvas ? element.ownerDocument.createElement('canvas') : (element as HTMLCanvasElement);
  const original = {
    style: canvas.getAttribute('style'),
    background: canvas.getAttribute('data-background'),
    label: canvas.getAttribute('aria-label'),
    tabIndex: canvas.getAttribute('tabindex'),
    width: canvas.width,
    height: canvas.height,
  };
  const restoreCanvas = () => {
    if (ownsCanvas) {
      canvas.remove();
    } else {
      const attributes: Array<[string, string | null]> = [
        ['style', original.style],
        ['data-background', original.background],
        ['aria-label', original.label],
        ['tabindex', original.tabIndex],
      ];
      for (const [name, value] of attributes) {
        if (value === null) canvas.removeAttribute(name);
        else canvas.setAttribute(name, value);
      }
      canvas.width = original.width;
      canvas.height = original.height;
    }
  };
  const bounds = element.getBoundingClientRect();
  let hasSize = (options.width ?? bounds.width) > 0 && (options.height ?? bounds.height) > 0;
  let width = options.width ?? (bounds.width || 1);
  let height = options.height ?? (bounds.height || 1);
  let runtime: Runtime | undefined;
  let em: BrowserEventManager | undefined;
  let observer: ResizeObserver | undefined;
  let renderer: CanvasRenderer | undefined;
  let destroyed = false;
  const interactive = options.interactive !== false;
  const world = options.world ?? new World();

  try {
    if (ownsCanvas) {
      Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' });
      element.appendChild(canvas);
    }
    if (options.background !== undefined || !canvas.hasAttribute('data-background')) {
      canvas.dataset.background = options.background ?? '#000';
    }
    if (options.label !== undefined) canvas.setAttribute('aria-label', options.label);
    if (interactive) {
      canvas.tabIndex = canvas.hasAttribute('tabindex') ? canvas.tabIndex : 0;
      canvas.style.touchAction = 'none';
      canvas.style.userSelect = 'none';
    }
    // Validate controller configuration before starting the runtime's animation loop.
    const controller = interactive
      ? popmotionController({
          minZoomFactor: 0.5,
          maxZoomFactor: 3,
          ...options.controllerConfig,
          parentElement: canvas,
        })
      : undefined;
    renderer = new CanvasRenderer(canvas, { box: true, polygon: true, ...options.rendererOptions, dpi });
    const sizeCanvas = () => {
      canvas.width = Math.max(1, Math.round(width * dpi));
      canvas.height = Math.max(1, Math.round(height * dpi));
      renderer!.ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
      renderer!.ctx.imageSmoothingEnabled = true;
      renderer!.resize();
    };
    sizeCanvas();
    const updateWorldSize = () => {
      if (!world.needsRecalculate) return;
      if (world.renderOrder.length) world.recalculateWorldSize();
      else {
        world.resize(0, 0);
        world.needsRecalculate = false;
      }
    };
    updateWorldSize();
    // Do not let a queued bounds change replace an explicit camera during Runtime's first frame.
    world.flushSubscriptions();
    const runtimeOptions = { ...options.runtimeOptions };
    if (options.motion !== undefined) runtimeOptions.motion = options.motion;
    if (options.frameMode !== undefined) runtimeOptions.frameMode = options.frameMode;
    if (options.maxOverZoom !== undefined) runtimeOptions.maxOverZoom = options.maxOverZoom;
    runtime = new Runtime(
      options.overlayRenderer ? new CompositeRenderer([renderer, options.overlayRenderer]) : renderer,
      world,
      { x: 0, y: 0, width, height, ...options.viewport, scale: 1 },
      [],
      runtimeOptions
    );
    runtime.manualHomePosition = !!options.viewport;
    runtime.setHomePaddingPx(options.homePadding ?? options.homePaddingPx);
    runtime.registerHook(
      'useFrame',
      () => {
        updateWorldSize();
        world.flushSubscriptions();
      },
      { continuous: false }
    );
    if (options.viewport) {
      runtime.setHomePosition(options.viewport);
      runtime.setViewport(options.viewport);
    } else runtime.goHome();
    applyInitialView(runtime, options.initialView);
    // Runtime starts controllers in its constructor; attach ours after camera setup.
    if (controller) {
      runtime.stopControllers();
      runtime.controllers.push(controller);
      runtime.startControllers();
      em = new BrowserEventManager(canvas, runtime);
    }

    const resize = (nextWidth?: number, nextHeight?: number) => {
      if (destroyed) return;
      if (nextWidth !== undefined) positive(nextWidth, 'width');
      if (nextHeight !== undefined) positive(nextHeight, 'height');
      const rect = element.getBoundingClientRect();
      const w = nextWidth ?? rect.width;
      const h = nextHeight ?? rect.height;
      // Hidden containers will be measured again when they become visible.
      if (w > 0 && h > 0 && (w !== width || h !== height)) {
        const oldWidth = width;
        const oldHeight = height;
        width = w;
        height = h;
        sizeCanvas();
        if (options.preserveScaleOnResize && hasSize) {
          const rt = runtime!;
          const center = rt.getViewportCenter();
          const nextWidth = (rt.width * width) / oldWidth;
          const nextHeight = (rt.height * height) / oldHeight;
          rt.transitionManager.stopTransition({ preserveResume: false });
          rt.setViewport({
            x: center.x - nextWidth / 2,
            y: center.y - nextHeight / 2,
            width: nextWidth,
            height: nextHeight,
          });
          rt.renderer.resize(width, height);
          rt.updateControllerPosition();
        } else if (!options.viewport) {
          runtime!.resize(oldWidth, width, oldHeight, height);
          if (!hasSize) runtime!.goHome();
        }
        hasSize = true;
        runtime!.updateNextFrame();
      }
      em?.updateBounds();
      runtime!.updateRendererScreenPosition();
    };
    if (options.autoResize !== false && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => resize());
      observer.observe(element);
    }
    // Position can change without size changing, for example inside a scrolling page.
    const updateBounds = () => {
      em?.updateBounds();
      runtime!.updateRendererScreenPosition();
    };
    window.addEventListener('scroll', updateBounds, true);
    window.addEventListener('resize', resizeFromWindow);
    function resizeFromWindow() {
      if (options.autoResize !== false) resize();
      else updateBounds();
    }

    const camera = createCamera(runtime);
    const detachKeyboard = interactive ? bindKeyboard(canvas, runtime, options.keyboard) : undefined;
    let detachNavigator: (() => void) | undefined;
    const lifetime = new AbortController();
    const ensureActive = () => {
      if (destroyed) throw new Error('Viewer is disposed');
    };
    const loadOptions = <T extends CreateImageOptions>(settings: T) => ({
      baseUrl: element.ownerDocument.baseURI,
      crossOrigin: options.rendererOptions?.crossOrigin,
      ...settings,
      signal: settings.signal ? AbortSignal.any([lifetime.signal, settings.signal]) : lifetime.signal,
    });
    function appendImage(image: WorldObject) {
      ensureActive();
      world.appendChild(image);
      return image;
    }
    function addImage(input: ImageDescriptor): WorldObject;
    function addImage(url: string, settings?: CreateImageOptions): Promise<WorldObject>;
    function addImage(input: string | ImageDescriptor, settings: CreateImageOptions = {}) {
      if (typeof input !== 'string') return appendImage(createImage(input));
      const config = loadOptions(settings);
      return createImage(input, config).then((image) => {
        config.signal.throwIfAborted();
        return appendImage(image);
      });
    }
    const onDestroy = (cleanup: () => void) => runtime!.onDispose(cleanup);
    function mountOverlay<T extends AtlasPopup>(
      node: HTMLElement,
      container: HTMLElement | undefined,
      create: (container: HTMLElement) => T
    ): T {
      ensureActive();
      const host = container ?? (ownsCanvas ? element : canvas.parentElement);
      if (!host) throw new Error('A detached canvas requires an overlay container');
      if (node === canvas || node.contains(host)) throw new Error('Expected an independent HTML overlay element');
      const parent = node.parentNode;
      const next = node.nextSibling;
      if (parent !== host) host.appendChild(node);
      const restore = () => {
        if (parent === host || node.parentNode !== host) return;
        if (parent) parent.insertBefore(node, next?.parentNode === parent ? next : null);
        else node.remove();
      };
      try {
        const overlay = create(host);
        const destroy = overlay.destroy;
        overlay.destroy = onDestroy(() => {
          destroy();
          restore();
        });
        return overlay;
      } catch (error) {
        restore();
        throw error;
      }
    }
    const viewer: AtlasViewer = {
      popup(settings) {
        return mountOverlay(settings.element, settings.container, (container) =>
          createPopup({ ...settings, camera, container })
        );
      },
      anchor(node, settings) {
        return mountOverlay(node, settings.container, (container) =>
          createAnchor({ ...settings, element: node, camera, container })
        );
      },
      onDestroy,
      observeInset(node, settings) {
        ensureActive();
        return onDestroy(observeInset(runtime!, node, settings));
      },
      addImage,
      async addImages(inputs, settings = {}) {
        ensureActive();
        const controller = new AbortController();
        const config = loadOptions({
          signal: settings.signal ? AbortSignal.any([settings.signal, controller.signal]) : controller.signal,
        });
        try {
          const images = await Promise.all(
            inputs.map(async (input) => (typeof input === 'string' ? createImage(input, config) : createImage(input)))
          );
          config.signal.throwIfAborted();
          const offsets = layoutImages(images, settings);
          return world.batch(() =>
            images.map((image, index) => {
              image.translate(offsets[index].x, offsets[index].y);
              return appendImage(image);
            })
          );
        } finally {
          controller.abort();
        }
      },
      async addIIIF(input, settings = {}) {
        const config = loadOptions(settings);
        const resource = await loadIIIFImageResource(input, config);
        config.signal.throwIfAborted();
        return appendImage(placeImage(resource, settings));
      },
      remove(node) {
        ensureActive();
        world.detachWorldObject(node, true);
      },
      batch(callback) {
        ensureActive();
        return world.batch(callback);
      },
      camera,
      invalidate: () => runtime!.updateNextFrame(),
      canvas,
      world,
      runtime,
      renderer,
      em,
      resize,
      destroy() {
        if (destroyed) return;
        destroyed = true;
        lifetime.abort();
        detachNavigator?.();
        detachKeyboard?.();
        observer?.disconnect();
        window.removeEventListener('scroll', updateBounds, true);
        window.removeEventListener('resize', resizeFromWindow);
        em?.stop();
        runtime!.dispose();
        restoreCanvas();
      },
    };
    if (options.navigator)
      detachNavigator = mountHomeNavigator(viewer, element, options.navigator === true ? undefined : options.navigator);
    return viewer;
  } catch (error) {
    observer?.disconnect();
    em?.stop();
    if (runtime) runtime.dispose();
    else renderer?.reset();
    restoreCanvas();
    throw error;
  }
}

export type AtlasImageViewer = AtlasViewer & { image: WorldObject };

function mountImage(element: HTMLElement, image: WorldObject, options: AtlasImageOptions): AtlasImageViewer {
  options.signal?.throwIfAborted();
  const world = new World();
  world.appendChild(image);
  return Object.assign(atlas(element, { ...options, world }), { image });
}

/** Open a plain image, discovering its dimensions. Rejects on load failure or cancellation. */
atlas.image = async function (
  element: HTMLElement,
  url: string,
  options: AtlasImageOptions = {}
): Promise<AtlasImageViewer> {
  const image = await createImage(url, {
    signal: options.signal,
    crossOrigin: options.rendererOptions?.crossOrigin,
  });
  return mountImage(element, image, options);
};

/** Open an IIIF Image API 2/3 service URL, info.json or previously loaded metadata. */
atlas.iiif = async function (
  element: HTMLElement,
  input: string | ImageService,
  options: AtlasIIIFOptions = {}
): Promise<AtlasImageViewer> {
  const resource = await loadIIIFImageResource(input, {
    ...options,
    crossOrigin: options.rendererOptions?.crossOrigin,
    baseUrl: element.ownerDocument.baseURI,
  });
  return mountImage(element, placeImage(resource), options);
};
export type { FitTarget } from './core/scene-bounds';
export { layoutImages, type ImageLayoutOptions, type ImageFitOptions } from './image-layout';
