import { ViewportClipHosts } from '../comparison/clip-hosts';
import type { LayerContext } from '../comparison/geometry';
import { compositionClipPath } from './composition-clip-path';
import type { PaintSelectionOptions } from '../../world-objects/paint';
import type { Strand } from '@atlas-viewer/dna';
import { Box } from '../../objects/box';
import { Text } from '../../objects/text';
import type { HookOptions } from '../../renderer/runtime';
import type { Renderer } from '../../renderer/renderer';
import type { SpacialContent } from '../../spacial-content/spacial-content';
import type { PositionPair } from '../../types';
import { Stylesheet } from '../../utility/stylesheet';
import type { World } from '../../world';
import type { Paint } from '../../world-objects/paint';

export type OverlayRendererOptions = {
  sheetPrefix: string;
  box: boolean;
  text: boolean;
  inlineStyles: boolean;
  triggerResize: () => void;
  background: string;
};

export class OverlayRenderer implements Renderer {
  readonly supportsViewportClip = true;
  readonly supportsCompositionContext = true;
  private clipHosts: ViewportClipHosts;
  private layerContext?: LayerContext;
  private composedHosts = new WeakSet<HTMLElement>();
  htmlContainer: HTMLDivElement;
  visible: Array<Text | Box | SpacialContent> = [];
  previousVisible: Array<Text | Box | SpacialContent> = [];
  htmlIds: string[] = [];
  firstMeaningfulPaint = false;
  rendererPosition: DOMRect;
  stylesheet: Stylesheet;
  options: OverlayRendererOptions;
  paintTx = 1;
  zIndex = 0;
  classes: {
    hostClassName: string;
    interactive: string;
    nonInteractive: string;
  };

  constructor(htmlContainer: HTMLDivElement, options?: Partial<OverlayRendererOptions>) {
    this.htmlContainer = htmlContainer;
    this.clipHosts = new ViewportClipHosts(htmlContainer);
    this.htmlContainer.innerHTML = '';
    this.rendererPosition = this.htmlContainer.getBoundingClientRect();
    this.options = {
      triggerResize: () => {},
      box: false,
      text: false,
      sheetPrefix: '',
      inlineStyles: false,
      background: '',
      ...(options || {}),
    };
    this.stylesheet = new Stylesheet({ sheetPrefix: this.options.sheetPrefix });
    if (!this.options.inlineStyles) {
      this.htmlContainer.appendChild(this.stylesheet.getElement());
    }

    if (this.options.background) {
      this.htmlContainer.classList.add(
        this.stylesheet.addStylesheet(`
        background: ${this.options.background};
      `)
      );
    }

    // Default classes.
    this.classes = {
      hostClassName: this.stylesheet.addStylesheet(`
        position: absolute;
        transform-origin: 0px 0px;
      `),
      interactive: this.stylesheet.addStylesheet(`pointer-events: all`),
      nonInteractive: this.stylesheet.addStylesheet(`pointer-events: none`),
    };
    this.stylesheet.updateSheet();
  }

  /**
   * Whether this paint should get an HTML overlay host at all -- must stay
   * in sync with what paint() below treats as "has a host" (it reads
   * paint.__host.tx unconditionally once this is true), since createHtmlHost
   * is the only thing that ever sets __host. They used to be two separately
   * written conditions that quietly drifted apart: this one didn't check
   * options.text, so a plain <paragraph>/Text with none of
   * className/html/href never got __host created, and paint() then threw
   * reading .tx off it. Sharing one method removes that failure mode.
   *
   * Must include paint.props.href in the Box branch: createHtmlHost below
   * still special-cases href to build an <a> host even with no
   * className/html/options.box, and that host is what HTMLPortal.tsx's
   * box.__onCreate hook needs to ever fire for an href-only box. Dropping
   * it here once made that condition inconsistent with createHtmlHost's own
   * -- exactly the drift this method exists to prevent.
   */
  private shouldHostPaint(paint: SpacialContent): paint is Text | Box {
    return (
      (this.options.text && paint instanceof Text) ||
      (paint instanceof Box && !!(this.options.box || paint.props.className || paint.props.html || paint.props.href))
    );
  }

  createHtmlHost(paint: Text | Box) {
    if (this.htmlContainer && this.shouldHostPaint(paint)) {
      const div = document.createElement(paint.props.href ? 'a' : 'div');
      if (paint.props.href) {
        div.style.display = 'block';
        (div as HTMLAnchorElement).href = paint.props.href;
        const target = paint.props.hrefTarget || '_blank';
        (div as HTMLAnchorElement).target = target;
        if (target !== '_self') {
          (div as HTMLAnchorElement).rel = 'noopener noreferrer';
        }
      }
      div.title = paint.props.title || '';
      if (this.options.inlineStyles) {
        div.style.display = 'block';
        div.style.position = 'absolute';
        div.style.overflow = 'hidden';
        div.style.transformOrigin = '0px 0px';
      } else {
        div.classList.add(this.classes.hostClassName);
      }
      paint.__host = { element: div, revision: null, relative: false };
      this.updateHtmlHost(paint, paint.width, paint.height);
      if (paint.__onCreate) {
        paint.__onCreate();
      }
    }
  }

