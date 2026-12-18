import { positionHost } from './modules/shared/positioned-host';
import type { AtlasCamera } from './viewport-camera';
import type { Position, Projection } from './types';

/** A side of an annotation rectangle on which a popup may be placed. */
export type AtlasPopupPlacement = 'top' | 'right' | 'bottom' | 'left';

export type AtlasPopupOptions = {
  /** The Atlas camera whose CSS-pixel coordinate system the container uses. */
  camera: Pick<AtlasCamera, 'toScreen'> & { subscribe(listener: () => void): () => void };
  /** An overlay element aligned with the Atlas canvas. */
  container: HTMLElement;
  /** The HTML element to position. It remains owned by the caller. */
  element: HTMLElement;
  /** The world-space annotation rectangle to follow. */
  region: Projection;
  /** Preferred side of the annotation. Defaults to bottom. */
  placement?: AtlasPopupPlacement;
  /** Gap between the annotation and popup, in CSS pixels. Defaults to 8. */
  offset?: number;
  /** Minimum distance from the overlay edges, in CSS pixels. Defaults to 8. */
  padding?: number;
};

export type AtlasPopup = {
  /** Change the world-space rectangle without replacing the popup. */
  update(region: Projection): void;
  /** Recalculate after caller-controlled content or layout changes. */
  refresh(): void;
  /** Remove subscriptions and restore the inline styles managed by this popup. */
  destroy(): void;
};

export type AnchorTarget = { point: Position; region?: never } | { region: Projection; point?: never };
export type AnchorOptions = AnchorTarget & {
  placement?: AtlasPopupPlacement | 'center';
  /** CSS pixels between the anchor and its reference edge. Defaults to zero. */
  offset?: number;
  /** Keep a constant CSS size, or scale with world units. */
  scale?: 'screen' | 'world';
  /** Hide offscreen targets by default. Clamp pins them to the viewport edge. */
  offscreen?: 'hide' | 'clamp' | 'show';
  /** Edge clearance for clamped anchors, in CSS pixels. */
  padding?: number;
};
export type AtlasAnchorOptions = AnchorOptions &
  Pick<AtlasPopupOptions, 'container' | 'element'> & {
    camera: AtlasPopupOptions['camera'] & { read(): { scaleFactor: number } };
  };
export type AtlasAnchor = Omit<AtlasPopup, 'update'> & {
  update(target: Position | Projection): void;
};

function asRegion(target: Position | Projection): Projection {
  return 'width' in target ? target : { x: target.x, y: target.y, width: 0, height: 0 };
}

/** Follow a point or region without automatic popup flipping. The caller owns the element. */
export function createAnchor(options: AtlasAnchorOptions): AtlasAnchor {
  if (!!options.point === !!options.region) throw new TypeError('Expected an anchor point or region');
  return positionOverlay(options, asRegion(options.point ?? options.region), true);
}

type Bounds = { left: number; top: number; right: number; bottom: number; width: number; height: number };

function validateRegion(region: Projection) {
  if (
    ![region.x, region.y, region.width, region.height].every(Number.isFinite) ||
    region.width < 0 ||
    region.height < 0
  ) {
    throw new RangeError('A popup region requires finite coordinates and non-negative dimensions');
  }
}

function validateDistance(value: number | undefined, name: string, fallback: number) {
  const result = value ?? fallback;
  if (!Number.isFinite(result) || result < 0) throw new RangeError(`${name} must be a non-negative finite number`);
  return result;
}

function opposite(side: AtlasPopupPlacement): AtlasPopupPlacement {
  return side === 'top' ? 'bottom' : side === 'bottom' ? 'top' : side === 'left' ? 'right' : 'left';
}

function clamp(value: number, min: number, max: number) {
  // A popup wider than the available overlay cannot be fully contained. Centre it
  // rather than pinning an arbitrary edge.
  return min > max ? (min + max) / 2 : Math.min(Math.max(value, min), max);
}

function format(value: number) {
  return `${Math.round(value * 100) / 100}px`;
}

/**
 * Position an HTML popup next to a world-space annotation rectangle.
 *
 * `container` should be the positioned overlay that shares the canvas's size and
 * origin. The popup is not appended or removed; this keeps the primitive usable
 * with any rendering framework.
 */
export function createPopup(options: AtlasPopupOptions): AtlasPopup {
  return positionOverlay(options, options.region, false);
}

