import { corners, identity, localTransform, multiply } from '../../core/container-geometry';
import { compositionClipPath } from '../overlay-renderer/composition-clip-path';
import { ViewportClipHosts } from '../comparison/clip-hosts';
import type { HookOptions } from '../../renderer/runtime';
import type { LayerContext } from '../comparison/geometry';
import type { PaintSelectionOptions } from '../../world-objects/paint';
import { Renderer } from '../../renderer/renderer';
import { World } from '../../world';
import { Paint } from '../../world-objects/paint';
import { Strand } from '@atlas-viewer/dna';
import { SpacialContent } from '../../spacial-content/spacial-content';
import { PositionPair } from '../../types';
import { SingleImage } from '../../spacial-content/single-image';
import { isWarpedImage } from '../../spacial-content/warped-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { Stylesheet } from '../../utility/stylesheet';
import type { AtlasImageLoadErrorEvent } from '../shared/image-load-events';

type StaticRendererOptions = {
  onImageError?: (event: AtlasImageLoadErrorEvent) => void;
  imageClass: string;
  addPart: boolean;
  setDraggableFalse: boolean;
  /** When paired with another renderer, delegate unsupported tiles. */
  shouldPaintImage?: (paint: SpacialContent, index: number) => boolean;
  widthStylesheet: boolean;
  sheetPrefix: string;
  background: string;
};

export class StaticRenderer implements Renderer {
  readonly supportsViewportClip = true;
  readonly supportsCompositionContext = true;
  container: HTMLElement;
  width: number;
  height: number;
  pending = true;
  options: StaticRendererOptions;
  stylesheet: Stylesheet;
  zIndex = 0;
  lastKnownScale = 1;
  rendererPosition: DOMRect;
  private clipHosts: ViewportClipHosts;
  private layerContext?: LayerContext;
  private viewTransform = '';
  private idle = false;
  private unsupportedWarps = new WeakSet<SpacialContent>();
  private loadingImages = new Set<HTMLImageElement>();
  private pausedImages = new Map<HTMLImageElement, string>();

  constructor(container: HTMLElement, options?: Partial<StaticRendererOptions>) {
    this.container = container;
    this.clipHosts = new ViewportClipHosts(container);
    this.rendererPosition = container.getBoundingClientRect();
    const { width, height } = this.rendererPosition;
    this.width = width;
    this.height = height;
    this.options = {
      addPart: false,
      setDraggableFalse: false,
      imageClass: '',
      widthStylesheet: false,
      sheetPrefix: 'position-',
      background: '#000',
      ...(options || {}),
    };
    this.stylesheet = new Stylesheet({ sheetPrefix: this.options.sheetPrefix });
    this.container.classList.add(
      this.stylesheet.addStylesheet(`
        background: ${this.options.background};
      `)
    );
    if (this.options.widthStylesheet) {
      this.container.appendChild(this.stylesheet.getElement());
    }
  }

  isReady(): boolean {
    return true;
  }

  resize() {
    this.rendererPosition = this.container.getBoundingClientRect();
    this.width = this.rendererPosition.width;
    this.height = this.rendererPosition.height;
    this.pending = true;
  }

  getRendererScreenPosition() {
    return this.rendererPosition;
  }

  afterFrame(world: World, delta: number, target: Strand): void {
    this.stylesheet.updateSheet();

    // Keep the ordered arrays for callers, but diff visible tiles in linear time.
    for (const element of this.currentlyVisible) this.currentElements.add(element);
    for (const item of this.previouslyVisible) {
      if (!this.currentElements.has(item)) {
        this.clipHosts.remove(item);
      }
    }

    for (const item of this.currentlyVisible) {
      if (!this.previousElements.has(item)) {
        const root = this.clipHosts.root(item);
        if (root.parentElement !== this.container) this.container.appendChild(root);
      }
    }

    const spare = this.previousElements;
    this.previousElements = this.currentElements;
    this.currentElements = spare;
    spare.clear();
    this.previouslyVisible = this.currentlyVisible;
    this.currentlyVisible = [];
    this.pending = false;
  }

  afterPaintLayer(paint: SpacialContent, transform?: Strand): void {}