  triggerResize() {
    this.options.triggerResize();
  }

  updateHtmlHost(paint: Text | Box, width?: number, height?: number) {
    if (paint.__revision !== paint.__host.revision) {
      const div = paint.__host.element;
      const classes = [this.classes.hostClassName];

      if (paint.props.interactive) {
        if (this.options.inlineStyles) {
          div.style.pointerEvents = 'all';
        } else {
          classes.push(this.classes.interactive);
        }
      } else {
        if (this.options.inlineStyles) {
          div.style.pointerEvents = 'none';
        } else {
          classes.push(this.classes.nonInteractive);
        }
      }

      if (paint.props.href) {
        div.style.display = 'block';
        (div as HTMLAnchorElement).href = paint.props.href;
        const target = paint.props.hrefTarget || '_blank';
        (div as HTMLAnchorElement).target = target;
        if (target !== '_self') {
          (div as HTMLAnchorElement).rel = 'noopener noreferrer';
        } else {
          (div as HTMLAnchorElement).rel = '';
        }
      } else if ((div as HTMLAnchorElement).href) {
        (div as HTMLAnchorElement).removeAttribute('href');
      }

      if (paint.props.title) {
        div.title = paint.props.title || '';
      }

      if (paint.props.className) {
        classes.push(paint.props.className);
        if (paint.hovering) {
          classes.push(`${paint.props.className}--hover`);
        }
        if (paint.pressing) {
          classes.push(`${paint.props.className}--active`);
        }
      }

      if (paint.props.relativeStyle) {
        div.style.width = `${width || paint.width}px`;
        div.style.height = `${height || paint.height}px`;
      } else {
        div.style.width = `${paint.width}px`;
        div.style.height = `${paint.height}px`;
      }

      const style = (paint.props as any).style;
      if (style) {
        Object.assign(
          div.style,
          (paint.props as any).style || {},
          (paint as any).hovering ? (paint.props as any).hoverStyles || {} : {},
          (paint as any).pressing ? (paint.props as any).pressStyles || {} : {}
        );
        return;
      }

      if (this.options.text && paint instanceof Text) {
        if (paint.text) {
          div.innerText = paint.text;
        }
        if (paint.backgroundColor) {
          div.style.backgroundColor = paint.backgroundColor;
        }
        if (paint.color) {
          div.style.color = paint.color;
        }
        if (paint.props.font) {
          div.style.font = paint.props.font;
        }
        if (paint.props.textAlign) {
          div.style.textAlign = paint.props.textAlign;
        }
        paint.__host.revision = paint.__revision;
        const classNames = classes.join(' ');
        div.className = classNames;
        div.part = classNames;
      }
      if (paint instanceof Box && (this.options.box || paint.props.className || paint.props.html)) {
        if (paint.props.backgroundColor) {
          div.style.backgroundColor = paint.props.backgroundColor;
        }
        if (paint.props.border !== div.style.border) {
          div.style.border = paint.props.border;
        }
      }

      const classNames = classes.join(' ');
      div.className = classNames;
      div.part = classNames;
    }
  }

  afterFrame(world: World, delta: number, target: Strand): void {
    this.stylesheet.updateSheet();

    for (const prev of this.previousVisible) {
      if (this.visible.indexOf(prev) === -1) {
        // Disposal can release the host before the renderer processes this frame.
        const element = prev.__host?.element;
        const root = element && this.clipHosts.root(element);
        if (
          // HTML container
          this.htmlContainer &&
          // Previous ID
          prev.__id &&
          // Is it in the list.
          this.htmlIds.indexOf(prev.__id) !== -1 &&
          root?.parentNode === this.htmlContainer
        ) {
          this.clipHosts.remove(element);
        }
      }
    }
    // Set them.
    this.previousVisible = this.visible;
  }

  afterPaintLayer(paint: SpacialContent, transform?: Strand): void {
    // No-op
  }

  private viewTransform = '';

  beforeFrame(world: World, delta: number, target: Strand, options?: HookOptions): void {
    const center = options?.viewCenter;
    this.viewTransform = (options?.viewRotation || options?.viewFlip) && center
      ? `translate(${center.x}px, ${center.y}px) ${options.viewFlip ? 'scaleX(-1) ' : ''}rotate(${options.viewRotation || 0}deg) translate(${-center.x}px, ${-center.y}px) ` : '';
    this.stylesheet.clearClasses();
    this.paintTx++;
    this.zIndex = 0;
    this.visible = [];
  }

