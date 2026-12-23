import type { LayerContext } from '../modules/comparison/geometry';
import type { PaintSelectionOptions } from '../world-objects/paint';
import { SpacialContent } from '../spacial-content';
import { World } from '../world';
import { Paint } from '../world-objects';
import { PositionPair } from '../types';
import { Strand } from '@atlas-viewer/dna';
import { HookOptions } from './runtime';
import type { ImagePreloadOptions } from '../modules/shared/image-request-pool';
import type { AtlasReadyResetReason } from '../modules/shared/ready-events';

export interface Renderer {
  readonly supportsViewportClip?: boolean;
  readonly supportsCompositionContext?: boolean;
  beforeFrame(world: World, delta: number, target: Strand, options: HookOptions): void;
  paint(paint: SpacialContent, index: number, x: number, y: number, width: number, height: number): void;
  afterFrame(world: World, delta: number, target: Strand, options: HookOptions): void;
  getScale(width: number, height: number, dpi?: boolean): number;
  prepareLayer(paint: SpacialContent, point: Strand, context?: LayerContext): void;
  finishLayer(paint: SpacialContent, point: Strand): void;
  afterPaintLayer(paint: SpacialContent, transform?: Strand): void;
  pendingUpdate(): boolean;
  /** In demand mode, indicate work that can progress by drawing another frame. */
  needsFrame?(): boolean;
  /** Wake the runtime when a renderer has new asynchronous work to display. */
  setInvalidate?(invalidate?: () => void): void;
  getPointsAt(world: World, target: Strand, aggregate: Strand, scaleFactor: number, selectionTarget?: Strand, options?: PaintSelectionOptions): Paint[];
  getViewportBounds(world: World, target: Strand, padding: number): PositionPair | null;
  isReady(): boolean;
  resize(): void;
  resize(width?: number, height?: number): void;
  triggerResize?: () => void;
  resetReadyState?: (reason?: AtlasReadyResetReason) => void;
  resetImageFadeState?: () => void;
  setIdle?: (idle: boolean) => void;
  preloadImages?: (urls: readonly string[], options?: ImagePreloadOptions) => Promise<void>;

  reset(): void;
  /** Release permanent resources. Called instead of reset on final unmount. */
  dispose?(): void;
  getRendererScreenPosition():
    | { x: number; y: number; width: number; height: number; top: number; left: number }
    | undefined;
}
