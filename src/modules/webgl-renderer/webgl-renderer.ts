import { createTileKey } from '../shared/tile-key';
import { mapPoint } from '../../core/container-geometry';
import type { LayerContext } from '../comparison/geometry';
import type { PaintSelectionOptions } from '../../world-objects/paint';
import type { Strand } from '@atlas-viewer/dna';
import type { Box } from '../../objects/box';
import type { Renderer } from '../../renderer/renderer';
import type { HookOptions } from '../../renderer/runtime';
import { ImageTexture } from '../../spacial-content/image-texture';
import { SingleImage } from '../../spacial-content/single-image';
import type { SpacialContent } from '../../spacial-content/spacial-content';
import { TiledImage } from '../../spacial-content/tiled-image';
import type { PositionPair } from '../../types';
import type { World } from '../../world';
import type { Paint } from '../../world-objects/paint';
import { buildCssFilter } from '../shared/build-css-filter';
import type { AtlasImageLoadErrorEvent } from '../shared/image-load-events';
import { getRetryDelayMs, type ImageLoadingConfig, resolveImageLoadingConfig } from '../shared/image-loading-config';
import { ImageRequestPool, isImageRequestCancelledError } from '../shared/image-request-pool';
import type { ImageResourceStore } from '../shared/image-resource-store';
import type { AtlasWebGLFallbackEvent } from './types';
import { prepareWebGLComposition, projectComposedTile, type WebGLComposition } from './webgl-composition';
import { isWebGLCompositionImageCandidate, isWebGLImageFastPathCandidate } from './webgl-eligibility';

export type { AtlasWebGLFallbackEvent, AtlasWebGLFallbackReason } from './types';

export type WebGLRendererOptions = {
  dpi?: number;
  onFatalImageError?: (event: AtlasWebGLFallbackEvent) => void;
  onImageError?: (event: AtlasImageLoadErrorEvent) => void;
  imageLoading?: Partial<ImageLoadingConfig>;
  imageResourceStore?: ImageResourceStore;
  fallbackOnImageLoadError?: boolean;
  readiness?: 'first-meaningful-paint' | 'immediate';
  maxTextureCacheBytes?: number;
};

type WebGLTileRequest = {
  key: string;
  tileKey: string;
  requestKey: string;
  paint: SingleImage | TiledImage;
  index: number;
  url: string;
  priority: number;
  scale: number;
  prefetch: boolean;
};

type WebGLTileLoadingState = {
  state: 'idle' | 'queued' | 'loading' | 'decoded' | 'error';
  attempts?: number;
  nextRetryAt?: number;
  lastRequestKey?: string;
  cancelledAt?: number;
  error?: unknown;
  url?: string;
  requestedAt?: number;
  skipFade?: boolean;
  fadeStartedAt?: number;
  textureBytes?: number;
};

type InFlightTileLoad = {
  tileKey: string;
  requestKey: string;
  consumerId: string;
  paint: SingleImage | TiledImage;
  index: number;
  release: (opts?: { silent?: boolean }) => void;
};

type ScissorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type TextureCacheEntry = {
  texture: WebGLTexture;
  paint: SingleImage | TiledImage | ImageTexture | Box;
  index?: number;
  tileKey?: string;
  bytes: number;
};

const DEFAULT_TEXTURE_CACHE_BYTES = 256 * 1024 * 1024;

export class WebGLRenderer implements Renderer {
  readonly supportsViewportClip = true;
  readonly supportsCompositionContext = true;
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  options: WebGLRendererOptions;
  fatalImageError?: AtlasWebGLFallbackEvent;

  program: WebGLProgram;
  fragmentShader: WebGLShader;
  vertexShader: WebGLShader;

  rectBuffer: Float32Array;

  // language=GLSL
  fragmentShaderSource = `
    precision mediump float;

    uniform sampler2D u_image;
    uniform float u_alpha;
    uniform float u_viewClip;
    uniform vec4 u_comparison;
    uniform vec2 u_comparisonViewport;
    uniform vec2 u_clipMin;
    uniform vec2 u_clipMax;
    varying vec2 v_position;
    varying vec2 v_texCoord;

    void main() {
        if (u_viewClip > 0.5 && (any(lessThan(v_position, u_clipMin)) || any(greaterThan(v_position, u_clipMax)))) discard;
        vec2 screen = vec2(gl_FragCoord.x, u_comparisonViewport.y - gl_FragCoord.y) / u_comparisonViewport.x;
        float comparisonDistance = dot(screen, u_comparison.xy) - u_comparison.z;
        if (u_comparison.w > 0.5 && comparisonDistance >= 0.0) discard;
        if (u_comparison.w < -0.5 && comparisonDistance < 0.0) discard;
        vec4 color = texture2D(u_image, v_texCoord);
        gl_FragColor = vec4(color.rgb, color.a * u_alpha);
    }
  `;

  // language=GLSL
  vertexShaderSource = `
    attribute vec2 a_position;
    uniform vec2 u_resolution;
    uniform vec2 u_viewCenter;
    uniform vec2 u_viewAngle;
    uniform float u_viewFlip;
    varying vec2 v_position;
    varying vec4 v_color;
    uniform sampler2D u_texture;

    attribute vec2 a_texCoord;
    varying vec2 v_texCoord;

    void main() {

        // convert the position from pixels to 0.0 to 1.0
        v_position = a_position;
        vec2 p = a_position - u_viewCenter;
        vec2 rotated = vec2(p.x * u_viewAngle.x - p.y * u_viewAngle.y, p.x * u_viewAngle.y + p.y * u_viewAngle.x);
        rotated.x *= u_viewFlip;
        vec2 zeroToOne = (rotated + u_viewCenter) / u_resolution;

        // convert from 0->1 to 0->2
        vec2 zeroToTwo = zeroToOne * 2.0;

        // convert from 0->2 to -1->+1 (clip space)
        vec2 clipSpace = zeroToTwo - 1.0;

        gl_Position = vec4(clipSpace * vec2(1, -1), 0, 1);

        v_texCoord = a_texCoord;
    }
  `;

  attributes: {
    position: number;
    texCoord: number;
  };
  uniforms: {
    comparison: WebGLUniformLocation | null;
    comparisonViewport: WebGLUniformLocation | null;
    viewCenter: WebGLUniformLocation | null;
    viewAngle: WebGLUniformLocation | null;
    viewFlip: WebGLUniformLocation | null;
    viewClip: WebGLUniformLocation | null;
    clipMin: WebGLUniformLocation | null;
    clipMax: WebGLUniformLocation | null;
    resolution: WebGLUniformLocation | null;
    texture: WebGLUniformLocation | null;
    alpha: WebGLUniformLocation | null;
  };
  buffers: {
    position: WebGLBuffer;
    texCoord: WebGLBuffer;
  };
  rendererPosition: DOMRect;
  dpi: number;
  maxConcurrentTasks = 6;
  maxPrefetchPerFrame = 8;
  imageLoadingConfig: ImageLoadingConfig;
  imageRequestPool: ImageRequestPool;
  framePrefetchCount = 0;
  loadingCount = 0;
  hasTilesFading = false;
  firstMeaningfulPaint = false;
  frameSawFastPathCandidate = false;
  requiresRepaint = true;
  tileRequestQueue: WebGLTileRequest[] = [];
  queuedTileRequestKeys = new Set<string>();
  inFlightImageLoads = new Map<string, InFlightTileLoad>();
  requiredTileKeys = new Set<string>();
  requiredPrefetchTileKeys = new Set<string>();
  imagePaints = new Set<SingleImage | TiledImage>();
  requestGeneration = 0;
  private idle = false;
  private contextLost = false;
  private resetGeneration = 0;
  private requestRender?: () => void;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private retryAt = Infinity;
  textureCache = new Map<WebGLTexture, TextureCacheEntry>();
  textureCacheBytes = 0;
  activeTextures = new Set<WebGLTexture>();
  webglHostPaints = new Set<SingleImage | TiledImage | ImageTexture | Box>();
  maxTextureCacheBytes: number;
  disposed = false;
  frameCounter = 0;
  pendingTileReveals = new Map<
    string,
    {
      paint: SingleImage | TiledImage;
      index: number;
      queuedFrame: number;
    }
  >();
  activeLayerScissorRect: ScissorRect | undefined;
  private activeComposition?: WebGLComposition;
  private skipComposedLayer = false;
  private compositionBuffer = new Float32Array(24);
  onContextLost = (event: Event) => {
    event.preventDefault();
    this.contextLost = true;
    this.reset();
    this.emitFatalImageError({
      reason: 'webgl-context-lost',
      error: event,
    });
  };

