import type { LayerContext } from '../comparison/geometry';
import type { PaintSelectionOptions } from '../../world-objects/paint';
import { Renderer } from '../../renderer/renderer';
import { Paint } from '../../world-objects/paint';
import { World } from '../../world';
import { Strand } from '@atlas-viewer/dna';
import { SpacialContent } from '../../spacial-content/spacial-content';
import { PositionPair } from '../../types';
import type { HookOptions } from '../../renderer/runtime';
import type { ImagePreloadOptions } from '../shared/image-request-pool';
import type { AtlasReadyResetReason } from '../shared/ready-events';

export class CompositeRenderer implements Renderer {
  private skippedRenderer = -1;
  get supportsCompositionContext() {
    return this.renderers.every(
      (renderer, index) => (index === 0 && !!this.canComposeOnPrimary) || !!renderer.supportsCompositionContext
    );
  }
  get usingCompositionFallback() {
    return this.skippedRenderer === 0;
  }
  get supportsViewportClip() {
    return this.renderers.every((renderer) => !!renderer.supportsViewportClip);
  }
  renderers: Renderer[] = [];
  length: number;

  constructor(
    renderers: Array<Renderer | undefined>,
    /** When supplied, the second renderer can take over the primary renderer's entire paint pass. */
    private readonly canComposeOnPrimary?: (paint: Paint) => boolean
  ) {
    for (const renderer of renderers) {
      if (renderer) {
        this.renderers.push(renderer);
      }
    }
    this.length = this.renderers.length;
    if (canComposeOnPrimary && this.length < 2) {
      throw new Error('Composition fallback requires a secondary renderer');
    }
  }

  afterFrame(world: World, delta: number, target: Strand, options: HookOptions): void {
    for (let i = 0; i < this.length; i++) {
      this.renderers[i].afterFrame(world, delta, target, options);
    }
  }

  afterPaintLayer(paint: SpacialContent, transform?: Strand): void {
    for (let i = 0; i < this.length; i++) {
      if (i === this.skippedRenderer) continue;
      this.renderers[i].afterPaintLayer(paint, transform);
    }
  }

  beforeFrame(world: World, delta: number, target: Strand, options: HookOptions): void {
    for (let i = 0; i < this.length; i++) {
      this.renderers[i].beforeFrame(world, delta, target, options);
    }
  }

  triggerResize() {
    for (let i = 0; i < this.length; i++) {
      const renderer = this.renderers[i];
      if (renderer.triggerResize) {
        renderer.triggerResize();
      }
    }
  }

  getPointsAt(
    world: World,
    target: Strand,
    aggregate: Strand,
    scaleFactor: number,
    selectionTarget?: Strand,
    options?: PaintSelectionOptions
  ): Paint[] {
    const paints = this.renderers[0].getPointsAt(world, target, aggregate, scaleFactor, selectionTarget, options);
    if (this.canComposeOnPrimary) {
      // Composed frames need one ordered paint pass. Both surfaces still clear
      // and prune stale requests in beforeFrame/afterFrame.
      this.skippedRenderer = -1;
      if (paints.some((paint) => !!paint[3]?.composition)) {
        this.skippedRenderer = paints.every(this.canComposeOnPrimary) ? 1 : 0;
      }
    }
    return paints;
  }

  getScale(width: number, height: number): number {
    return this.renderers[0].getScale(width, height);
  }

  getViewportBounds(world: World, target: Strand, padding: number): PositionPair | null {
    return this.renderers[0].getViewportBounds(world, target, padding);
  }

  getRendererScreenPosition() {
    return this.renderers[0].getRendererScreenPosition();
  }

  isReady(): boolean {
    for (let i = 0; i < this.length; i++) {
      if (!this.renderers[i].isReady()) {
        return false;
      }
    }
    return true;
  }

  paint(paint: SpacialContent, index: number, x: number, y: number, width: number, height: number): void {
    for (let i = 0; i < this.length; i++) {
      if (i === this.skippedRenderer) continue;
      this.renderers[i].paint(paint, index, x, y, width, height);
    }
  }

  pendingUpdate(): boolean {
    for (let i = 0; i < this.length; i++) {
      if (this.renderers[i].pendingUpdate()) {
        return true;
      }
    }
    return false;
  }

  needsFrame(): boolean {
    return this.renderers.some((renderer) => renderer.needsFrame?.() ?? renderer.pendingUpdate());
  }

  setInvalidate(invalidate?: () => void) {
    for (const renderer of this.renderers) renderer.setInvalidate?.(invalidate);
  }

  prepareLayer(paint: SpacialContent, point: Strand, context?: LayerContext): void {
    for (let i = 0; i < this.length; i++) {
      if (i === this.skippedRenderer) continue;
      this.renderers[i].prepareLayer(paint, point, context);
    }
  }

  finishLayer(paint: SpacialContent, point: Strand): void {
    for (let i = 0; i < this.length; i++) {
      if (i === this.skippedRenderer) continue;
      this.renderers[i].finishLayer(paint, point);
    }
  }

  resize(width?: number, height?: number): void {
    for (let i = 0; i < this.length; i++) {
      this.renderers[i].resize(width, height);
    }
  }

  dispose() {
    for (const renderer of this.renderers) {
      if (renderer.dispose) renderer.dispose();
      else renderer.reset();
    }
  }

  reset() {
    for (let i = 0; i < this.length; i++) {
      this.renderers[i].reset();
    }
  }

  setIdle(idle: boolean) {
    for (const renderer of this.renderers) {
      renderer.setIdle?.(idle);
    }
  }

  resetReadyState(reason?: AtlasReadyResetReason) {
    for (let i = 0; i < this.length; i++) {
      if (this.renderers[i].resetReadyState) {
        this.renderers[i].resetReadyState?.(reason);
      }
    }
  }

  async preloadImages(urls: readonly string[], options?: ImagePreloadOptions) {
    await Promise.all(this.renderers.map((renderer) => renderer.preloadImages?.(urls, options)));
  }

  resetImageFadeState() {
    for (let i = 0; i < this.length; i++) {
      if (this.renderers[i].resetImageFadeState) {
        this.renderers[i].resetImageFadeState?.();
      }
    }
  }
}
