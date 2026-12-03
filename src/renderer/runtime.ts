import type { ComparisonController } from '../modules/comparison/comparison';
import {
  compose,
  DnaFactory,
  getIntersection,
  dna,
  mutate,
  type Strand,
  scale,
  scaleAtOrigin,
  transform,
  translate,
} from '../utility/precise-dna';
import { nanoid } from 'nanoid';
import type { RuntimeDebugEvent } from '../modules/react-reconciler/devtools/types';
import type { AtlasReadyResetReason } from '../modules/shared/ready-events';
import { TransitionManager } from '../modules/transition-manager/transition-manager';
import { CompositeResource } from '../spacial-content/composite-resource';
import type { Projection, RuntimeController, Viewer } from '../types';
import { easingFunctions } from '../utility/easing-functions';
import { getZoneConstrainedBounds } from '../utility/get-zone-constrained-bounds';
import type { World } from '../world';
import type { Paint } from '../world-objects/paint';
import { WorldObject } from '../world-objects/world-object';
import type { Renderer } from './renderer';
import { rotatePoint } from '../world-objects/world-object';

export type RuntimeHooks = {
  useFrame: Array<(time: number) => void>;
  useBeforeFrame: Array<(time: number) => void>;
  useAfterFrame: Array<(time: number) => void>;
  useAfterPaint: Array<(paint: Paint) => void>;
};

type UnwrapHook<T> = T extends Array<infer R> ? R : never;
type UnwrapHookArg<T> = T extends Array<(arg: infer R) => any> ? R : never;

export type ViewerMode = 'static' | 'explore' | 'sketch';
export type ViewportChangeEvent = {
  viewport: Projection;
  center: { x: number; y: number };
  /** CSS pixels per world unit. Invert this for world units per CSS pixel. */
  scaleFactor: number;
  rotation: number;
};
const MIN = Number.MIN_VALUE + 1;

export type ViewerFilters = {
  grayscale: number;
  contrast: number;
  brightness: number;
  saturate: number;
  hueRotate: number;
  sepia: number;
  invert: number;
  blur: number;
};

export type HookOptions = {
  viewRotation?: number;
  /** Mirror the camera horizontally in screen space, after rotation. */
  viewFlip?: boolean;
  viewCenter?: { x: number; y: number };
  enableFilters?: boolean;
  filters: ViewerFilters;
};

export type RuntimeOptions = {
  visibilityRatio: number;
  maxOverZoom: number;
  maxUnderZoom: number;
};

export type RuntimeZoneState = {
  zoneId: string;
  exists: boolean;
  active: boolean;
  visibleInViewport: boolean;
};

export class Runtime {
  id = nanoid();
  ready = false;
  idle = false;
  readyCycle = 0;
  readyReason: AtlasReadyResetReason = 'initial';
  readyTimestamp: number | undefined;
  resourceTransitionKey: string | number | undefined;
  private hasResourceTransitionKey = false;

  // Helper getters.
  get x(): number {
    return this.target[1];
  }

  set x(x: number) {
    this.target[1] = x;
  }

  get y(): number {
    return this.target[2];
  }

  set y(y: number) {
    this.target[2] = y;
  }

  get x2(): number {
    return this.target[3];
  }

  set x2(x2: number) {
    this.target[3] = x2;
  }

  get y2(): number {
    return this.target[4];
  }

  set y2(y2: number) {
    this.target[4] = y2;
  }

  get width(): number {
    return this.target[3] - this.target[1];
  }

  set width(width: number) {
    this.target[3] = this.target[1] + width;
  }

  get height(): number {
    return this.target[4] - this.target[2];
  }

  set height(height: number) {
    this.target[4] = this.target[2] = height;
  }


  panMomentumActive = false;

  /**
   * Treat a padded fit as the minimum zoom, see `getMinimumZoomTarget`. Set by the popmotion
   * controller when elastic zoom is on, so every constraint agrees on where zooming out comes
   * to rest, and a resize keeps a fitted view fitted.
   */
  fitMinZoomToHome = false;

  /** Whether touch gestures may rotate the view. Programmatic rotation remains available. */
  touchRotationEnabled = true;

  setTouchRotationEnabled(enabled: boolean) {
    this.touchRotationEnabled = enabled;
    if (!enabled && this.transitionManager.getPendingTransition().rotation) {
      this.transitionManager.stopTransition();
    }
  }

  private _viewFlip = false;

  /** Horizontal camera reflection. Scene coordinates and tile selection remain unchanged. */
  get viewFlip() { return this._viewFlip; }
  set viewFlip(flipped: boolean) {
    if (this._viewFlip === flipped) return;
    this._viewFlip = flipped;
    this.updateNextFrame();
  }

  private _viewRotation = 0;

  /** Clockwise camera rotation in degrees. Scene geometry is unchanged. */
  get viewRotation() { return this._viewRotation || 0; }
  set viewRotation(degrees: number) { this.rotateBy(degrees - this.viewRotation); }

  rotateBy(degrees: number, origin?: { x: number; y: number }) {
    if (!Number.isFinite(degrees) || (origin && (!Number.isFinite(origin.x) || !Number.isFinite(origin.y)))) {
      throw new RangeError('Rotation and pivot coordinates must be finite');
    }
    const cx = (this.target[1] + this.target[3]) / 2;
    const cy = (this.target[2] + this.target[4]) / 2;
    if (origin) {
      const [x, y] = rotatePoint(cx, cy, origin.x, origin.y, -degrees);
      mutate(this.target, translate(x - cx, y - cy));
    }
    this._viewRotation = (this.viewRotation + degrees) % 360;
    this.updateNextFrame();
  }

  /** Conservative world-space footprint of the rotated viewport, used for tile selection. */
  getVisibleWorldBounds(target: Strand = this.target): Strand {
    if (!this.viewRotation) return target;
    const angle = this.viewRotation * Math.PI / 180;
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    const width = target[3] - target[1];
    const height = target[4] - target[2];
    const rotatedWidth = width * c + height * s;
    const rotatedHeight = width * s + height * c;
    return DnaFactory.singleBox(rotatedWidth, rotatedHeight,
      (target[1] + target[3] - rotatedWidth) / 2, (target[2] + target[4] - rotatedHeight) / 2);
  }

  renderer: Renderer;
  world: World;
  target: Strand;
  homePosition: Strand;
  manualHomePosition: boolean;
  manualFocalPosition: boolean;
  focalPosition: Strand;
  homePaddingPx: number | { left?: number; right?: number; top?: number; bottom?: number } | undefined;
  transitionManager: TransitionManager;
  aggregate: Strand;
  transformBuffer = dna(500);
  lastTarget = dna(5);
  zoomBuffer = dna(5);
  logNextRender = false;
  pendingUpdate = true;
  isCommitting = false;
  firstRender = true;
  lastTime: number;
  stopId?: number;
  mode: ViewerMode = 'explore';
  /** Set by the touch controller. Opt in without changing sketch tool ownership. */
  sketchTouchNavigation: 'none' | 'two-finger' = 'none';
  sketchPanOverride = false;
  private viewportSubscribers = new Set<(event: ViewportChangeEvent) => void>();
  private lastViewportState: number[] = [];
  controllers: RuntimeController[] = [];
  controllersRunning = false;
  controllerStopFunctions: Array<() => void> = [];
  maxScaleFactor = 1;
  _viewerToWorld = { x: 0, y: 0 };
  _lastGoodScale = 1;
  debugFrame = 0;
  debugSubscribers = new Set<(event: RuntimeDebugEvent) => void>();
  hooks: RuntimeHooks = {
    useFrame: [],
    useBeforeFrame: [],
    useAfterPaint: [],
    useAfterFrame: [],
  };
  fpsLimit: number | undefined;
  options: RuntimeOptions;
  private unsubscribeWorld: () => void;
  private disposed = false;
  hookOptions: HookOptions = {
    filters: {
      grayscale: 0,
      contrast: 0,
      brightness: 0,
      saturate: 0,
      sepia: 0,
      invert: 0,
      hueRotate: 0,
      blur: 0,
    },
  };