  constructor(canvas: HTMLCanvasElement, options?: WebGLRendererOptions) {
    this.canvas = canvas;
    this.rendererPosition = canvas.getBoundingClientRect();
    this.options = options || {};
    this.maxTextureCacheBytes = Math.max(0, options?.maxTextureCacheBytes ?? DEFAULT_TEXTURE_CACHE_BYTES);
    this.imageLoadingConfig = resolveImageLoadingConfig(this.options.imageLoading);
    this.maxConcurrentTasks = this.imageLoadingConfig.maxConcurrentRequests;
    this.maxPrefetchPerFrame = this.imageLoadingConfig.maxPrefetchPerFrame;
    this.imageRequestPool = new ImageRequestPool({
      timeoutMs: this.imageLoadingConfig.timeoutMs,
      resourceStore: this.options.imageResourceStore,
      crossOrigin: 'anonymous',
      useFetch: true,
      // Uploaded textures already retain the pixels needed for rendering.
      cache: false,
    });

    const gl = canvas.getContext('webgl2');
    if (!gl) {
      this.emitFatalImageError({
        reason: 'webgl-context-unavailable',
        error: new Error('WebGL2 context unavailable'),
      });
      throw new Error('WebGL2 context unavailable');
    }
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', this.onContextLost as EventListener);

    this.fragmentShader = this.createShader(this.gl.FRAGMENT_SHADER, this.fragmentShaderSource);
    this.vertexShader = this.createShader(this.gl.VERTEX_SHADER, this.vertexShaderSource);
    this.program = this.createProgram(this.vertexShader, this.fragmentShader);
    this.dpi = options?.dpi || 1;

    // Shader locations.
    this.attributes = {
      position: this.gl.getAttribLocation(this.program, 'a_position'),
      texCoord: this.gl.getAttribLocation(this.program, 'a_texCoord'),
    };
    this.uniforms = {
      comparison: this.gl.getUniformLocation(this.program, 'u_comparison'),
      comparisonViewport: this.gl.getUniformLocation(this.program, 'u_comparisonViewport'),
      viewCenter: this.gl.getUniformLocation(this.program, 'u_viewCenter'),
      viewAngle: this.gl.getUniformLocation(this.program, 'u_viewAngle'),
      viewFlip: this.gl.getUniformLocation(this.program, 'u_viewFlip'),
      viewClip: this.gl.getUniformLocation(this.program, 'u_viewClip'),
      clipMin: this.gl.getUniformLocation(this.program, 'u_clipMin'),
      clipMax: this.gl.getUniformLocation(this.program, 'u_clipMax'),
      resolution: this.gl.getUniformLocation(this.program, 'u_resolution'),
      texture: this.gl.getUniformLocation(this.program, 'u_texture'),
      alpha: this.gl.getUniformLocation(this.program, 'u_alpha'),
    };

    this.buffers = {
      position: this.createArrayBuffer(),
      texCoord: this.createArrayBuffer(new Float32Array([0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0, 1.0])),
    };

    this.rectBuffer = new Float32Array(12);

    // Resize step.
    this.resize();

    this.gl.viewport(0, 0, this.gl.canvas.width, this.gl.canvas.height);
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);

    this.gl.useProgram(this.program);
    this.gl.enableVertexAttribArray(this.attributes.position);
    this.gl.enable(this.gl.BLEND);
    this.gl.blendFuncSeparate(
      this.gl.SRC_ALPHA,
      this.gl.ONE_MINUS_SRC_ALPHA,
      this.gl.ONE,
      this.gl.ONE_MINUS_SRC_ALPHA
    );