  getPointsAt(world: World, target: Strand, aggregate: Strand, scaleFactor: number, selectionTarget?: Strand, options?: PaintSelectionOptions): Paint[] {
    return world.getPointsAt(target, aggregate, scaleFactor, selectionTarget, options);
  }

  getScale(width: number, height: number): number {
    const w = this.rendererPosition.width / width;
    const h = this.rendererPosition.height / height;
    return w < h ? h : w;
  }

  getViewportBounds(world: World, target: Strand, padding: number): PositionPair | null {
    return null;
  }

  isReady(): boolean {
    return true;
  }

  paint(paint: SpacialContent, index: number, x: number, y: number, width: number, height: number): void {
    this.zIndex++;

    // shouldHostPaint's own comment covers why this can no longer diverge
    // from createHtmlHost's condition -- paint.__host is only ever set
    // there, so this branch is never taken without a host having already
    // been created. The paint.__host truthiness check is kept anyway
    // (main's own independent defense against the same class of crash) as
    // a cheap extra guard against any other host-creation path this
    // condition doesn't know about.
    if (this.shouldHostPaint(paint) && paint.__host && paint.__host.tx !== this.paintTx) {
      this.visible.push(paint);
      paint.__host.tx = this.paintTx;

      if (this.htmlContainer) {
        this.updateHtmlHost(paint, width, height);

        const scale = width / paint.width;
        const element: HTMLDivElement = paint.__host.element;
        element.style.zIndex = `${this.zIndex}`;

        const composition = this.layerContext?.composition;
        if (composition) {
          const localScale = paint.props.relativeStyle ? 1 : scale || 1;
          element.style.transform = `${this.viewTransform}matrix(${composition.transform.join(',')}) translate(${x}px, ${y}px) scale(${localScale})`;
          element.style.clipPath = compositionClipPath(composition, x, y, localScale);
          element.style.opacity = String(composition.opacity * (this.boxOpacity(paint) ?? 1));
          this.composedHosts.add(element);
        } else if (paint.props.relativeStyle) {
          element.style.transform = `${this.viewTransform}translate(${Math.round(x)}px, ${Math.round(y)}px)`;
          // element.style.transformOrigin = '0px 0px';
        } else {
          // How to rotate overlays.. but don't do it.
          // element.style.transform = `${this.viewTransform}translate(${Math.round(x)}px, ${Math.round(y)}px) translate(${width/2}px, ${height/2}px) rotate(${paint.__owner.value?.rotation || 0}deg) translate(-${width/2}px, -${height/2}px) scale(${scale})`;
          element.style.transform = `${this.viewTransform}translate(${Math.round(x)}px, ${Math.round(y)}px) scale(${scale})`;
          // element.style.transformOrigin = '0px 0px';
        }

        if (!composition && this.composedHosts.delete(element)) {
          element.style.clipPath = '';
          const opacity = this.boxOpacity(paint);
          element.style.opacity = opacity === undefined ? '' : String(opacity);
        }
        if (this.previousVisible.indexOf(paint) === -1) {
          this.htmlContainer.appendChild(this.clipHosts.root(element));
        }
        this.clipHosts.update(element, this.layerContext?.viewportClip);
        if (this.htmlIds.indexOf(paint.__id) === -1) {
          this.htmlIds.push(paint.__id);
        }
      }
    }
  }

  private boxOpacity(paint: Text | Box) {
    if (!(paint instanceof Box)) return undefined;
    return (
      (paint.pressing ? paint.props.pressStyles?.opacity : undefined) ??
      (paint.hovering ? paint.props.hoverStyles?.opacity : undefined) ??
      paint.props.style?.opacity
    );
  }

  pendingUpdate(): boolean {
    return false;
  }

  prepareLayer(paint: SpacialContent, _points?: Strand, context?: LayerContext): void {
    this.layerContext = context;
    if (!paint.__host) {
      if (paint instanceof Text || paint instanceof Box) {
        this.createHtmlHost(paint);
      }
    }
  }

  resize(width?: number, height?: number): void {
    if (typeof width !== 'undefined' && typeof height !== 'undefined') {
      this.htmlContainer.style.width = `${width}px`;
      this.htmlContainer.style.height = `${height}px`;
    }
    this.rendererPosition = this.htmlContainer.getBoundingClientRect();
  }

  getRendererScreenPosition() {
    return this.rendererPosition;
  }

  finishLayer() {}

  reset() { this.clipHosts.reset(); }
}