function positionOverlay(
  options: AtlasPopupOptions | AtlasAnchorOptions,
  initial: Projection,
  anchor: boolean
): AtlasAnchor {
  const { camera, container, element } = options;
  const scaleWithWorld = 'scale' in options && options.scale === 'world';
  const offscreen = 'offscreen' in options ? options.offscreen : undefined;
  const clampToView = !anchor || offscreen === 'clamp';
  if (!container || !element) throw new TypeError('A popup requires a container and element');
  validateRegion(initial);
  const offset = validateDistance(options.offset, 'offset', anchor ? 0 : 8);
  const padding = validateDistance(options.padding, 'padding', anchor ? 0 : 8);
  let region = { ...initial };
  let destroyed = false;
  const original = {
    position: element.style.position,
    left: element.style.left,
    top: element.style.top,
    visibility: element.style.visibility,
    transform: element.style.transform,
    transformOrigin: element.style.transformOrigin,
  };
  const release = positionHost(container);
  Object.assign(element.style, { position: 'absolute', left: '0px', top: '0px' });
  if (scaleWithWorld) element.style.transformOrigin = '0 0';
  const view = container.ownerDocument.defaultView;
  let size = { width: 0, height: 0 };
  let viewSize = { width: 0, height: 0 };
  let previous: { visible: boolean; x?: number; y?: number; scale?: number } | undefined;

  function measure() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width && height) viewSize = { width, height };
    else {
      const rect = container.getBoundingClientRect();
      viewSize = { width: width || rect.width, height: height || rect.height };
    }
    const rect = element.getBoundingClientRect();
    size = { width: element.offsetWidth || rect.width, height: element.offsetHeight || rect.height };
  }

  function referenceBounds(): Bounds {
    if (!region.width && !region.height) {
      const { x, y } = camera.toScreen(region);
      return { left: x, right: x, top: y, bottom: y, width: 0, height: 0 };
    }
    // Transform all corners: Runtime's camera rotates world rectangles, so two
    // diagonal points alone would produce an incorrect screen-space bounding box.
    const corners = [
      camera.toScreen({ x: region.x, y: region.y }),
      camera.toScreen({ x: region.x + region.width, y: region.y }),
      camera.toScreen({ x: region.x, y: region.y + region.height }),
      camera.toScreen({ x: region.x + region.width, y: region.y + region.height }),
    ];
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const point of corners) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      top = Math.min(top, point.y);
      bottom = Math.max(bottom, point.y);
    }
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }

  function place(side: AtlasPopupPlacement | 'center', reference: Bounds, width: number, height: number) {
    switch (side) {
      case 'center':
        return {
          x: reference.left + (reference.width - width) / 2,
          y: reference.top + (reference.height - height) / 2,
        };
      case 'top':
        return { x: reference.left + (reference.width - width) / 2, y: reference.top - height - offset };
      case 'right':
        return { x: reference.right + offset, y: reference.top + (reference.height - height) / 2 };
      case 'left':
        return { x: reference.left - width - offset, y: reference.top + (reference.height - height) / 2 };
      default:
        return { x: reference.left + (reference.width - width) / 2, y: reference.bottom + offset };
    }
  }

  function mainOverflow(
    side: AtlasPopupPlacement,
    position: { x: number; y: number },
    width: number,
    height: number,
    view: { width: number; height: number }
  ) {
    if (side === 'top') return Math.max(0, padding - position.y);
    if (side === 'bottom') return Math.max(0, position.y + height - (view.height - padding));
    if (side === 'left') return Math.max(0, padding - position.x);
    return Math.max(0, position.x + width - (view.width - padding));
  }

  function refresh() {
    if (destroyed) return;
    const view = viewSize;
    const reference = referenceBounds();
    const visible =
      view.width > 0 &&
      view.height > 0 &&
      (offscreen === 'show' ||
        offscreen === 'clamp' ||
        (reference.right >= 0 &&
          reference.left <= view.width &&
          reference.bottom >= 0 &&
          reference.top <= view.height));
    if (!visible) {
      if (previous?.visible !== false) element.style.visibility = 'hidden';
      previous = { visible: false };
      return;
    }
    if (previous?.visible !== true) element.style.visibility = original.visibility;
    const scale = scaleWithWorld && 'read' in camera ? camera.read().scaleFactor : 1;
    const width = size.width * scale;
    const height = size.height * scale;
    const side = options.placement ?? (anchor ? 'center' : 'bottom');
    let position = place(side, reference, width, height);
    if (!anchor && side !== 'center') {
      const alternateSide = opposite(side);
      const alternate = place(alternateSide, reference, width, height);
      if (
        mainOverflow(side, position, width, height, view) > mainOverflow(alternateSide, alternate, width, height, view)
      ) {
        position = alternate;
      }
    }
    const x = clampToView ? clamp(position.x, padding, view.width - width - padding) : position.x;
    const y = clampToView ? clamp(position.y, padding, view.height - height - padding) : position.y;
    if (!previous || previous.x !== x || previous.y !== y || previous.scale !== scale || !previous.visible) {
      const zoom = scaleWithWorld ? ` scale(${scale})` : '';
      element.style.transform = `translate3d(${format(x)}, ${format(y)}, 0)${zoom}${
        original.transform && original.transform !== 'none' ? ` ${original.transform}` : ''
      }`;
    }
    previous = { visible: true, x, y, scale };
  }

  let unsubscribe: (() => void) | undefined;
  const onResize = () => {
    if (destroyed) return;
    measure();
    refresh();
  };
  let observer: ResizeObserver | undefined;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    unsubscribe?.();
    observer?.disconnect();
    view?.removeEventListener('resize', onResize);
    Object.assign(element.style, original);
    release();
  }
  try {
    unsubscribe = camera.subscribe(refresh);
    view?.addEventListener('resize', onResize);
    const ResizeObserverClass = view?.ResizeObserver ?? globalThis.ResizeObserver;
    observer = ResizeObserverClass ? new ResizeObserverClass(onResize) : undefined;
    observer?.observe(container);
    observer?.observe(element);
    onResize();
  } catch (error) {
    destroy();
    throw error;
  }

  return {
    update(target) {
      if (destroyed) return;
      const nextRegion = asRegion(target);
      validateRegion(nextRegion);
      region = { ...nextRegion };
      refresh();
    },
    refresh: onResize,
    destroy,
  };
}