    if (this.isImmediateReadiness()) {
      this.firstMeaningfulPaint = true;
    }
  }

  private isImmediateReadiness() {
    return this.options.readiness === 'immediate';
  }

  emitFatalImageError(event: Omit<AtlasWebGLFallbackEvent, 'from' | 'to'>) {
    if (this.fatalImageError) {
      return;
    }
    const fullEvent: AtlasWebGLFallbackEvent = {
      from: 'webgl',
      to: 'canvas',
      ...event,
    };
    this.fatalImageError = fullEvent;
    if (this.options.onFatalImageError) {
      this.options.onFatalImageError(fullEvent);
    }
  }

  resize() {
    this.resizeCanvasToDisplaySize();
    this.gl.viewport(0, 0, this.gl.canvas.width, this.gl.canvas.height);
    this.rendererPosition = this.canvas.getBoundingClientRect();
  }

  isReady() {
    if (this.contextLost || this.disposed) return false;
    if (this.isImmediateReadiness()) {
      return true;
    }

    if (this.firstMeaningfulPaint) {
      return true;
    }

    if (!this.frameSawFastPathCandidate) {
      return (
        this.tileRequestQueue.length === 0 &&
        this.loadingCount === 0 &&
        this.inFlightImageLoads.size === 0 &&
        this.pendingTileReveals.size === 0
      );
    }

    return false;
  }

  preloadImages(urls: readonly string[], options?: { signal?: AbortSignal }) {
    return this.imageRequestPool.preload(urls, options);
  }

  private viewRotation = 0;
  private viewFlip = false;

  beforeFrame(world: World, delta: number, target: Strand, options: HookOptions) {
    if (this.contextLost || this.disposed) return;
    this.retryAt = Infinity;
    this.activeTextures.clear();
    this.hasTilesFading = false;
    this.requiresRepaint = false;
    this.frameSawFastPathCandidate = false;
    this.framePrefetchCount = 0;
    this.frameCounter += 1;
    this.requiredTileKeys.clear();
    this.requiredPrefetchTileKeys.clear();
    this.flushTileRevealBatch();

    this.viewRotation = options.viewRotation || 0;
    this.viewFlip = !!options.viewFlip;
    this.gl.uniform1f(this.uniforms.viewFlip, this.viewFlip ? -1 : 1);
    const angle = this.viewRotation * Math.PI / 180;
    this.gl.uniform2f(this.uniforms.viewAngle, Math.cos(angle), Math.sin(angle));
    this.gl.uniform2f(this.uniforms.viewCenter, options.viewCenter?.x || 0, options.viewCenter?.y || 0);
    this.gl.uniform1f(this.uniforms.viewClip, 0);
    const filter = buildCssFilter(options);
    if (this.canvas.style.filter !== filter) {
      this.canvas.style.filter = filter;
    }

    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    this.gl.disable(this.gl.SCISSOR_TEST);
    this.activeLayerScissorRect = undefined;
    this.activeComposition = undefined;
    this.skipComposedLayer = false;

    this.gl.vertexAttribPointer(this.attributes.position, 2, this.gl.FLOAT, false, 0, 0);
    // Runtime coordinates are in CSS pixels, so keep shader resolution in CSS pixel space.
    this.gl.uniform2f(this.uniforms.resolution, this.gl.canvas.width / this.dpi, this.gl.canvas.height / this.dpi);
    if (this.lastResize > 1000) {
      this.lastResize = 0;
      this.resizeCanvasToDisplaySize();
    }
    this.lastResize += delta;
  }

  lastResize = 0;

  private getCompositeRenderOptions(paint: SingleImage | TiledImage) {
    return paint.__parent?.renderOptions;
  }

  private shouldClipLayerToBounds(paint: SpacialContent): boolean {
    if (!(paint instanceof SingleImage || paint instanceof TiledImage)) {
      return false;
    }
    return !!this.getCompositeRenderOptions(paint)?.clipToBounds;
  }

  private getBoundsFromPoints(points: Strand): { x: number; y: number; width: number; height: number } | undefined {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < points.length; i += 5) {
      if (!points[i]) {
        continue;
      }
      minX = Math.min(minX, points[i + 1]);
      minY = Math.min(minY, points[i + 2]);
      maxX = Math.max(maxX, points[i + 3]);
      maxY = Math.max(maxY, points[i + 4]);
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return undefined;
    }
    if (maxX <= minX || maxY <= minY) {
      return undefined;
    }
    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY,
    };
  }

  private toScissorRect(bounds: { x: number; y: number; width: number; height: number }): ScissorRect | undefined {
    const canvasWidthCss = this.gl.canvas.width / this.dpi;
    const canvasHeightCss = this.gl.canvas.height / this.dpi;

    const x1 = Math.max(0, Math.min(canvasWidthCss, bounds.x));
    const y1 = Math.max(0, Math.min(canvasHeightCss, bounds.y));
    const x2 = Math.max(0, Math.min(canvasWidthCss, bounds.x + bounds.width));
    const y2 = Math.max(0, Math.min(canvasHeightCss, bounds.y + bounds.height));
    if (x2 <= x1 || y2 <= y1) {
      return undefined;
    }

    let scissorX = Math.floor(x1 * this.dpi);
    let scissorY = Math.floor((canvasHeightCss - y2) * this.dpi);
    let scissorWidth = Math.ceil((x2 - x1) * this.dpi);
    let scissorHeight = Math.ceil((y2 - y1) * this.dpi);

    if (scissorX < 0) {
      scissorWidth += scissorX;
      scissorX = 0;
    }
    if (scissorY < 0) {
      scissorHeight += scissorY;
      scissorY = 0;
    }
    scissorWidth = Math.min(scissorWidth, this.gl.canvas.width - scissorX);
    scissorHeight = Math.min(scissorHeight, this.gl.canvas.height - scissorY);
    if (scissorWidth <= 0 || scissorHeight <= 0) {
      return undefined;
    }

    return {
      x: scissorX,
      y: scissorY,
      width: scissorWidth,
      height: scissorHeight,
    };
  }

  prepareLayer(paint: SpacialContent, points?: Strand, context?: LayerContext) {
    if (this.contextLost || this.disposed) return;
    const clip = context?.viewportClip;
    this.gl.uniform4f(this.uniforms.comparison, clip?.normal.x || 0, clip?.normal.y || 0, clip?.distance || 0, clip ? (clip.side === 'first' ? 1 : -1) : 0);
    this.gl.uniform2f(this.uniforms.comparisonViewport, this.dpi, this.canvas.height);
    this.activeLayerScissorRect = undefined;
    this.gl.uniform1f(this.uniforms.viewClip, 0);
    const bounds = points && this.shouldClipLayerToBounds(paint) ? this.getBoundsFromPoints(points) : undefined;
    this.activeComposition = undefined;
    this.skipComposedLayer = false;
    if (context?.composition) {
      if (isWebGLCompositionImageCandidate(paint) && context.composition.opacity > 0 && paint.style?.opacity !== 0) {
        this.activeComposition = prepareWebGLComposition(context.composition, bounds);
      }
      if (!this.activeComposition) {
        this.skipComposedLayer = true;
        return;
      }
      // Clipping a convex polygon by a half-plane adds at most one vertex.
      const capacity = (2 + this.activeComposition.edges.length) * 3 * 4;
      if (this.compositionBuffer.length < capacity) this.compositionBuffer = new Float32Array(capacity);
    } else if (bounds && (this.viewRotation || this.viewFlip)) {
      this.gl.uniform1f(this.uniforms.viewClip, 1);
      this.gl.uniform2f(this.uniforms.clipMin, bounds.x, bounds.y);
      this.gl.uniform2f(this.uniforms.clipMax, bounds.x + bounds.width, bounds.y + bounds.height);
    } else if (bounds) {
      const scissorRect = this.toScissorRect(bounds) ?? { x: 0, y: 0, width: 0, height: 0 };
      this.activeLayerScissorRect = scissorRect;
      this.gl.enable(this.gl.SCISSOR_TEST);
      this.gl.scissor(scissorRect.x, scissorRect.y, scissorRect.width, scissorRect.height);
    }

    if (!paint.__host || !paint.__host.webgl) {
      if ((paint instanceof SingleImage || paint instanceof TiledImage) &&
          (this.activeComposition || isWebGLImageFastPathCandidate(paint, 0))) {
        this.createImageHost(paint);
      }
      if (paint instanceof ImageTexture) {
        this.createTextureHost(paint);
      }
    }
    if (paint instanceof SingleImage || paint instanceof TiledImage) {
      this.imagePaints.add(paint);
    }
  }

  createTextureHost(paint: ImageTexture | Box) {
    this.webglHostPaints.add(paint);
    paint.__host = paint.__host ? paint.__host : {};

    const gl = this.gl;
    const texture = this.gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    let lastImage;

    if (paint instanceof ImageTexture) {
      const initial = paint.getTexture();
      if (initial.source) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, initial.source);
        } catch (error) {
          this.emitFatalImageError({
            reason: 'teximage-security',
            contentId: paint.id,
            error,
          });
        }
      }
      lastImage = initial;
    } else {
      // @todo draw box and set webgl.updateTexture function.
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);

    paint.__host.webgl = {
      height: paint.height,
      width: paint.width,
      texture,
      lastImage,
      dispose: () => {
        const current = paint.__host?.webgl?.texture;
        const entry = current && this.textureCache.get(current);
        if (entry) this.releaseTexture(entry);
        else if (current) this.gl.deleteTexture(current);
        this.webglHostPaints.delete(paint);
      },
    };
    if (texture) this.registerTexture(texture, paint, undefined, lastImage?.source);
  }

  createImageHost(paint: SingleImage | TiledImage) {
    this.webglHostPaints.add(paint);
    const textures = [...new Array(paint.points.length / 5)];

    paint.__host = paint.__host ? paint.__host : {};

    paint.__host.webgl = {
      dispose: () => {
        this.tileRequestQueue = this.tileRequestQueue.filter((request) => {
          if (request.paint !== paint) return true;
          this.queuedTileRequestKeys.delete(request.key);
          return false;
        });
        for (const [key, request] of this.inFlightImageLoads) {
          if (request.paint === paint) this.releaseInFlightTileLoad(key, { silent: true });
        }
        for (const [key, pending] of this.pendingTileReveals) {
          if (pending.paint === paint) this.pendingTileReveals.delete(key);
        }
        for (const index of [...paint.__host.webgl.loading]) this.removeLoadingIndex(paint, index);
        for (const texture of textures) {
          const entry = texture && this.textureCache.get(texture);
          if (entry) this.releaseTexture(entry);
          else if (texture) this.gl.deleteTexture(texture);
        }
        this.imagePaints.delete(paint);
        this.webglHostPaints.delete(paint);
      },
      isTileLoaded: (index: number) =>
        !!paint.__host.webgl.textures[index] &&
        this.getFadeAlpha(paint, index, this.isLayerActive(paint)) === 1,
      height: paint.height,
      width: paint.width,
      textures,
      loading: [],
      loaded: [],
      loadedAt: [],
      tileState: {},
      lastLevelRendered: -1,
      onLoad: (index: number, image: any) => {
        if (this.contextLost || this.disposed) return;
        const gl = this.gl;
        const texture = this.gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        } catch (error) {
          this.emitFatalImageError({
            reason: 'teximage-security',
            imageUrl: paint.getImageUrl ? paint.getImageUrl(index) : undefined,
            contentId: paint.id,
            tileIndex: index,
            error,
          });
          if (texture) gl.deleteTexture(texture);
          this.removeLoadingIndex(paint, index);
          return;
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        const previous = paint.__host.webgl.textures[index];
        const oldEntry = previous && this.textureCache.get(previous);
        if (oldEntry) this.releaseTexture(oldEntry);
        paint.__host.webgl.textures[index] = texture;
        if (texture) this.registerTexture(texture, paint, index, image);
        paint.__host.webgl.loaded.push(index);
        paint.__host.webgl.loadedAt[index] = undefined;
        this.setTileState(paint, index, {
          ...this.getTileState(paint, index),
          state: 'decoded',
          attempts: 0,
          nextRetryAt: undefined,
          error: undefined,
        });
        this.enqueueTileReveal(this.getTileKey(paint, index), paint, index);
        this.requiresRepaint = true;
        this.removeLoadingIndex(paint, index);
      },
    };
  }

  private createManagedTexture(): WebGLTexture {
    const texture = this.gl.createTexture();
    if (!texture) {
      throw new Error('Cannot create texture');
    }
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    return texture;
  }

  private getTextureBytes(paint: SingleImage | TiledImage | ImageTexture | Box, index?: number, source?: TexImageSource) {
    const points = typeof index === 'number' ? paint.display?.points : undefined;
    const pointIndex = (index ?? 0) * 5;
    const fallbackWidth = points ? points[pointIndex + 3] - points[pointIndex + 1] : paint.width;
    const fallbackHeight = points ? points[pointIndex + 4] - points[pointIndex + 2] : paint.height;
    const width = source && (
      'naturalWidth' in source ? source.naturalWidth :
      'videoWidth' in source ? source.videoWidth :
      'displayWidth' in source ? source.displayWidth : source.width
    );
    const height = source && (
      'naturalHeight' in source ? source.naturalHeight :
      'videoHeight' in source ? source.videoHeight :
      'displayHeight' in source ? source.displayHeight : source.height
    );
    return Math.max(1, (width || fallbackWidth || 0) * (height || fallbackHeight || 0) * 4);
  }

  private registerTexture(
    texture: WebGLTexture,
    paint: SingleImage | TiledImage | ImageTexture | Box,
    index?: number,
    source?: TexImageSource
  ) {
    if (this.textureCache.has(texture)) return;
    const tileKey = typeof index === 'number' ? this.getTileKey(paint as SingleImage | TiledImage, index) : undefined;
    const bytes = this.getTextureBytes(paint, index, source);
    this.textureCache.set(texture, { texture, paint, index, tileKey, bytes });
    this.textureCacheBytes += bytes;
  }

  private touchTexture(texture: WebGLTexture) {
    const entry = this.textureCache.get(texture);
    if (entry) {
      this.textureCache.delete(texture);
      this.textureCache.set(texture, entry);
    }
    this.activeTextures.add(texture);
  }

  private evictTextures() {
    for (const entry of this.textureCache.values()) {
      if (this.textureCacheBytes <= this.maxTextureCacheBytes) break;
      if (!this.activeTextures.has(entry.texture)) this.releaseTexture(entry);
    }
  }

  private releaseTexture(entry: TextureCacheEntry) {
    if (!this.textureCache.delete(entry.texture)) {
      return;
    }
    this.textureCacheBytes = Math.max(0, this.textureCacheBytes - entry.bytes);
    if (typeof this.gl.deleteTexture === 'function') {
      this.gl.deleteTexture(entry.texture);
    }
    const host = entry.paint.__host?.webgl;
    if (!host) {
      return;
    }
    if (typeof entry.index !== 'number') {
      if (host.texture === entry.texture) {
        host.texture = undefined;
        host.lastImage = undefined;
      }
      return;
    }
    if (host.textures?.[entry.index] === entry.texture) {
      host.textures[entry.index] = undefined;
    }
    if (host.loaded) {
      host.loaded = host.loaded.filter((index: number) => index !== entry.index);
    }
    if (host.loadedAt) {
      host.loadedAt[entry.index] = undefined;
    }
    this.setTileState(entry.paint as SingleImage | TiledImage, entry.index, {
      ...this.getTileState(entry.paint as SingleImage | TiledImage, entry.index),
      state: 'idle',
      fadeStartedAt: undefined,
    });
    if (entry.tileKey) {
      this.pendingTileReveals.delete(entry.tileKey);
    }
  }

  private releaseAllTextures() {
    for (const entry of [...this.textureCache.values()]) {
      this.releaseTexture(entry);
    }
    this.activeTextures.clear();
    for (const paint of this.webglHostPaints) {
      if (paint.__host?.webgl) {
        delete paint.__host.webgl;
      }
    }
    this.webglHostPaints.clear();
  }

  removeLoadingIndex(paint: SpacialContent, index: number) {
    if (!paint.__host?.webgl?.loading) {
      return;
    }
    const loadingIndex = paint.__host.webgl.loading.indexOf(index);
    if (loadingIndex !== -1) {
      paint.__host.webgl.loading.splice(loadingIndex, 1);
      this.loadingCount = Math.max(0, this.loadingCount - 1);
      this.requiresRepaint = true;
    }
  }

  private readonly getTileKey = createTileKey();

  private nextRequestKey(tileKey: string): string {
    this.requestGeneration += 1;
    return `${tileKey}::${this.requestGeneration}`;
  }

  private getTileState(paint: SingleImage | TiledImage, index: number): WebGLTileLoadingState {
    const host = paint.__host?.webgl;
    if (!host) {
      return { state: 'idle' };
    }
    if (!host.tileState) {
      host.tileState = {};
    }
    if (!host.tileState[index]) {
      host.tileState[index] = { state: 'idle' };
    }
    return host.tileState[index] as WebGLTileLoadingState;
  }

  private setTileState(paint: SingleImage | TiledImage, index: number, state: WebGLTileLoadingState) {
    const host = paint.__host?.webgl;
    if (!host) {
      return;
    }
    if (!host.tileState) {
      host.tileState = {};
    }
    host.tileState[index] = state;
  }

  private markTileRequired(tileKey: string, prefetch: boolean) {
    if (prefetch) {
      this.requiredPrefetchTileKeys.add(tileKey);
      return;
    }
    this.requiredTileKeys.add(tileKey);
  }

  private isTileRequired(tileKey: string): boolean {
    return this.requiredTileKeys.has(tileKey) || this.requiredPrefetchTileKeys.has(tileKey);
  }

  private shouldSkipFade(tileState: WebGLTileLoadingState | undefined, now = performance.now()): boolean {
    if (typeof tileState?.requestedAt !== 'number') {
      return false;
    }
    return now - tileState.requestedAt <= this.imageLoadingConfig.skipFadeIfLoadedWithinMs;
  }

  private enqueueTileReveal(tileKey: string, paint: SingleImage | TiledImage, index: number) {
    const now = performance.now();
    if (this.imageLoadingConfig.revealDelayFrames === 0 && this.imageLoadingConfig.revealBatchWindowFrames === 0) {
      if (paint.__host?.webgl?.loadedAt) {
        paint.__host.webgl.loadedAt[index] = now;
      }
      const state = this.getTileState(paint, index);
      this.setTileState(paint, index, {
        ...state,
        skipFade: this.shouldSkipFade(state, now),
      });
      return;
    }

    this.pendingTileReveals.set(tileKey, {
      paint,
      index,
      queuedFrame: this.frameCounter,
    });
  }

  private flushTileRevealBatch() {
    if (this.pendingTileReveals.size === 0) {
      return;
    }

    const delay = this.imageLoadingConfig.revealDelayFrames;
    const windowFrames = this.imageLoadingConfig.revealBatchWindowFrames;
    const now = performance.now();

    const entries = [...this.pendingTileReveals.entries()].sort((a, b) => a[1].queuedFrame - b[1].queuedFrame);
    let cursor = 0;

    while (cursor < entries.length) {
      const first = entries[cursor];
      if (this.frameCounter - first[1].queuedFrame < delay) {
        break;
      }

      const cutoffFrame = first[1].queuedFrame + windowFrames;
      while (cursor < entries.length && entries[cursor][1].queuedFrame <= cutoffFrame) {
        const [tileKey, pending] = entries[cursor];
        const host = pending.paint.__host?.webgl;
        const state = this.getTileState(pending.paint, pending.index);
        if (host?.loadedAt && state.state === 'decoded' && host.loadedAt[pending.index] === undefined) {
          host.loadedAt[pending.index] = now;
          this.setTileState(pending.paint, pending.index, {
            ...state,
            skipFade: this.shouldSkipFade(state, now),
          });
        }
        this.pendingTileReveals.delete(tileKey);
        cursor += 1;
      }
    }
  }

  private emitImageError(event: Omit<AtlasImageLoadErrorEvent, 'renderer'>) {
    if (this.options.onImageError) {
      this.options.onImageError({
        renderer: 'webgl',
        ...event,
      });
    }
  }

  private releaseInFlightTileLoad(tileKey: string, opts: { silent?: boolean } = {}) {
    const inFlight = this.inFlightImageLoads.get(tileKey);
    if (!inFlight) {
      return;
    }
    inFlight.release(opts);
    this.inFlightImageLoads.delete(tileKey);
  }

  private pruneStaleTileWork() {
    this.tileRequestQueue = this.tileRequestQueue.filter((request) => {
      if (this.isTileRequired(request.tileKey)) {
        return true;
      }
      this.queuedTileRequestKeys.delete(request.key);
      const state = this.getTileState(request.paint, request.index);
      if (state.lastRequestKey === request.requestKey && state.state === 'queued') {
        this.setTileState(request.paint, request.index, {
          ...state,
          state: 'idle',
          cancelledAt: performance.now(),
        });
      }
      this.pendingTileReveals.delete(request.tileKey);
      return false;
    });

    for (const [tileKey, inFlight] of [...this.inFlightImageLoads.entries()]) {
      if (this.isTileRequired(tileKey)) {
        continue;
      }
      const state = this.getTileState(inFlight.paint, inFlight.index);
      if (state.lastRequestKey === inFlight.requestKey && state.state === 'loading') {
        this.setTileState(inFlight.paint, inFlight.index, {
          ...state,
          state: 'idle',
          cancelledAt: performance.now(),
        });
      }
      this.pendingTileReveals.delete(tileKey);
      this.removeLoadingIndex(inFlight.paint, inFlight.index);
      this.releaseInFlightTileLoad(tileKey, { silent: true });
    }
  }

  private getPrefetchRadius(paint: SingleImage | TiledImage): number {
    const options = this.getCompositeRenderOptions(paint);
    if (!options) {
      return 0;
    }
    if (typeof options.prefetchRadius === 'number') {
      return Math.max(0, options.prefetchRadius);
    }
    if (options.loadingBias === 'speed') {
      return 2;
    }
    if (options.loadingBias === 'data') {
      return 0;
    }
    return 1;
  }

  private isLayerActive(paint: SingleImage | TiledImage): boolean {
    const parent = paint.__parent as any;
    if (!parent) {
      return true;
    }
    if (typeof parent.isImageActive === 'function') {
      return !!parent.isImageActive(paint);
    }
    return true;
  }

  private shouldDrawLayer(paint: SingleImage | TiledImage, index: number, isActiveLayer: boolean): boolean {
    const policy = this.getCompositeRenderOptions(paint)?.layerPolicy || 'fallback-only';
    if (policy === 'active-only') {
      if (isActiveLayer) {
        return true;
      }
      const texture = paint.__host?.webgl?.texture
        ? paint.__host.webgl.texture
        : paint.__host?.webgl?.textures?.[index];
      return !!texture;
    }
    return true;
  }

  private getFadeAlpha(paint: SingleImage | TiledImage, index: number, isActiveLayer: boolean): number {
    if (this.getTileState(paint, index).skipFade) {
      return 1;
    }

    const isRevealDeferred =
      this.getTileState(paint, index).state === 'decoded' &&
      paint.__host?.webgl?.loadedAt?.[index] === undefined &&
      (this.imageLoadingConfig.revealDelayFrames > 0 || this.imageLoadingConfig.revealBatchWindowFrames > 0);
    if (isRevealDeferred) {
      return 0;
    }

    const options = this.getCompositeRenderOptions(paint);
    if (!options || !options.fadeInMs || options.fadeInMs <= 0) {
      return 1;
    }

    const fadeMs = options.fadeInMs;
    const now = performance.now();
    let fadeAlpha = 1;

    if (isActiveLayer && options.fadeOnLayerChange && options.layerPolicy !== 'active-only') {
      const parent = paint.__parent as any;
      if (parent && typeof parent.getImageActivatedAt === 'function') {
        const activatedAt = parent.getImageActivatedAt(paint);
        if (typeof activatedAt === 'number') {
          fadeAlpha = Math.min(fadeAlpha, Math.max(0, Math.min(1, (now - activatedAt) / fadeMs)));
        }
      }
    }

    const loadedAt = paint.__host?.webgl?.loadedAt?.[index];
    if (typeof loadedAt === 'number' && (isActiveLayer || options.fadeFallbackTiles)) {
      const tileState = this.getTileState(paint, index);
      if (tileState.fadeStartedAt === undefined) {
        tileState.fadeStartedAt = now;
      }
      fadeAlpha = Math.min(fadeAlpha, Math.max(0, Math.min(1, (now - tileState.fadeStartedAt) / fadeMs)));
    }

    return fadeAlpha;
  }

  private getCompositeOwner(paint?: SingleImage | TiledImage): unknown {
    const parent = paint?.__parent as any;
    return parent && parent.renderOptions ? parent : undefined;
  }

  private compareCompositeLoadPriority(
    aPaint?: SingleImage | TiledImage,
    bPaint?: SingleImage | TiledImage
  ): number {
    const aOwner = this.getCompositeOwner(aPaint);
    const bOwner = this.getCompositeOwner(bPaint);
    if (!aOwner || aOwner !== bOwner) {
      return 0;
    }

    const aScale = aPaint?.display.scale || 0;
    const bScale = bPaint?.display.scale || 0;
    return bScale - aScale;
  }

  private enqueueTileRequest(
    paint: SingleImage | TiledImage,
    index: number,
    priority: number,
    prefetch: boolean
  ): boolean {
    if (this.idle || !paint.getImageUrl || !paint.__host?.webgl) {
      return false;
    }

    const tileKey = this.getTileKey(paint, index);
    this.markTileRequired(tileKey, prefetch);

    const texture = paint.__host.webgl.texture ? paint.__host.webgl.texture : paint.__host.webgl.textures?.[index];
    if (texture) {
      return false;
    }

    if (paint.__host.webgl.loading && paint.__host.webgl.loading.indexOf(index) !== -1) {
      return false;
    }

    const tileState = this.getTileState(paint, index);
    const now = performance.now();
    if (tileState.nextRetryAt && tileState.nextRetryAt > now) {
      if (!prefetch && tileState.state !== 'error') this.retryAt = Math.min(this.retryAt, tileState.nextRetryAt);
      return false;
    }
    if (prefetch && !this.canPrefetchTexture(paint, index)) return false;

    const key = tileKey;
    if (this.queuedTileRequestKeys.has(key)) {
      return false;
    }

    const requestKey = this.nextRequestKey(tileKey);
    this.pendingTileReveals.delete(tileKey);
    this.setTileState(paint, index, {
      ...tileState,
      state: 'queued',
      requestedAt: now,
      lastRequestKey: requestKey,
      cancelledAt: undefined,
      error: undefined,
      skipFade: false,
    });

    this.tileRequestQueue.push({
      key,
      tileKey,
      requestKey,
      paint,
      index,
      url: paint.getImageUrl(index),
      priority,
      scale: paint.display.scale,
      prefetch,
    });
    this.queuedTileRequestKeys.add(key);
    return true;
  }

  private canPrefetchTexture(paint: SingleImage | TiledImage, index: number) {
    const bytes = this.getTileState(paint, index).textureBytes ?? this.getTextureBytes(paint, index);
    return this.textureCacheBytes + bytes <= this.maxTextureCacheBytes;
  }

  private schedulePrefetchNeighbours(paint: TiledImage, index: number, priority: number) {
    if (this.framePrefetchCount >= this.maxPrefetchPerFrame) {
      return;
    }

    const options = this.getCompositeRenderOptions(paint);
    if (options?.loadingBias === 'data') {
      return;
    }

    const radius = this.getPrefetchRadius(paint);
    if (radius <= 0 || !paint.renderColumns || !paint.renderRows) {
      return;
    }

    const x = index % paint.renderColumns;
    const y = Math.floor(index / paint.renderColumns);

    for (let ring = 1; ring <= radius; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) {
            continue;
          }

          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= paint.renderColumns || ny >= paint.renderRows) {
            continue;
          }

          const neighbourIndex = ny * paint.renderColumns + nx;
          if (this.enqueueTileRequest(paint, neighbourIndex, priority + ring * 1000, true)) {
            this.framePrefetchCount++;
            if (this.framePrefetchCount >= this.maxPrefetchPerFrame) {
              return;
            }
          }
        }
      }
    }
  }

  private processTileQueue() {
    if (this.idle || this.contextLost || this.disposed ||
        this.loadingCount >= this.maxConcurrentTasks || !this.tileRequestQueue.length) {
      return;
    }

    this.tileRequestQueue.sort((a, b) => {
      const aPrefetch = a.prefetch && !this.requiredTileKeys.has(a.tileKey);
      const bPrefetch = b.prefetch && !this.requiredTileKeys.has(b.tileKey);
      if (aPrefetch !== bPrefetch) return aPrefetch ? 1 : -1;
      const compositePriority = this.compareCompositeLoadPriority(a.paint, b.paint);
      if (compositePriority !== 0) {
        return compositePriority;
      }
      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }
      // Larger display scale is lower quality, and should load first.
      return b.scale - a.scale;
    });

    while (this.loadingCount < this.maxConcurrentTasks && this.tileRequestQueue.length) {
      const next = this.tileRequestQueue.shift() as WebGLTileRequest;
      this.queuedTileRequestKeys.delete(next.key);

      const host = next.paint.__host?.webgl;
      if (!host || !next.paint.getImageUrl) {
        continue;
      }

      const state = this.getTileState(next.paint, next.index);
      if (state.lastRequestKey !== next.requestKey) {
        continue;
      }

      const visible = this.requiredTileKeys.has(next.tileKey);
      if (next.prefetch && !visible && !this.canPrefetchTexture(next.paint, next.index)) {
        this.setTileState(next.paint, next.index, { ...state, state: 'idle' });
        continue;
      }
      const texture = host.texture ? host.texture : host.textures?.[next.index];
      if (texture) {
        continue;
      }
      if (host.loading && host.loading.indexOf(next.index) !== -1) {
        continue;
      }

      this.setTileState(next.paint, next.index, {
        ...state,
        state: 'loading',
        url: next.url,
        requestedAt: state.requestedAt || performance.now(),
      });
      host.loading.push(next.index);
      this.loadingCount++;

      const generation = this.resetGeneration;
      let settled = false;
      const consumerId = `${next.tileKey}::${next.requestKey}`;
      let acquired: Pick<ReturnType<ImageRequestPool['acquire']>, 'promise' | 'release'>;
      try {
        acquired = this.imageRequestPool.acquire(next.url, consumerId, next.prefetch && !visible ? 1 : 0);
      } catch (error) {
        acquired = { promise: Promise.reject(error), release: () => {} };
      }
      this.inFlightImageLoads.set(next.tileKey, {
        tileKey: next.tileKey,
        requestKey: next.requestKey,
        consumerId,
        paint: next.paint,
        index: next.index,
        release: acquired.release,
      });

      acquired.promise
        .then((image) => {
          if (this.inFlightImageLoads.get(next.tileKey)?.requestKey !== next.requestKey) return;
          settled = true;
          this.releaseInFlightTileLoad(next.tileKey, { silent: true });
          const currentState = this.getTileState(next.paint, next.index);
          if (currentState.lastRequestKey !== next.requestKey || currentState.state !== 'loading') {
            this.removeLoadingIndex(next.paint, next.index);
            return;
          }
          if (next.prefetch && !this.requiredTileKeys.has(next.tileKey)) {
            const textureBytes = this.getTextureBytes(next.paint, next.index, image);
            const fits = this.textureCacheBytes + textureBytes <= this.maxTextureCacheBytes;
            this.setTileState(next.paint, next.index, { ...currentState, textureBytes, state: fits ? 'loading' : 'idle' });
            if (!fits) {
              this.removeLoadingIndex(next.paint, next.index);
              return;
            }
          }
          next.paint.__host?.webgl?.onLoad(next.index, image);
        })
        .catch((error) => {
          if (this.inFlightImageLoads.get(next.tileKey)?.requestKey !== next.requestKey) return;
          settled = true;
          this.releaseInFlightTileLoad(next.tileKey, { silent: true });
          if (isImageRequestCancelledError(error)) {
            const cancelledState = this.getTileState(next.paint, next.index);
            if (cancelledState.lastRequestKey === next.requestKey) {
              this.setTileState(next.paint, next.index, {
                ...cancelledState,
                state: 'idle',
                cancelledAt: performance.now(),
              });
            }
            this.pendingTileReveals.delete(next.tileKey);
            this.removeLoadingIndex(next.paint, next.index);
            return;
          }

          const failedState = this.getTileState(next.paint, next.index);
          if (failedState.lastRequestKey !== next.requestKey) {
            this.removeLoadingIndex(next.paint, next.index);
            return;
          }

          const attempts = (failedState.attempts || 0) + 1;
          const willRetry = attempts < this.imageLoadingConfig.maxAttempts;
          const nextRetryAt = willRetry
            ? performance.now() + getRetryDelayMs(this.imageLoadingConfig, attempts)
            : performance.now() + this.imageLoadingConfig.errorRetryIntervalMs;

          this.setTileState(next.paint, next.index, {
            ...failedState,
            state: willRetry ? 'idle' : 'error',
            attempts,
            nextRetryAt,
            error,
          });
          this.pendingTileReveals.delete(next.tileKey);
          this.removeLoadingIndex(next.paint, next.index);

          this.emitImageError({
            severity: 'recoverable',
            imageUrl: next.url,
            contentId: next.paint.id,
            tileIndex: next.index,
            attempt: attempts,
            maxAttempts: this.imageLoadingConfig.maxAttempts,
            willRetry,
            nextRetryAt,
            error,
          });

          if (!willRetry && this.options.fallbackOnImageLoadError) {
            this.emitFatalImageError({
              reason: 'image-cors-or-load',
              imageUrl: next.url,
              contentId: next.paint.id,
              tileIndex: next.index,
              error,
            });
          }
        })
        .finally(() => {
          if (!settled || generation !== this.resetGeneration) return;
          this.processTileQueue();
          this.requestRender?.();
        });
    }
  }

  paint(paint: SpacialContent, index: number, x: number, y: number, width: number, height: number): void {
    if (this.contextLost || this.disposed || this.skipComposedLayer || paint.type !== 'spacial-content') {
      return;
    }
    if (!paint.__host || !paint.__host.webgl) {
      return;
    }

    const imagePaint = paint instanceof SingleImage || paint instanceof TiledImage;
    const composition = this.activeComposition;
    if (!composition && imagePaint && !isWebGLImageFastPathCandidate(paint, index)) {
      return;
    }
    const vertexCount = composition
      ? projectComposedTile(composition, { x, y, width, height }, paint.display.rotation || 0, this.compositionBuffer)
      : 6;
    if (!vertexCount) return;
    if (imagePaint) {
      this.frameSawFastPathCandidate = true;
    }
    const isActiveLayer = imagePaint ? this.isLayerActive(paint) : true;

    if (paint.getTexture) {
      const newText = paint.getTexture();
      if (!paint.__host.webgl.texture && newText?.source) {
        paint.__host.webgl.texture = this.createManagedTexture();
        this.registerTexture(paint.__host.webgl.texture, paint as ImageTexture, undefined, newText.source);
      }
      if (newText && paint.__host.webgl.lastImage !== newText.hash && newText.source && !paint.__host.webgl.error) {
        try {
          const level = 0;
          const internalFormat = this.gl.RGBA;
          const srcFormat = this.gl.RGBA;
          const srcType = this.gl.UNSIGNED_BYTE;
          this.gl.bindTexture(this.gl.TEXTURE_2D, paint.__host.webgl.texture);
          this.gl.texImage2D(this.gl.TEXTURE_2D, level, internalFormat, srcFormat, srcType, newText.source);
          const current = paint.__host.webgl.texture as WebGLTexture;
          const previous = this.textureCache.get(current);
          if (previous) {
            this.textureCache.delete(current);
            this.textureCacheBytes -= previous.bytes;
          }
          this.registerTexture(current, paint as ImageTexture, undefined, newText.source);
          paint.__host.webgl.lastImage = newText.hash;
        } catch (error) {
          paint.__host.webgl.error = error;
          this.emitFatalImageError({
            reason: 'teximage-security',
            contentId: paint.id,
            tileIndex: index,
            error,
          });
        }
      }
    }

    const texture = paint.__host.webgl.texture || paint.__host.webgl.textures?.[index];
    if (texture) this.touchTexture(texture);
    if (imagePaint && isActiveLayer) {
      this.requiredTileKeys.add(this.getTileKey(paint, index));
      const canvasCenterX = this.gl.canvas.width / this.dpi / 2;
      const canvasCenterY = this.gl.canvas.height / this.dpi / 2;
      let tileCenterX = x + width / 2;
      let tileCenterY = y + height / 2;
      if (composition) {
        [tileCenterX, tileCenterY] = mapPoint(composition.transform, tileCenterX, tileCenterY);
      }
      const priority = Math.hypot(tileCenterX - canvasCenterX, tileCenterY - canvasCenterY);

      if (!texture) {
        this.enqueueTileRequest(paint, index, priority, false);
      }
      if (paint instanceof TiledImage) {
        this.schedulePrefetchNeighbours(paint, index, priority);
      }
    }

    if (imagePaint && !this.shouldDrawLayer(paint, index, isActiveLayer)) {
      return;
    }

    if (texture) {
      const baseAlpha = imagePaint ? (typeof paint.style?.opacity === 'number' ? paint.style.opacity : 1) : 1;
      const zoneVisibilityAlpha =
        typeof (paint as any).__zoneVisibilityAlpha === 'number' ? (paint as any).__zoneVisibilityAlpha : 1;
      if (!baseAlpha) {
        return;
      }
      const fadeAlpha = imagePaint ? this.getFadeAlpha(paint, index, isActiveLayer) : 1;
      if (fadeAlpha < 1) {
        this.hasTilesFading = true;
      }
      const alpha = baseAlpha * fadeAlpha * zoneVisibilityAlpha * (composition?.opacity ?? 1);

      if (composition) {
        const floatBytes = Float32Array.BYTES_PER_ELEMENT;
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffers.position);
        this.gl.bufferData(this.gl.ARRAY_BUFFER, this.compositionBuffer, this.gl.STREAM_DRAW, 0, vertexCount * 4);
        this.gl.vertexAttribPointer(this.attributes.position, 2, this.gl.FLOAT, false, 4 * floatBytes, 0);
        this.gl.vertexAttribPointer(this.attributes.texCoord, 2, this.gl.FLOAT, false, 4 * floatBytes, 2 * floatBytes);
      } else {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffers.texCoord);
        this.gl.vertexAttribPointer(this.attributes.texCoord, 2, this.gl.FLOAT, false, 0, 0);

        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffers.position);
        this.gl.vertexAttribPointer(this.attributes.position, 2, this.gl.FLOAT, false, 0, 0);
        this.setRectangle(x, y, width, height);
      }
      this.gl.enableVertexAttribArray(this.attributes.texCoord);
      this.gl.enableVertexAttribArray(this.attributes.position);

      this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
      this.gl.uniform1i(this.uniforms.texture, 0);
      this.gl.uniform1f(this.uniforms.alpha, alpha);
      this.gl.drawArrays(this.gl.TRIANGLES, 0, vertexCount);
      if (!this.isImmediateReadiness() && imagePaint && alpha > 0) {
        this.firstMeaningfulPaint = true;
      }
    }
  }

  afterPaintLayer(paint: SpacialContent, transform?: Strand) {
    // no-op
  }

  setInvalidate(invalidate?: () => void) {
    this.requestRender = invalidate;
    if (!invalidate) this.clearRetryTimer();
  }

  private clearRetryTimer() {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private scheduleRetryFrame() {
    this.clearRetryTimer();
    if (!this.requestRender || !Number.isFinite(this.retryAt)) return;
    this.retryTimer = setTimeout(() => this.requestRender?.(), Math.max(0, this.retryAt - performance.now()));
  }

  needsFrame(): boolean {
    return !this.idle && !this.contextLost && !this.disposed && (
      this.requiresRepaint || this.pendingTileReveals.size > 0 || this.hasTilesFading
    );
  }

  pendingUpdate(): boolean {
    if (this.idle || this.contextLost || this.disposed) return false;
    return (
      this.requiresRepaint ||
      this.tileRequestQueue.length > 0 ||
      this.loadingCount > 0 ||
      this.inFlightImageLoads.size > 0 ||
      this.pendingTileReveals.size > 0 ||
      this.hasTilesFading
    );
  }

  getPointsAt(world: World, target: Strand, aggregate: Strand, scaleFactor: number, selectionTarget?: Strand, options?: PaintSelectionOptions): Paint[] {
    return world.getPointsAt(target, aggregate, scaleFactor, selectionTarget, options);
  }

  afterFrame() {
    if (this.idle || this.contextLost || this.disposed) return;
    this.pruneStaleTileWork();
    this.evictTextures();
    this.processTileQueue();
    this.scheduleRetryFrame();
  }

  lastKnownScale = 1;

  getScale(width: number, height: number, dpi?: boolean): number {
    // It shouldn't happen, but it will. If the canvas is a different shape
    // to the viewport, then this will choose the largest scale to use.
    if (Number.isNaN(width) || Number.isNaN(height)) {
      return this.lastKnownScale;
    }

    const canvas = this.getCanvasDims();
    const w = canvas.width / width;
    const h = canvas.height / height;
    const scale = (w < h ? h : w) * (dpi ? this.dpi || 1 : 1);

    if (!Number.isNaN(scale)) {
      this.lastKnownScale = scale;
    }

    return this.lastKnownScale;
  }

  getCanvasDims() {
    return {
      width: this.canvas.width / this.dpi,
      height: this.canvas.height / this.dpi,
    };
  }

  getViewportBounds(world: World, target: Strand, padding: number): PositionPair | null {
    return null;
  }

  // Helpers.
  createShader(type: number, source: string) {
    const shader = this.gl.createShader(type);
    if (shader) {
      this.gl.shaderSource(shader, source);
      this.gl.compileShader(shader);
      const success = this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS);
      if (success) {
        return shader;
      }

      const info = this.gl.getShaderInfoLog(shader);
      this.gl.deleteShader(shader);
      if (info) {
        throw new Error(info);
      }
    }

    throw new Error('Invalid shader');
  }

  createProgram(vertexShader: WebGLShader, fragmentShader: WebGLShader) {
    const program = this.gl.createProgram();
    if (program) {
      this.gl.attachShader(program, vertexShader);
      this.gl.attachShader(program, fragmentShader);
      this.gl.linkProgram(program);
      const success = this.gl.getProgramParameter(program, this.gl.LINK_STATUS);
      if (success) {
        return program;
      }

      const info = this.gl.getProgramInfoLog(program);
      this.gl.deleteProgram(program);
      if (info) {
        throw new Error(info);
      }
    }
    throw new Error('Invalid program');
  }

  resizeCanvasToDisplaySize() {
    const canvas = this.gl.canvas as HTMLCanvasElement;
    // Lookup the size the browser is displaying the canvas in CSS pixels.
    const displayWidth = canvas.clientWidth;
    const displayHeight = canvas.clientHeight;
    const targetWidth = Math.round(displayWidth * this.dpi);
    const targetHeight = Math.round(displayHeight * this.dpi);

    // Check if the canvas is not the same size.
    const needResize = canvas.width !== targetWidth || canvas.height !== targetHeight;

    if (needResize) {
      // Make the canvas the same size
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }

    return needResize;
  }

  createArrayBuffer(data?: Float32Array) {
    const buffer = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, buffer);
    if (data) {
      this.gl.bufferData(this.gl.ARRAY_BUFFER, data, this.gl.STATIC_DRAW);
    }

    if (!buffer) {
      throw new Error('Cannot create buffer');
    }
    return buffer;
  }

  setRectangle(x: number, y: number, width: number, height: number) {
    this.gl.bufferData(this.gl.ARRAY_BUFFER, this.getRectangle(x, y, width, height), this.gl.STATIC_DRAW);
  }

  getRectangle(x: number, y: number, width: number, height: number) {
    const x1 = x;
    const x2 = x + width;
    const y1 = y;
    const y2 = y + height;
    this.rectBuffer.set([x1, y1, x2, y1, x1, y2, x1, y2, x2, y1, x2, y2]);
    return this.rectBuffer;
  }

  getRendererScreenPosition() {
    return this.rendererPosition;
  }

  finishLayer() {
    this.activeComposition = undefined;
    this.skipComposedLayer = false;
    if (this.activeLayerScissorRect) {
      this.gl.disable(this.gl.SCISSOR_TEST);
      this.activeLayerScissorRect = undefined;
    }
  }
  resetReadyState() {
    if (this.isImmediateReadiness()) {
      return;
    }
    this.firstMeaningfulPaint = false;
  }

  resetImageFadeState() {
    const now = performance.now();
    for (const paint of this.imagePaints) {
      if (!(paint instanceof SingleImage || paint instanceof TiledImage)) {
        continue;
      }
      const host = paint.__host?.webgl;
      if (!host?.tileState || !host.loadedAt) {
        continue;
      }
      for (const indexKey of Object.keys(host.tileState)) {
        const index = Number(indexKey);
        const tileState = this.getTileState(paint, index);
        if (tileState.state !== 'decoded') {
          continue;
        }
        host.loadedAt[index] = now;
        this.setTileState(paint, index, {
          ...tileState,
          fadeStartedAt: undefined,
          skipFade: false,
        });
      }
    }
    this.hasTilesFading = true;
    this.requiresRepaint = true;
  }

  setIdle(idle: boolean) {
    if (this.idle === idle) return;
    this.idle = idle;
    if (idle) {
      this.clearRetryTimer();
      this.requiredTileKeys.clear();
      this.requiredPrefetchTileKeys.clear();
      this.pruneStaleTileWork();
    } else {
      this.requiresRepaint = true;
    }
  }

  reset() {
    this.resetGeneration++;
    this.clearRetryTimer();
    for (const paint of this.imagePaints) {
      paint.__host?.webgl?.dispose?.();
      if (paint.__host) delete paint.__host.webgl;
    }
    this.releaseAllTextures();
    this.canvas.style.filter = 'none';
    this.framePrefetchCount = 0;
    this.loadingCount = 0;
    this.hasTilesFading = false;
    this.requiresRepaint = false;
    this.tileRequestQueue = [];
    this.queuedTileRequestKeys.clear();
    for (const tileKey of [...this.inFlightImageLoads.keys()]) {
      this.releaseInFlightTileLoad(tileKey, { silent: true });
    }
    this.imageRequestPool.cancelAll({ silent: true });
    this.inFlightImageLoads.clear();
    this.requiredTileKeys.clear();
    this.requiredPrefetchTileKeys.clear();
    this.pendingTileReveals.clear();
    this.imagePaints.clear();
    this.requestGeneration += 1;
    this.frameCounter = 0;
    this.frameSawFastPathCandidate = false;
    this.activeComposition = undefined;
    this.skipComposedLayer = false;
    this.firstMeaningfulPaint = this.isImmediateReadiness();
  }
  /** Permanently release GPU objects and event listeners. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.setInvalidate(undefined);
    this.reset();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost as EventListener);
    this.gl.deleteBuffer?.(this.buffers.position);
    this.gl.deleteBuffer?.(this.buffers.texCoord);
    this.gl.deleteProgram?.(this.program);
    this.gl.deleteShader?.(this.fragmentShader);
    this.gl.deleteShader?.(this.vertexShader);
  }

}