  constructor(
    renderer: Renderer,
    world: World,
    target: Viewer,
    controllers: RuntimeController[] = [],
    options?: Partial<RuntimeOptions>
  ) {
    this.renderer = renderer;
    this.world = world;
    this.options = {
      maxOverZoom: 1,
      maxUnderZoom: 1,
      visibilityRatio: 1,
      ...(options || {}),
    };
    this.target = DnaFactory.projection(target);
    this.manualHomePosition = false;
    this.pendingUpdate = true;
    this.homePosition = DnaFactory.projection(this.world);
    this.manualFocalPosition = false;
    this.focalPosition = this.target; // Follow target by default.
    this.updateFocalPosition();
    this.transitionManager = new TransitionManager(this);
    this.aggregate = scale(1);
    this.unsubscribeWorld = this.world.addLayoutSubscriber((type: string) => {
      if (type === 'repaint' || type === 'zone-changed') {
        this.pendingUpdate = true;
      }
      if (type === 'recalculate-world-size') {
        if (!this.manualHomePosition) {
          this.setHomePosition();
          this.goHome();
        } else {
          // recalculate world size?
        }
        this.updateFocalPosition();
      }
    });
    this.lastTime = performance.now();
    this.controllers = controllers;
    this.homePaddingPx = undefined;
    try {
      this.render(this.lastTime);
      this.startControllers();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  setHomePosition(position?: Projection) {
    this.homePosition.set(DnaFactory.projection(position ? position : this.world));
    this.pendingUpdate = true;
  }

  setHomePaddingPx(px?: number | { left?: number; right?: number; top?: number; bottom?: number }) {
    this.homePaddingPx = px;
    this.pendingUpdate = true;
  }

  getHomePaddingPx(): number | { left?: number; right?: number; top?: number; bottom?: number } | undefined {
    return this.homePaddingPx;
  }

  startControllers() {
    if (this.controllersRunning) {
      return;
    }
    for (const controller of this.controllers) {
      this.controllerStopFunctions.push(controller.start(this));
    }
    this.controllersRunning = true;
  }

  stopControllers() {
    if (!this.controllersRunning) {
      return;
    }
    for (const controller of this.controllerStopFunctions) {
      controller();
    }
    this.controllersRunning = false;
    this.controllerStopFunctions = [];
  }

  updateControllerPosition() {
    for (const controller of this.controllers) {
      controller.updatePosition(this.x, this.y, this.width, this.height);
    }
  }

  triggerResize() {
    if (this.renderer.triggerResize) {
      this.renderer.triggerResize();
    }
    this.pendingUpdate = true;
  }

  addController(controller: RuntimeController) {
    this.controllers.push(controller);
    if (this.controllersRunning) {
      controller.start(this);
    }
    this.pendingUpdate = true;
  }

  cover() {
    return this.goHome({ cover: true });
  }

  getRendererScreenPosition() {
    return this.renderer.getRendererScreenPosition();
  }

  updateRendererScreenPosition() {
    this.pendingUpdate = true;
    this.renderer.resize();
  }

  setOptions(options: Partial<RuntimeOptions>) {
    this.options = { ...this.options, ...options };
  }

  setResourceTransitionKey(key: string | number | undefined) {
    if (!this.hasResourceTransitionKey) {
      this.hasResourceTransitionKey = true;
      this.resourceTransitionKey = key;
      return;
    }
    if (this.resourceTransitionKey === key) {
      return;
    }
    this.resourceTransitionKey = key;
    if (typeof key === 'undefined') {
      return;
    }
    if (this.renderer.resetImageFadeState) {
      this.renderer.resetImageFadeState();
    }
    this.resetReadyState('resource-transition-key-change');
  }

  async preloadImages(urls: readonly string[], options?: { signal?: AbortSignal }) {
    await this.renderer.preloadImages?.(urls, options);
  }

  /**
   * Normalize padding input to a consistent per-side format.
   */
  private normalizePadding(paddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number }): {
    left: number;
    right: number;
    top: number;
    bottom: number;
  } {
    if (typeof paddingPx === 'number') {
      return {
        left: paddingPx,
        right: paddingPx,
        top: paddingPx,
        bottom: paddingPx,
      };
    }
    if (paddingPx) {
      return {
        left: paddingPx.left || 0,
        right: paddingPx.right || 0,
        top: paddingPx.top || 0,
        bottom: paddingPx.bottom || 0,
      };
    }
    return { left: 0, right: 0, top: 0, bottom: 0 };
  }

  /**
   * Calculate the viewport region that fits the target content within the available
   * canvas area (accounting for CSS pixel padding).
   */
  getHomeTarget(
    options: {
      cover?: boolean;
      position?: Strand;
      paddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number };
      /** Fit for this view rotation, in degrees, instead of the current one. */
      rotation?: number;
      /** Fit a canvas of this size in CSS pixels instead of the current one. */
      size?: { width: number; height: number };
    } = {}
  ): { x: number; y: number; width: number; height: number } {
    const rotation = options.rotation ?? this.viewRotation;
    // Get actual canvas dimensions in CSS pixels
    const rendererPosition = this.getRendererScreenPosition();
    const canvasWidth = options.size?.width || rendererPosition?.width || this.width;
    const canvasHeight = options.size?.height || rendererPosition?.height || this.height;

    // Use provided padding or fall back to default homePaddingPx
    const paddingPx = options.paddingPx !== undefined ? options.paddingPx : this.homePaddingPx;
    const padding = this.normalizePadding(paddingPx);

    // Calculate available area after padding (in CSS pixels)
    const availableWidth = Math.max(1, canvasWidth - padding.left - padding.right);
    const availableHeight = Math.max(1, canvasHeight - padding.top - padding.bottom);

    // Get the target content bounds (what we want to show)
    const content = options.position
      ? {
          x: options.position[1],
          y: options.position[2],
          width: options.position[3] - options.position[1],
          height: options.position[4] - options.position[2],
        }
      : {
          x: this.homePosition[1],
          y: this.homePosition[2],
          width: this.homePosition[3] - this.homePosition[1],
          height: this.homePosition[4] - this.homePosition[2],
        };

    if (rotation) {
      const angle = rotation * Math.PI / 180;
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
      const width = content.width * c + content.height * s;
      const height = content.width * s + content.height * c;
      content.x += (content.width - width) / 2;
      content.y += (content.height - height) / 2;
      content.width = width;
      content.height = height;
    }

    // Calculate aspect ratios
    const availableAspect = availableWidth / availableHeight;
    const contentAspect = content.width / content.height;

    // Determine the world-unit dimensions needed to fit content in available area
    let viewWidth: number;
    let viewHeight: number;
    let viewX: number;
    let viewY: number;

    const fitToWidth = options.cover ? contentAspect < availableAspect : contentAspect > availableAspect;

    if (fitToWidth) {
      // Content is wider relative to available area - fit to width
      viewWidth = content.width;
      viewHeight = content.width / availableAspect;
      viewX = content.x;
      viewY = content.y - (viewHeight - content.height) / 2;
    } else {
      // Content is taller relative to available area - fit to height
      viewHeight = content.height;
      viewWidth = content.height * availableAspect;
      viewX = content.x - (viewWidth - content.width) / 2;
      viewY = content.y;
    }

    // Now we need to expand the viewport to account for the padding.
    // The ratio of world units per CSS pixel in the available area:
    const worldPerCssPixel = viewWidth / availableWidth;

    // Convert padding from CSS pixels to world units
    const padLeftWorld = padding.left * worldPerCssPixel;
    const padRightWorld = padding.right * worldPerCssPixel;
    const padTopWorld = padding.top * worldPerCssPixel;
    const padBottomWorld = padding.bottom * worldPerCssPixel;

    // Expand the viewport to include padding areas
    const result = {
      x: viewX - padLeftWorld,
      y: viewY - padTopWorld,
      width: viewWidth + padLeftWorld + padRightWorld,
      height: viewHeight + padTopWorld + padBottomWorld,
    };
    if (rotation) {
      const cx = content.x + content.width / 2, cy = content.y + content.height / 2;
      const [x, y] = rotatePoint(result.x + result.width / 2, result.y + result.height / 2, cx, cy, -rotation);
      result.x = x - result.width / 2;
      result.y = y - result.height / 2;
    }
    return result;
  }