  beforeFrame(world: World, delta: number, target: Strand, options?: HookOptions): void {
    const center = options?.viewCenter;
    this.viewTransform = center
      ? `translate(${center.x}px,${center.y}px) ${options?.viewFlip ? 'scaleX(-1)' : ''} rotate(${
          options?.viewRotation || 0
        }deg) translate(${-center.x}px,${-center.y}px) `
      : '';
    this.stylesheet.clearClasses();
    this.zIndex = 0;
  }

  getPointsAt(
    world: World,
    target: Strand,
    aggregate: Strand,
    scaleFactor: number,
    selectionTarget?: Strand,
    options?: PaintSelectionOptions
  ): Paint[] {
    return world.getPointsAt(target, aggregate, scaleFactor, selectionTarget, options);
  }

  getScale(width: number, height: number): number {
    // It shouldn't happen, but it will. If the canvas is a different shape
    // to the viewport, then this will choose the largest scale to use.
    if (Number.isNaN(width) || Number.isNaN(height)) {
      return this.lastKnownScale;
    }

    const w = this.width / width;
    const h = this.height / height;
    const scale = w < h ? h : w;

    if (!Number.isNaN(scale)) {
      this.lastKnownScale = scale;
    }

    return this.lastKnownScale;
  }

  getViewportBounds(world: World, target: Strand, padding: number): PositionPair | null {
    return null;
  }

  private previousElements = new Set<HTMLElement>();
  private currentElements = new Set<HTMLElement>();
  currentlyVisible: HTMLElement[] = [];
  previouslyVisible: HTMLElement[] = [];

  createImage() {
    const image = document.createElement('img');

    if (this.options.imageClass) {
      image.className = this.options.imageClass;
      if (this.options.addPart) {
        image.setAttribute('part', this.options.imageClass);
      }
    } else {
      image.style.position = 'absolute';
      image.style.pointerEvents = 'none';
      image.style.userSelect = 'none';
    }
    if (this.options.setDraggableFalse) {
      image.setAttribute('draggable', 'false');
    }
    return image;
  }

  private loadImage(image: HTMLImageElement, src: string) {
    this.loadingImages.add(image);
    image.onload = image.onerror = () => {
      this.loadingImages.delete(image);
      image.onload = image.onerror = null;
    };
    image.src = src;
  }

