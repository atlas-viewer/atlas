import type { Runtime } from './renderer/runtime';
import type { Renderer } from './renderer/renderer';

export type RendererChoice = 'auto' | 'canvas' | 'webgl' | 'dom';
export type RendererStatus = {
  requested: RendererChoice;
  primary: Exclude<RendererChoice, 'auto'>;
  /** WebGL was requested but was unavailable or permanently failed. */
  fallback: boolean;
  /** Canvas temporarily took over the ordered composition pass. */
  compositionFallback: boolean;
};

// Structural checks keep this entry independent of the renderer implementations and their bundle sizes.
type Surface = Renderer & {
  renderers?: Surface[];
  usingCompositionFallback?: boolean;
  gl?: unknown;
  stylesheet?: unknown;
  container?: HTMLElement;
  loadingQueue?: unknown[];
  tileRequestQueue?: unknown[];
  imagesPending?: number;
  imagesLoaded?: number;
  tasksRunning?: number;
  firstMeaningfulPaint?: boolean;
  inFlightImageLoads?: { size: number };
  hostCache?: { size: number; calculatedSize?: number };
  textureCache?: { size: number };
  textureCacheBytes?: number;
};

function activeRenderer(runtime: Runtime) {
  let surface: Surface = runtime.renderer;
  let compositionFallback = false;
  while (surface.renderers?.length) {
    compositionFallback ||= !!surface.usingCompositionFallback;
    surface = surface.renderers[0];
  }
  const primary: RendererStatus['primary'] =
    'gl' in surface ? 'webgl' : 'stylesheet' in surface && 'container' in surface ? 'dom' : 'canvas';
  return { primary, compositionFallback };
}

export function getRendererStatus(runtime: Runtime, requested: RendererChoice): RendererStatus {
  const { primary, compositionFallback } = activeRenderer(runtime);
  return {
    requested,
    primary,
    compositionFallback,
    fallback: (requested === 'webgl' || requested === 'auto') && primary !== 'webgl',
  };
}

/** Report the initial renderer and only subsequent changes. Does not keep demand rendering awake. */
export function observeRenderer(
  runtime: Runtime,
  requested: RendererChoice,
  onChange: (status: RendererStatus) => void
) {
  let last: RendererStatus | undefined;
  const update = () => {
    const status = getRendererStatus(runtime, requested);
    if (last?.primary === status.primary && last.compositionFallback === status.compositionFallback) return;
    last = status;
    onChange(status);
  };
  update();
  return runtime.registerHook('useAfterFrame', update, { continuous: false });
}

function surfaces(renderer: Surface): Surface[] {
  return renderer.renderers ? renderer.renderers.flatMap(surfaces) : [renderer];
}

export function getRendererSummary(runtime: Runtime) {
  const renderers = surfaces(runtime.renderer);
  return {
    rendererTypes: renderers.map((renderer) => renderer.constructor.name || 'UnknownRenderer'),
    canvas: renderers
      .filter((renderer) => renderer.loadingQueue)
      .map((renderer) => ({
        type: renderer.constructor.name || 'CanvasRenderer',
        loadingQueue: renderer.loadingQueue!.length,
        imagesPending: renderer.imagesPending ?? 0,
        imagesLoaded: renderer.imagesLoaded ?? 0,
        tasksRunning: renderer.tasksRunning ?? 0,
        firstMeaningfulPaint: !!renderer.firstMeaningfulPaint,
        requests: renderer.inFlightImageLoads?.size ?? 0,
        tiles: renderer.hostCache?.size ?? 0,
        bytes: renderer.hostCache?.calculatedSize,
      })),
    webgl: renderers
      .filter((renderer) => 'gl' in renderer)
      .map((renderer) => ({
        type: renderer.constructor.name || 'WebGLRenderer',
        loadingQueue: renderer.tileRequestQueue?.length ?? 0,
        requests: renderer.inFlightImageLoads?.size ?? 0,
        tiles: renderer.textureCache?.size ?? 0,
        bytes: renderer.textureCacheBytes,
      })),
  };
}
export type RendererSummary = ReturnType<typeof getRendererSummary>;

/** Snapshot of renderer activity. Counts include both the primary and parity surfaces. */
export function getDiagnostics(runtime: Runtime) {
  const summary = getRendererSummary(runtime);
  const layers = [...summary.canvas, ...summary.webgl];
  return {
    ...activeRenderer(runtime),
    ...summary,
    frame: runtime.debugFrame,
    idle: runtime.idle,
    ready: runtime.getReadyState().ready,
    requests: layers.reduce((n, s) => n + s.requests, 0),
    queued: layers.reduce((n, s) => n + s.loadingQueue, 0),
    tiles: layers.reduce((n, s) => n + s.tiles, 0),
    cacheBytes: layers.reduce((n, s) => n + (s.bytes ?? 0), 0),
  };
}
export type AtlasDiagnostics = ReturnType<typeof getDiagnostics>;