  /**
   * The furthest out a view rests when `fitMinZoomToHome` is on: the home view, or the whole
   * world where a custom home frames only part of it. `content` is what that view is fitted to.
   */
  getMinimumZoomTarget(options: { rotation?: number; size?: { width: number; height: number } } = {}) {
    const home = this.getHomeTarget(options);
    if (this.world.width > 0 && this.world.height > 0) {
      const content = DnaFactory.singleBox(this.world.width, this.world.height);
      const whole = this.getHomeTarget({ ...options, position: content });
      // Both have the canvas's aspect ratio, so the wider one is further out.
      if (whole.width > home.width * (1 + 1e-6)) return { target: whole, content };
    }
    return { target: home, content: this.homePosition };
  }

  /** Whether the view is sitting at home, or fully zoomed out, on a canvas of this size. */
  private getRestingView(size: { width: number; height: number }) {
    if (this.transitionManager.hasPending() || this.world.hasActiveZone()) return undefined;
    const matches = (view: { x: number; y: number; width: number; height: number }) => {
      const slack = Math.max(1, view.width * 0.005);
      return (
        Math.abs(this.target[3] - this.target[1] - view.width) <= slack &&
        Math.abs((this.target[1] + this.target[3]) / 2 - view.x - view.width / 2) <= slack &&
        Math.abs((this.target[2] + this.target[4]) / 2 - view.y - view.height / 2) <= slack
      );
    };
    if (matches(this.getHomeTarget({ size }))) return 'home' as const;
    if (matches(this.getMinimumZoomTarget({ size }).target)) return 'minimum' as const;
    return undefined;
  }

  /** After a resize, put a resting view back, and never leave one further out than the minimum. */
  private restoreRestingView(resting: 'home' | 'minimum' | undefined, size: { width: number; height: number }) {
    if (this.world.hasActiveZone()) return;
    const minimum = this.getMinimumZoomTarget({ size }).target;
    let view = resting === 'home' ? this.getHomeTarget({ size }) : resting === 'minimum' ? minimum : undefined;
    if (!view && this.target[3] - this.target[1] > minimum.width * this.options.maxUnderZoom * 1.001) view = minimum;
    if (!view) return;
    this.target[1] = view.x;
    this.target[2] = view.y;
    this.target[3] = view.x + view.width;
    this.target[4] = view.y + view.height;
  }

  isViewportAtHome(
    options: {
      cover?: boolean;
      tolerance?: number;
      target?: Projection;
    } = {}
  ): boolean {
    const { cover = false, tolerance = 1, target = this.getViewport() } = options;
    const homeTarget = this.getHomeTarget({ cover });

    return (
      Math.abs(target.x - homeTarget.x) <= tolerance &&
      Math.abs(target.y - homeTarget.y) <= tolerance &&
      Math.abs(target.width - homeTarget.width) <= tolerance &&
      Math.abs(target.height - homeTarget.height) <= tolerance
    );
  }

  isViewportAtHomeZoomLevel(
    options: {
      cover?: boolean;
      tolerance?: number;
      target?: Projection;
    } = {}
  ): boolean {
    const { cover = false, tolerance = 0.05, target = this.getViewport() } = options;
    const homeTarget = this.getHomeTarget({ cover });
    const targetScale = this.renderer.getScale(target.width, target.height) || this._lastGoodScale;
    const homeScale = this.renderer.getScale(homeTarget.width, homeTarget.height) || this._lastGoodScale;

    if (homeScale === 0) {
      return false;
    }

    return Math.abs(targetScale / homeScale - 1) <= tolerance;
  }

