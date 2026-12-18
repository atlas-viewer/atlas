import type { Runtime } from './renderer/runtime';

export type InsetOptions = {
  side: 'left' | 'right' | 'top' | 'bottom';
  /** Extra CSS pixels between the visible control and the fitted content. */
  gap?: number;
};

/** Reserve space at home for an edge-aligned control. Detach to release its space. */
export function observeInset(runtime: Runtime, element: HTMLElement, { side, gap = 0 }: InsetOptions): () => void {
  const token = Symbol();
  let detached = false;
  let previous = 0;
  const measure = () => {
    if (detached) return;
    const bounds = element.getBoundingClientRect();
    const size = side === 'left' || side === 'right' ? bounds.width : bounds.height;
    const pixels = size > 0 ? Math.max(0, size + gap) : 0;
    if (pixels === previous) return;
    previous = pixels;
    runtime.setHomeInsetPx(token, side, pixels);
  };
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
  const view = element.ownerDocument.defaultView;
  if (observer) observer.observe(element, { box: 'border-box' });
  else view?.addEventListener('resize', measure);
  measure();
  return () => {
    if (detached) return;
    detached = true;
    observer?.disconnect();
    if (!observer) view?.removeEventListener('resize', measure);
    if (previous) runtime.setHomeInsetPx(token, side, 0);
  };
}