  paint(paint: SpacialContent, index: number, x: number, y: number, width: number, height: number): void {
    if (this.idle || (this.options.shouldPaintImage && !this.options.shouldPaintImage(paint, index))) return;
    let composition = this.layerContext?.composition;
    let transform = composition?.transform;
    if (isWarpedImage(paint)) {
      const tile = paint.getWarpTile(index);
      if (!tile?.indices.length) return;
      if (!tile.affine || tile.resourceMask || tile.destinationMask) {
        // A mesh or mask cannot be represented by a CSS affine transform.
        // Skip only this paint and report once per resource, not on every frame.
        if (!this.unsupportedWarps.has(paint)) {
          this.unsupportedWarps.add(paint);
          const error = new Error('StaticRenderer skipped a warped image. Use Canvas for meshes and masks.');
          console.warn(error.message);
          this.options.onImageError?.({
            renderer: 'dom',
            severity: 'recoverable',
            contentId: paint.id,
            tileIndex: index,
            willRetry: false,
            error,
          });
        }
        return;
      }
      // CSS maps the decoded image directly into the frame. The affine
      // coefficients are relative to the projected tile's top left.
      const sx = width / (tile.bounds.x2 - tile.bounds.x1);
      const sy = height / (tile.bounds.y2 - tile.bounds.y1);
      const projection = multiply([sx, 0, 0, sy, x, y], tile.affine);
      if (!Number.isFinite(sx + sy) || projection[0] * projection[3] === projection[1] * projection[2]) return;
      transform = multiply(transform ?? identity, projection);
      x = y = 0;
      const n = index * 5;
      width = paint.display.points[n + 3] - paint.display.points[n + 1];
      height = paint.display.points[n + 4] - paint.display.points[n + 2];
    }
    this.zIndex++;
    let element: HTMLImageElement;
    if (paint instanceof SingleImage) {
      if (!paint.__host) paint.__host = this.container.appendChild(this.createImage());
      // Canvas and WebGL can already own host buffers on this image. Keep
      // those intact while retaining the original DOM-only host shape.
      element = typeof paint.__host.hasAttribute === 'function'
        ? paint.__host
        : (paint.__host.staticImage ??= this.createImage());
      if (!element.hasAttribute('src')) this.loadImage(element, paint.uri);
    } else if (paint instanceof TiledImage) {
      paint.__host ??= {};
      const images = (paint.__host.images ??= []);
      if (!images[index]) images[index] = this.container.appendChild(this.createImage());
      element = images[index];
      if (!element.hasAttribute('src')) this.loadImage(element, paint.getImageUrl(index));
    } else return;

    if (paint instanceof SingleImage && paint.source) {
      const source = paint.source;
      transform ??= identity;
      const clip = corners({ x, y, width, height }, transform);
      composition = { transform, clips: [...(composition?.clips ?? []), clip], opacity: composition?.opacity ?? 1 };
      x -= source.x * width / source.width;
      y -= source.y * height / source.height;
      width *= paint.display.width / source.width;
      height *= paint.display.height / source.height;
    }
    this.currentlyVisible.push(element);
    element.style.zIndex = String(this.zIndex);
    // The legacy seam allowance is one screen pixel. Applying it in image
    // coordinates instead would stretch details as the camera zooms in.
    const bleed = transform ? 0 : 1;
    if (this.options.widthStylesheet) {
      element.className =
        this.options.imageClass +
        ' ' +
        this.stylesheet.addStylesheet(`width:${(width + bleed).toFixed(2)}px;height:${(height + bleed).toFixed(2)}px;`);
    } else {
      element.style.width = `${width + bleed}px`;
      element.style.height = `${height + bleed}px`;
    }

    if (paint.display.rotation) {
      const pivot = {
        x: x + width / 2 - (paint.crop?.[index * 5 + 1] ?? 0),
        y: y + height / 2 - (paint.crop?.[index * 5 + 2] ?? 0),
      };
      transform = multiply(transform ?? identity, localTransform(0, 0, 1, paint.display.rotation, pivot));
    }
    element.style.opacity = String(paint.style.opacity * (composition?.opacity ?? 1));
    element.style.transformOrigin = '0 0';
    element.style.transform = `${this.viewTransform}${
      transform ? `matrix(${transform.join(',')}) ` : ''
    }translate(${x}px, ${y}px)`;
    element.style.clipPath =
      composition && transform
        ? compositionClipPath(
            transform === composition.transform ? composition : { ...composition, transform },
            x,
            y,
            1
          )
        : '';
    this.clipHosts.update(element, this.layerContext?.viewportClip);
  }

  pendingUpdate(): boolean {
    return !this.idle && this.pending;
  }

  setIdle(idle: boolean) {
    if (this.idle === idle) return;
    this.idle = idle;
    if (idle) {
      for (const image of this.loadingImages) {
        const src = image.getAttribute('src');
        if (src && !image.complete) {
          this.pausedImages.set(image, src);
          image.onload = image.onerror = null;
          this.loadingImages.delete(image);
          image.removeAttribute('src');
        }
      }
    } else {
      for (const [image, src] of this.pausedImages) this.loadImage(image, src);
      this.pausedImages.clear();
      this.pending = true;
    }
  }

  prepareLayer(paint: SpacialContent, _points?: Strand, context?: LayerContext): void {
    this.layerContext = context;
  }
  finishLayer(paint: SpacialContent): void {
    this.layerContext = undefined;
  }
  reset() {
    for (const element of new Set([...this.previouslyVisible, ...this.currentlyVisible]))
      this.clipHosts.remove(element);
    this.previousElements.clear();
    this.currentElements.clear();
    this.previouslyVisible = [];
    this.currentlyVisible = [];
    this.clipHosts.reset();
    this.layerContext = undefined;
    this.viewTransform = '';
    this.setIdle(true);
    for (const image of this.loadingImages) image.onload = image.onerror = null;
    this.loadingImages.clear();
    this.pausedImages.clear();
    this.idle = false;
    this.pending = true;
  }
}