  goHome(
    options: {
      cover?: boolean;
      position?: Strand;
      paddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number };
    } = {}
  ) {
    if (this.world.width <= 0 || this.world.height <= 0) return;

    // Check if we have any padding to apply
    const paddingPx = options.paddingPx !== undefined ? options.paddingPx : this.homePaddingPx;
    const padding = this.normalizePadding(paddingPx);
    const hasPadding = padding.left > 0 || padding.right > 0 || padding.top > 0 || padding.bottom > 0;

    if (hasPadding || this.viewRotation) {
      // Use the new padding-aware calculation
      const target = this.getHomeTarget(options);
      this.target[1] = Math.round(target.x);
      this.target[2] = Math.round(target.y);
      this.target[3] = Math.round(target.x + target.width);
      this.target[4] = Math.round(target.y + target.height);
    } else {
      // Original behavior without padding
      const scaleFactor = this.getScaleFactor();

      const target = options.position
        ? {
            x: options.position[1],
            y: options.position[2],
            width: options.position[3] - options.position[1],
            height: options.position[4] - options.position[2],
          }
        : {
            x: this.homePosition[1],
            y: this.homePosition[2],
            width: this.homePosition[3] - this.homePosition[1],
            height: this.homePosition[4] - this.homePosition[2],
          };

      const width = this.width * scaleFactor;
      const height = this.height * scaleFactor;

      const widthScale = target.width / width;
      const heightScale = target.height / height;
      const ar = width / height;

      if (options.cover ? widthScale > heightScale : widthScale < heightScale) {
        const fullWidth = ar * target.height;
        const space = (fullWidth - target.width) / 2;

        this.target[1] = Math.round(-space + target.x);
        this.target[2] = Math.round(target.y);
        this.target[3] = Math.round(fullWidth - space + target.x);
        this.target[4] = Math.round(target.height + target.y);
      } else {
        const fullHeight = target.width / ar;
        const space = (fullHeight - target.height) / 2;

        this.target[1] = Math.round(target.x);
        this.target[2] = Math.round(target.y - space);
        this.target[3] = Math.round(target.x + target.width);
        this.target[4] = Math.round(target.y + fullHeight - space);
      }
    }
    this.constrainBounds(this.target);

    this.updateControllerPosition();
  }

  /**
   * Resize world
   *
   * This is generally called when the world is re-sized. This recalculates the current target accordingly. It needs to
   * be improved, tested and planned.
   *
   * @param fromWidth
   * @param toWidth
   * @param fromHeight
   * @param toHeight
   */
  resize(fromWidth: number, toWidth: number, fromHeight: number, toHeight: number) {
    // Step 1. Do we need to calculate a new focal point?
    const resting = this.fitMinZoomToHome ? this.getRestingView({ width: fromWidth, height: fromHeight }) : undefined;

    if (this.transitionManager.hasPending()) {
      this.transitionManager.stopTransition();
    }

    // @todo figure out if there is some focal point that we can trim, given the resize request.
    //      for example if it expand beyond the world, we can crop the focal point.
    this.updateFocalPosition(fromWidth - toWidth, fromHeight - toHeight);

    // The focal region already includes padding and rotation; fit it to the new size without applying either again.
    const focalWidth = this.focalPosition[3] - this.focalPosition[1];
    const focalHeight = this.focalPosition[4] - this.focalPosition[2];
    const aspect = toWidth / toHeight;
    const width = Math.max(focalWidth, focalHeight * aspect);
    const height = Math.max(focalHeight, focalWidth / aspect);
    const x = this.focalPosition[1] - (width - focalWidth) / 2;
    const y = this.focalPosition[2] - (height - focalHeight) / 2;
    this.target[1] = Math.round(x);
    this.target[2] = Math.round(y);
    this.target[3] = Math.round(x + width);
    this.target[4] = Math.round(y + height);

    this.renderer.resize(toWidth, toHeight);
    if (this.fitMinZoomToHome) this.restoreRestingView(resting, { width: toWidth, height: toHeight });
    this.updateControllerPosition();
    this.pendingUpdate = true;

    this.transitionManager.resumeTransition();
  }

  updateFocalPosition(widthDiff?: number, heightDiff?: number) {
    if (!this.manualFocalPosition) {
      const w = this.width;
      const h = this.height;
      const min = Math.min(w, h);

      const marginTrimWidth = 0;
      const marginTrimHeight = 0;

      const baseX = this.x + marginTrimWidth;
      const baseY = this.y + marginTrimHeight;

      if (w < h) {
        const diff = this.height - this.width;
        // []
        this.focalPosition = DnaFactory.projection({
          x: baseX,
          y: baseY + diff / 2,
          width: min - marginTrimWidth * 2,
          height: min - marginTrimHeight * 2,
        });
        this.pendingUpdate = true;
      } else {
        const diff = this.width - this.height;
        // [   ]
        this.focalPosition = DnaFactory.projection({
          x: baseX + diff / 2,
          y: baseY,
          width: min - marginTrimWidth * 2,
          height: min - marginTrimHeight * 2,
        });
        this.pendingUpdate = true;
      }
    }
  }

  _viewport = { x: 0, y: 0, width: 0, height: 0 };

  /**
   * Get Viewport
   *
   * Returns a projection based on the current target.
   *
   * @todo rename to getProjection.
   * @todo evaluate if we actually need this.
   */
  getViewport(): Projection {
    this._viewport.x = this.target[1];
    this._viewport.y = this.target[2];
    this._viewport.width = this.target[3] - this.target[1];
    this._viewport.height = this.target[4] - this.target[2];
    return this._viewport;
  }

  /** The world coordinate under the centre of the viewer, including rotated views. */
  getViewportCenter() {
    return { x: (this.target[1] + this.target[3]) / 2, y: (this.target[2] + this.target[4]) / 2 };
  }

  /** Hand/Draw toolbar override; does not remount or change the active tool. */
  setSketchPanOverride(enabled: boolean) {
    this.sketchPanOverride = enabled;
    this.updateNextFrame();
  }

  /** Subscribe once per changed rendered viewport, including live sketch pinches and pans. */
  addViewportChangeListener(listener: (event: ViewportChangeEvent) => void) {
    this.viewportSubscribers.add(listener);
    return () => { this.viewportSubscribers.delete(listener); };
  }

  private notifyViewportChange() {
    const scaleFactor = this.getScaleFactor();
    const state = [this.target[1], this.target[2], this.target[3], this.target[4], scaleFactor, this.viewRotation];
    if (state.every((value, index) => value === this.lastViewportState[index])) return;
    this.lastViewportState = state;
    const event: ViewportChangeEvent = {
      viewport: { ...this.getViewport() }, center: this.getViewportCenter(), scaleFactor, rotation: this.viewRotation,
    };
    for (const listener of this.viewportSubscribers) listener(event);
  }

  /** Fit a world-space box with CSS-pixel padding, using the existing camera transition. */
  zoomToRegion(box: Projection, options: {
    padding?: number | { left?: number; right?: number; top?: number; bottom?: number };
    transition?: NonNullable<Parameters<TransitionManager['goToRegion']>[1]>['transition'];
  } = {}) {
    const target = this.getHomeTarget({ position: DnaFactory.projection(box), paddingPx: options.padding ?? 0 });
    this.transitionManager.goToRegion(target, { transition: options.transition });
  }

  /**
   * Set Viewport
   *
   * This is a helper for setting the viewport based on x, y, width and height, opposed to the x1, y1, x2, y2 native
   * co-ordinates of the target.
   *
   * @param data
   */
  setViewport = (data: { x?: number; y?: number; width?: number; height?: number }) => {
    const x = typeof data.x === 'undefined' ? this.target[1] : data.x;
    const y = typeof data.y === 'undefined' ? this.target[2] : data.y;

    if (data.width) {
      this.target[3] = x + data.width;
    } else {
      this.target[3] = this.target[3] - this.target[1] + x;
    }
    if (data.height) {
      this.target[4] = y + data.height;
    } else {
      this.target[4] = this.target[4] - this.target[2] + y;
    }

    this.target[1] = x;
    this.target[2] = y;

    this.pendingUpdate = true;
  };

  constrainBounds(target: Strand, { panPadding = 0, ref = false }: { ref?: boolean; panPadding?: number } = {}) {
    const { minX, maxX, minY, maxY } = this.getBounds({
      target,
      padding: panPadding,
    });

    if (this.viewRotation) {
      const width = target[3] - target[1], height = target[4] - target[2];
      const cx = (target[1] + target[3]) / 2, cy = (target[2] + target[4]) / 2;
      const [px, py] = rotatePoint(cx, cy, 0, 0, this.viewRotation);
      const x = Math.max(minX, Math.min(maxX, px - width / 2)) + width / 2;
      const y = Math.max(minY, Math.min(maxY, py - height / 2)) + height / 2;
      const [nextX, nextY] = rotatePoint(x, y, 0, 0, -this.viewRotation);
      const constrained = ref ? target : dna(target);
      // Strands are Float32; do not repeatedly animate sub-pixel rounding corrections.
      const epsilon = Math.max(1, Math.abs(cx), Math.abs(cy), width, height) * 1e-6;
      const changed = Math.abs(nextX - cx) > epsilon || Math.abs(nextY - cy) > epsilon;
      if (changed) {
        constrained[1] = nextX - width / 2;
        constrained[2] = nextY - height / 2;
        constrained[3] = nextX + width / 2;
        constrained[4] = nextY + height / 2;
      }
      return [changed, constrained] as const;
    }

    let isConstrained = false;
    const constrained = ref ? target : dna(target);
    const width = Math.round(target[3] - target[1]);
    const height = Math.round(target[4] - target[2]);

    if (minX > target[1]) {
      isConstrained = true;
      constrained[1] = minX;
      constrained[3] = minX + width;
    }
    if (minY > target[2]) {
      isConstrained = true;
      constrained[2] = minY;
      constrained[4] = minY + height;
    }
    if (maxX < target[1]) {
      isConstrained = true;
      constrained[1] = maxX;
      constrained[3] = maxX + width;
    }
    if (maxY < target[2]) {
      isConstrained = true;
      constrained[2] = maxY;
      constrained[4] = maxY + height;
    }

    return [isConstrained, constrained] as const;
  }

  /**
   * Get bounds
   *
   * Returns the minimum and maximum bounds. This absolutely needs improved. With the addition of zones this is becoming
   * more of an issue. It has to take into account the current layout. There also needs to be a new method for creating
   * a "home" view  that will fit the content to the view.
   */
  getBounds(options: { padding: number; target?: Strand; rotation?: number }) {
    const target = options.target || this.target;
    const rotation = options.rotation ?? this.viewRotation;
    const padding = options.padding;
    const visRatio = this.options.visibilityRatio;
    const hiddenRatio = Math.abs(1 - visRatio);

    if (rotation) {
      const zone = this.world.getActiveZone();
      zone?.recalculateBounds();
      const content = zone?.points[0] ? zone.points : DnaFactory.singleBox(this.world.width, this.world.height);
      const cx = (content[1] + content[3]) / 2, cy = (content[2] + content[4]) / 2;
      const [x, y] = rotatePoint(cx, cy, 0, 0, rotation);
      const angle = rotation * Math.PI / 180;
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
      const width = (content[3] - content[1]) * c + (content[4] - content[2]) * s;
      const height = (content[3] - content[1]) * s + (content[4] - content[2]) * c;
      const projected = DnaFactory.singleBox(width, height, x - width / 2, y - height / 2);
      // Bounds are in the rotated view axes. This keeps all content corners reachable.
      const bounds = getZoneConstrainedBounds(target, projected, padding)!;
      if (!zone) {
        const extraX = (target[3] - target[1]) * hiddenRatio;
        const extraY = (target[4] - target[2]) * hiddenRatio;
        bounds.minX -= extraX; bounds.maxX += extraX;
        bounds.minY -= extraY; bounds.maxY += extraY;
      }
      return bounds;
    }


    if (this.world.hasActiveZone()) {
      const zone = this.world.getActiveZone();

      if (zone) {
        zone.recalculateBounds();
        const zoneBounds = getZoneConstrainedBounds(target, zone.points, padding);
        if (zoneBounds) {
          return zoneBounds;
        }
      }
    }

    const wt = target[3] - target[1];
    const ww = this.world.width;

    // const addConstraintPaddingX = ww / visRatio < wt;

    // Add constrain padding = false (zoomed in)
    const xB = -wt * hiddenRatio;
    const xD = ww - wt - xB;

    // ADd constrain padding = true (zoomed out)
    // const xA = ww * visRatio - wt;
    // const xC = ww * visRatio;
    // const xA = -500 / this.getScaleFactor(true);
    // const xC = -200 / this.getScaleFactor(true);
    // const xC = Math.min(-((wt - ww) / 2), ww * hiddenRatio);
    // const xA = Math.max(xC, ww - wt);

    // const minX = addConstraintPaddingX ? xA : xB;
    // const maxX = addConstraintPaddingX ? xC : xD;

    const ht = target[4] - target[2];
    const hw = this.world.height;

    // Add constrain padding = false (zoomed in)
    const yB = -ht * hiddenRatio;
    const yD = hw - ht - yB;

    // Add constrain padding = true (zoomed out)
    // const yA = hw * visRatio - ht;
    // const yC = hw * visRatio;
    // const yC = Math.min(-((ht - hw) / 2), hw * hiddenRatio);
    // const yA = Math.max(yC, hw * hiddenRatio - ht);
    //
    // const addConstraintPaddingY = hw / visRatio < ht;

    // const minY = addConstraintPaddingY ? yA : yB;
    // const maxY = addConstraintPaddingY ? yC : yD;

    const maxX = Math.round(Math.max(xB, xD));
    const minX = Math.round(Math.min(xB, xD));
    const maxY = Math.round(Math.max(yB, yD));
    const minY = Math.round(Math.min(yB, yD));

    return { minX, maxX, minY, maxY } as const;
  }

  /** CSS pixels per world unit (or device pixels when dpi=true). Use 1 / scale for editor hit radii. */
  getScaleFactor(dpi = false) {
    const scale = this.renderer.getScale(this.target[3] - this.target[1], this.target[4] - this.target[2], dpi);
    if (scale === 0) {
      return this._lastGoodScale;
    }
    this._lastGoodScale = scale;
    return scale;
  }

  private copyStrandValues(target: Strand, next: Strand) {
    target[0] = next[0];
    target[1] = next[1];
    target[2] = next[2];
    target[3] = next[3];
    target[4] = next[4];
  }

  private getZoomConstraintState(target: Strand) {
    const width = target[3] - target[1];
    const height = target[4] - target[2];
    const nextScale = this.renderer.getScale(width, height);
    const scaleFactor = nextScale === 0 ? this._lastGoodScale : nextScale;

    if (nextScale !== 0) {
      this._lastGoodScale = nextScale;
    }

    const displayWidth = width * scaleFactor;
    const displayHeight = height * scaleFactor;
    const widthScale = this.world.width / displayWidth;
    const heightScale = this.world.height / displayHeight;

    const home =
      this.fitMinZoomToHome && !this.world.hasActiveZone()
        ? this.getMinimumZoomTarget().target
        : this.viewRotation || this.fitMinZoomToHome
          ? this.getHomeTarget()
          : undefined;
    const minScale = home ? this.renderer.getScale(home.width, home.height) * this.options.maxUnderZoom :
      widthScale > heightScale
        ? (displayWidth * this.options.maxUnderZoom) / this.world.width
        : (displayHeight * this.options.maxUnderZoom) / this.world.height;

    const sWidth = this.getRendererScreenPosition()?.width;
    const ratio = sWidth ? sWidth / this.world.width : 1;
    let nativeScale = 1;
    const visit = (object: WorldObject, viewport: Strand, parentScale: number) => {
      if (!(object instanceof WorldObject)) return;
      const intersection = getIntersection(object.applyRotation(viewport), object.points);
      if (intersection[3] <= intersection[1] || intersection[4] <= intersection[2]) return;
      const objectScale = parentScale * object.scale;
      const localTarget = transform(intersection, compose(scale(1 / object.scale), translate(-object.x, -object.y)));
      for (const layer of object.layers) {
        if (layer instanceof WorldObject) {
          visit(layer, localTarget, objectScale);
          continue;
        }
        // Include the full composite dimensions even while only a thumbnail is available.
        const images = layer instanceof CompositeResource ? [layer, ...layer.allImages] : [layer];
        for (const image of images) {
          if (!(image instanceof CompositeResource) && !image.getImageUrl && !image.getTexture) continue;
          const imageScale = image.display.scale * objectScale;
          if (Number.isFinite(imageScale) && imageScale > 0) {
            nativeScale = Math.max(nativeScale, 1 / imageScale);
          }
        }
      }
    };
    const selection = this.getVisibleWorldBounds(target);
    for (const [object] of this.world.getObjectsAt(selection)) visit(object, selection, 1);
    const maxScale = Math.max(ratio || 1, this.options.maxOverZoom * nativeScale);

    return {
      scaleFactor,
      minScale,
      maxScale,
    };
  }

  /** The zoom range for a viewport, in CSS pixels per world unit. */
  getScaleLimits(target: Strand = this.target) {
    const { minScale, maxScale } = this.getZoomConstraintState(target);
    return { minScale, maxScale };
  }

  constrainTarget(
    target: Strand,
    {
      origin,
      panPadding = 0,
      ref = false,
    }: {
      origin?: { x: number; y: number };
      panPadding?: number;
      ref?: boolean;
    } = {}
  ) {
    let isConstrained = false;
    const constrained = ref ? target : dna(target);
    const { scaleFactor, minScale, maxScale } = this.getZoomConstraintState(constrained);
    const clampedScale = Math.max(minScale, Math.min(maxScale, scaleFactor));

    if (Math.abs(clampedScale - scaleFactor) > 0.000001) {
      const zoomOrigin = origin || {
        x: constrained[1] + (constrained[3] - constrained[1]) / 2,
        y: constrained[2] + (constrained[4] - constrained[2]) / 2,
      };
      const adjusted = transform(
        constrained,
        scaleAtOrigin(scaleFactor / clampedScale, zoomOrigin.x, zoomOrigin.y),
        this.zoomBuffer
      );

      this.copyStrandValues(constrained, adjusted);
      isConstrained = true;
    }

    const [isPanConstrained] = this.constrainBounds(constrained, {
      ref: true,
      panPadding,
    });

    return [isConstrained || isPanConstrained, constrained] as const;
  }

  /**
   * Zoom
   */
  getZoomedPosition(
    factor: number,
    {
      origin,
      fromPos: _fromPos,
    }: {
      origin?: { x: number; y: number };
      fromPos?: Strand;
    }
  ) {
    const source = _fromPos || this.target;
    const { scaleFactor, minScale, maxScale } = this.getZoomConstraintState(source);

    const realFactor = 1 / factor;
    const proposedScale = scaleFactor * realFactor;
    const isZoomingOut = realFactor < 1;

    if (isZoomingOut) {
      if (proposedScale < minScale) {
        factor = scaleFactor / minScale;
      }
    } else {
      // Zooming in.
      if (proposedScale > maxScale) {
        factor = scaleFactor / maxScale;
      }
    }

    // set the new scale.
    const proposedStrand = transform(
      source,
      scaleAtOrigin(
        factor,
        origin ? origin.x : source[1] + (source[3] - source[1]) / 2,
        origin ? origin.y : source[2] + (source[4] - source[2]) / 2
      ),
      this.zoomBuffer
    );

    const zoomPanPadding = this.world.hasActiveZone() ? 0 : 100;
    this.constrainBounds(proposedStrand, {
      ref: true,
      panPadding: zoomPanPadding,
    });

    return proposedStrand;
  }

  clampRegion({
    x,
    y,
    width,
    height,
    padding = 0,
  }: {
    x: number;
    y: number;
    width: number;
    height: number;
    padding?: number;
  }) {
    const w = this.width;
    const h = this.height;
    const matchesHeight = width / w < height / h;

    const rx = x - padding;
    const ry = y - padding;
    const rWidth = width + padding * 2;
    const rHeight = height + padding * 2;

    if (matchesHeight) {
      // pad on the left and right.
      const actualWidth = (rHeight / h) * w;
      return {
        x: rx - (actualWidth - rWidth) / 2,
        y: ry,
        width: actualWidth,
        height: rHeight,
      };
    }
    // pad on the top and bottom.
    const actualHeight = (rWidth / w) * h;
    return {
      x: rx,
      y: ry - (actualHeight - rHeight) / 2,
      width: rWidth,
      height: actualHeight,
    };
  }

  /**
   * Converts units from the viewer to the world.
   *
   * Needs to be tested, as this will become more important with the event system.
   *
   * @param x
   * @param y
   */
  viewerToWorld(x: number, y: number) {
    const scaleFactor = this.getScaleFactor();
    if (this.viewFlip) x = this.width * scaleFactor - x;
    const [xo, yo] = rotatePoint(this.target[1] + x / scaleFactor, this.target[2] + y / scaleFactor,
      (this.target[1] + this.target[3]) / 2, (this.target[2] + this.target[4]) / 2, -this.viewRotation);

    this._viewerToWorld.x = xo;
    this._viewerToWorld.y = yo;
    return { x: xo, y: yo };
  }

  /**
   * Converts units from the viewer to the world.
   *
   * Needs to be tested, as this will become more important with the event system.
   *
   * @param x
   * @param y
   * @param width
   * @param height
   */
  worldToViewer(x: number, y: number, width: number, height: number) {
    const strand = DnaFactory.singleBox(width, height, x, y);

    if (this.viewRotation) {
      const cx = (this.target[1] + this.target[3]) / 2;
      const cy = (this.target[2] + this.target[4]) / 2;
      const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]
        .map(([px, py]) => rotatePoint(px, py, cx, cy, this.viewRotation));
      strand[1] = Math.min(...corners.map(p => p[0]));
      strand[2] = Math.min(...corners.map(p => p[1]));
      strand[3] = Math.max(...corners.map(p => p[0]));
      strand[4] = Math.max(...corners.map(p => p[1]));
    }
    if (this.viewFlip) {
      const sum = this.target[1] + this.target[3];
      const left = strand[1];
      strand[1] = sum - strand[3];
      strand[3] = sum - left;
    }
    mutate(strand, compose(scale(this.getScaleFactor()), translate(-this.target[1], -this.target[2])));

    return {
      // visible: visible[0] !== 0,
      x: strand[1],
      y: strand[2],
      width: strand[3] - strand[1],
      height: strand[4] - strand[2],
      strand,
    };
  }

  /**
   * Set scale
   *
   * This will set the scale of the target, with an optional origin.
   *
   * @param scaleFactor
   * @param origin
   */
  setScale(scaleFactor: number, origin?: { x: number; y: number }) {
    mutate(
      this.target,
      scaleAtOrigin(
        scaleFactor,
        origin ? origin.x : this.target[1] + (this.target[3] - this.target[1]) / 2,
        origin ? origin.y : this.target[2] + (this.target[4] - this.target[2]) / 2
      )
    );
    this.pendingUpdate = true;
  }

  /**
   * Sync runtime instances
   *
   * Allows a single controller to drive 2 runtime instances, or 2 controllers to both
   * control each other.
   *
   * @param runtime
   */
  syncTo(runtime: Runtime) {
    const oldTarget = this.target;
    this.target = runtime.target;
    this.pendingUpdate = true;

    // Return an unsubscribe.
    return () => {
      this.target = oldTarget;
    };
  }

  /**
   * Stop the runtime
   *
   * Stops the internal clock, where no more updates will occur. Returns a function to restart it.
   */
  stop(): () => void {
    if (typeof this.stopId !== 'undefined') {
      window.cancelAnimationFrame(this.stopId);
      this.stopId = undefined;
    }

    return () => {
      this.render(performance.now());
    };
  }

  reset() {
    this.renderer.reset();
    this.resetReadyState('runtime-reset');
  }

  /** Permanently release this runtime. Use stop() for a temporary pause. */
  comparison?: ComparisonController;
  private comparisonSubscribers = new Set<() => void>();
  setComparison(comparison: ComparisonController | undefined) {
    this.comparison = comparison;
    for (const listener of this.comparisonSubscribers) listener();
    this.updateNextFrame();
  }
  subscribeComparison(listener: () => void) {
    this.comparisonSubscribers.add(listener);
    return () => { this.comparisonSubscribers.delete(listener); };
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.comparison?.destroy();
    this.comparisonSubscribers.clear();
    this.stopControllers();
    this.stop();
    this.reset();
    this.unsubscribeWorld();
    for (const hooks of Object.values(this.hooks)) hooks.length = 0;
    this.debugSubscribers.clear();
    this.viewportSubscribers.clear();
  }

  /** Pause rendering and image requests while retaining the current view. */
  setIdle(idle: boolean) {
    if (this.idle === idle) return;
    this.idle = idle;
    this.renderer.setIdle?.(idle);
    this.lastTime = performance.now();
    this.updateNextFrame();
  }

  resetReadyState(reason: AtlasReadyResetReason = 'manual') {
    this.ready = false;
    this.readyCycle += 1;
    this.readyReason = reason;
    this.readyTimestamp = undefined;
    if (this.renderer.resetReadyState) {
      this.renderer.resetReadyState(reason);
    }
    this.pendingUpdate = true;
  }

  getReadyState(): {
    ready: boolean;
    cycle: number;
    reason: AtlasReadyResetReason;
    timestamp?: number;
  } {
    return {
      ready: this.ready,
      cycle: this.readyCycle,
      reason: this.readyReason,
      timestamp: this.readyTimestamp,
    };
  }

  selectZone(zone: number | string) {
    this.world.selectZone(zone);
    this.pendingUpdate = true;
  }

  goToZone(
    id: string,
    options: {
      paddingPx?: number | { left?: number; right?: number; top?: number; bottom?: number };
      immediate?: boolean;
    } = {}
  ): boolean {
    const zone = this.world.getZoneById(id);
    if (!zone) {
      return false;
    }

    zone.recalculateBounds();
    if (zone.points[0] === 0) {
      return false;
    }

    this.world.selectZone(id);

    const homeTarget = this.getHomeTarget({
      position: zone.points,
      paddingPx: options.paddingPx,
    });

    if (options.immediate) {
      this.transitionManager.stopTransition();
      this.setViewport(homeTarget);
      this.constrainBounds(this.target, { ref: true });
      this.updateControllerPosition();
      this.pendingUpdate = true;
      return true;
    }

    this.transitionManager.applyTransition(
      DnaFactory.singleBox(homeTarget.width, homeTarget.height, homeTarget.x, homeTarget.y),
      undefined,
      {
        duration: 1000,
        easing: easingFunctions.easeOutExpo,
        constrain: false,
      }
    );
    this.updateNextFrame();
    this.pendingUpdate = true;

    return true;
  }

  deselectZone() {
    this.world.deselectZone();
    this.pendingUpdate = true;
  }

  getZoneRuntimeState(zoneId: string, viewport: Projection = this.getViewport()): RuntimeZoneState {
    const zone = this.world.getZoneById(zoneId);
    if (!zone) {
      return {
        zoneId,
        exists: false,
        active: false,
        visibleInViewport: false,
      };
    }

    zone.recalculateBounds();
    const active = this.world.getActiveZone()?.id === zoneId;

    if (zone.points[0] === 0) {
      return {
        zoneId,
        exists: true,
        active,
        visibleInViewport: false,
      };
    }

    const zoneX = zone.points[1];
    const zoneY = zone.points[2];
    const zoneWidth = zone.points[3] - zone.points[1];
    const zoneHeight = zone.points[4] - zone.points[2];
    const visibleInViewport =
      zoneX < viewport.x + viewport.width &&
      zoneX + zoneWidth > viewport.x &&
      zoneY < viewport.y + viewport.height &&
      zoneY + zoneHeight > viewport.y;

    return {
      zoneId,
      exists: true,
      active,
      visibleInViewport,
    };
  }

  hook<Name extends keyof RuntimeHooks, Arg = UnwrapHookArg<Name>>(name: keyof RuntimeHooks, arg: Arg) {
    const len = this.hooks[name].length;
    if (len !== 0) {
      for (let x = 0; x < len; x++) {
        this.hooks[name][x](arg as any);
      }
    }
  }

  registerHook<Name extends keyof RuntimeHooks, Hook = UnwrapHook<Name>>(name: Name, hook: Hook) {
    this.hooks[name].push(hook as any);
    return () => {
      this.hooks[name] = (this.hooks[name] as any[]).filter((e) => e !== (hook as any));
    };
  }

  /**
   * Render
   *
   * The hottest path in the runtime, called every 16.7ms, if possible in the future be double-timed on 120hz monitors.
   *
   * @   param t
   */
  render = (t: number) => {
    if (this.idle) {
      this.lastTime = t;
      this.stopId = window.requestAnimationFrame(this.render);
      return;
    }
    const delta = t - this.lastTime;

    if (this.isCommitting || (this.fpsLimit && delta < 1000 / this.fpsLimit)) {
      this.stopId = window.requestAnimationFrame(this.render);
      return;
    }

    this.lastTime = t;
    // First flush
    this.world.flushSubscriptions();
    // Set up our loop.
    this.stopId = window.requestAnimationFrame(this.render);

    // Called every frame.
    this.hook('useFrame', delta);

    let pendingUpdate = this.pendingUpdate;
    const rendererPendingUpdate = this.renderer.pendingUpdate();
    const worldPendingUpdate = this.world.hasPendingAnimation();
    const debugEnabled = this.hasDebugSubscribers();

    if (this.transitionManager.hasPending()) {
      this.transitionManager.runTransition(this.target, delta);

      this.pendingUpdate = true;
      pendingUpdate = true;
      this.updateControllerPosition();
    }

    if (worldPendingUpdate) {
      this.pendingUpdate = true;
      pendingUpdate = true;
    }

    if (
      !this.firstRender &&
      !pendingUpdate &&
      // Check if there was a pending update from the renderer.
      !rendererPendingUpdate &&
      !worldPendingUpdate &&
      // Then check the points, the first will catch invalidation.
      this.target[0] === this.lastTarget[0] &&
      // The following are x1, y1, x2, y2 points of the target.
      this.target[1] === this.lastTarget[1] &&
      this.target[2] === this.lastTarget[2] &&
      this.target[3] === this.lastTarget[3] &&
      this.target[4] === this.lastTarget[4]
    ) {
      // Nothing to do, target didn't change since last time.
      return;
    }

    // Group.
    // console.groupCollapsed(`Previous frame took ${delta} ${delta > 17 ? '<-' : ''} ${delta > 40 ? '<--' : ''}`);
    const frame = ++this.debugFrame;
    let paintCount = 0;

    if (debugEnabled) {
      this.emitDebug({
        type: 'frame-start',
        at: t,
        runtimeId: this.id,
        frame,
        delta,
        mode: this.mode,
        pendingUpdate,
        rendererPendingUpdate,
        target: [this.target[1], this.target[2], this.target[3], this.target[4]],
      });
    }

    this.hook('useBeforeFrame', delta);
    // Before everything kicks off, add a hook.
    this.hookOptions.viewRotation = this.viewRotation;
    this.hookOptions.viewFlip = this.viewFlip;
    this.hookOptions.viewCenter = { x: this.width * this.getScaleFactor() / 2, y: this.height * this.getScaleFactor() / 2 };
    this.renderer.beforeFrame(this.world, delta, this.target, this.hookOptions);
    // Calculate a scale factor by passing in the height and width of the target.
    const scaleFactor = this.getScaleFactor();
    // Get the points to render based on this scale factor and the current x,y,w,h in the target buffer.
    const comparisonBounds = this.renderer.getRendererScreenPosition();
    const comparison = this.comparison?.getState().enabled && comparisonBounds?.width && comparisonBounds?.height
      ? { controller: this.comparison, width: comparisonBounds.width, height: comparisonBounds.height } : undefined;
    const points = this.renderer.getPointsAt(this.world, this.target, this.aggregate, scaleFactor, this.getVisibleWorldBounds(), { comparison });
    const pointsLen = points.length;

    for (let p = 0; p < pointsLen; p++) {
      // each point is an array of [SpacialContent, Strand, Strand]
      // The first is used to get real rendering data, like Image URLs etc.
      // The second is the points themselves for the layer. If this is a single
      // image this will be a single set of 5 points, for tiled images, it will be
      // the correct list of tiles, and a much longer list of points.
      const paint = points[p][0];
      const point = points[p][1];
      const transformation = points[p][2];

      // This is the position of the points. We apply the transform that came with the points.
      // The points before the transformation are just points relative to their parent (canvas?)
      // When we apply the transform, they become relative to the viewer. Both of these point
      // values are useful, but for rendering, we want the viewer-points.
      // @todo add option in renderer to omit this transform, instead passing it as a param.
      const position = transformation ? transform(point, transformation, this.transformBuffer) : point;
      // Another hook before painting a layer.

      

      this.renderer.prepareLayer(
        paint,
        paint.__parent && transformation
          ? transform(paint.__parent.crop || paint.__parent.points, transformation)
          : position,
        points[p][3]
      );

      // For loop helps keep this fast, looping through all of the tiles that make up an image.
      // This could be a single point, where len is one.
      const totalTiles = position.length / 5;
      for (let i = 0; i < totalTiles; i++) {
        const key = i * 5;
        // First key position tells us if we should render or not. A 0 will usually
        // indicate that the image is off-screen.
        if (position[key] === 0) {
          continue;
        }

        // This is the most expensive call by a long shot, the client implementation.
        // In the reference Canvas implementation, this will grab the URL of the image,
        // load it into an image tag and then paint it onto the canvas at the viewer points.
        this.renderer.paint(
          paint,
          i,
          position[key + 1],
          position[key + 2],
          position[key + 3] - position[key + 1],
          position[key + 4] - position[key + 2]
        );
        paintCount++;
        if (debugEnabled) {
          let imageUrl: string | undefined;
          if ((paint as any).getImageUrl) {
            try {
              imageUrl = (paint as any).getImageUrl(i);
            } catch (err) {
              imageUrl = undefined;
            }
          }
          this.emitDebug({
            type: 'paint',
            at: t,
            runtimeId: this.id,
            frame,
            layerIndex: p,
            tileIndex: i,
            x: position[key + 1],
            y: position[key + 2],
            width: position[key + 3] - position[key + 1],
            height: position[key + 4] - position[key + 2],
            paintId: (paint as any).id || `${p}:${i}`,
            paintType: paint?.constructor?.name || paint.type || 'UnknownPaint',
            ownerId: (paint as any).__owner?.value?.id,
            compositeId: (paint as any).__parent?.id,
            imageUrl,
          });
        }
        this.hook('useAfterPaint', paint);
      }

      this.renderer.finishLayer(paint, point);
    }
    // A final hook after the entire frame is complete.
    this.renderer.afterFrame(this.world, delta, this.target, this.hookOptions);
    // Mark this frame as consumed before running after-frame hooks so hooks can request the next frame.
    this.pendingUpdate = false;
    this.notifyViewportChange();
    this.hook('useAfterFrame', delta);
    // Finally at the end, we set up the frame we just rendered.
    this.lastTarget[0] = this.target[0];
    this.lastTarget[1] = this.target[1];
    this.lastTarget[2] = this.target[2];
    this.lastTarget[3] = this.target[3];
    this.lastTarget[4] = this.target[4];
    // We've just finished our first render.
    this.firstRender = false;
    this.logNextRender = false;
    if (!this.ready && this.renderer.isReady()) {
      this.ready = true;
      this.readyTimestamp = performance.now();
      this.world.trigger('ready');
    }

    if (debugEnabled) {
      this.emitDebug({
        type: 'frame-end',
        at: t,
        runtimeId: this.id,
        frame,
        delta,
        scaleFactor,
        paintCount,
        ready: this.ready,
        pendingUpdate: this.pendingUpdate,
        worldWidth: this.world.width,
        worldHeight: this.world.height,
        target: [this.target[1], this.target[2], this.target[3], this.target[4]],
      });
    }
    // Flush world subscriptions.
    this.world.flushSubscriptions();
    const updates = this.world.getScheduledUpdates(this.getVisibleWorldBounds(), scaleFactor);
    const len = updates.length;
    if (len > 0) {
      for (let i = 0; i < len; i++) {
        const update = updates[len - i - 1]();
        if (update) {
          update.then(() => {
            this.pendingUpdate = true;
          });
        } else {
          this.pendingUpdate = true;
        }
      }
    }
  };

  updateNextFrame() {
    this.pendingUpdate = true;
  }

  addDebugSubscriber(callback: (event: RuntimeDebugEvent) => void) {
    this.debugSubscribers.add(callback);
    return () => {
      this.removeDebugSubscriber(callback);
    };
  }

  removeDebugSubscriber(callback: (event: RuntimeDebugEvent) => void) {
    this.debugSubscribers.delete(callback);
  }

  private hasDebugSubscribers() {
    return this.debugSubscribers.size > 0;
  }

  private emitDebug(event: RuntimeDebugEvent) {
    if (this.debugSubscribers.size === 0) {
      return;
    }
    for (const callback of this.debugSubscribers) {
      callback(event);
    }
  }
}
