import { nanoid } from 'nanoid';
import type { Runtime } from './renderer/runtime';
import type { Projection } from './types';
import type { AtlasViewer } from './atlas';
import { positionHost } from './modules/shared/positioned-host';

export type AnnotationRegion = Projection & { id: string };
export type AnnotationMode = 'idle' | 'drawing' | 'editing';
export type AnnotationState = {
  items: readonly AnnotationRegion[];
  selected: string | null;
  mode: AnnotationMode;
};
export type AnnotationEditorOptions = {
  /** Initial regions, managed by the editor. */
  items?: readonly AnnotationRegion[];
  /** Controlled regions. The caller applies edits in onChange. */
  regions?: readonly AnnotationRegion[];
  selected?: string | null;
  mode?: AnnotationMode;
  onChange?: (items: AnnotationRegion[]) => void;
  onSelect?: (id: string | null) => void;
  onModeChange?: (mode: AnnotationMode) => void;
  deselectOnOutsideClick?: boolean;
  style?: Partial<CSSStyleDeclaration>;
  selectedStyle?: Partial<CSSStyleDeclaration>;
  handleStyle?: Partial<CSSStyleDeclaration>;
};

export function createAnnotationController(initial: AnnotationEditorOptions = {}) {
  let options = initial;
  let revision = 0;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());
  function resolve({ items, selected, mode }: AnnotationState, config = options): AnnotationState {
    items = config.regions ?? items;
    mode = config.mode ?? mode;
    selected = config.selected === undefined ? selected : config.selected;
    if (mode === 'drawing' || config.mode === 'idle') selected = null;
    else {
      if (selected !== null && !items.some((item) => item.id === selected)) selected = null;
      mode = selected === null ? 'idle' : 'editing';
    }
    return { items, selected, mode };
  }
  let state = resolve({ items: initial.items ?? [], selected: null, mode: 'idle' });
  function change(mode: AnnotationMode, selected: string | null, items?: AnnotationRegion[]) {
    const before = state;
    revision++;
    state = resolve({ items: items ?? before.items, mode, selected });
    notify();
    if (items) options.onChange?.(items);
    if (selected !== before.selected) options.onSelect?.(selected);
    if (mode !== before.mode) options.onModeChange?.(mode);
  }
  return {
    getState: () => state,
    stateFor: (config: AnnotationEditorOptions) => resolve(state, config),
    getRevision: () => revision,
    getOptions: () => options,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(next: AnnotationEditorOptions) {
      options = next;
      state = resolve(state);
      notify();
    },
    draw: () => change('drawing', null),
    select(id: string | null) {
      if (id === null || state.items.some((item) => item.id === id)) change(id === null ? 'idle' : 'editing', id);
    },
    cancel: () => change('idle', null),
    removeSelected() {
      if (state.selected !== null)
        change(
          'idle',
          null,
          state.items.filter((item) => item.id !== state.selected)
        );
    },
    save(region: AnnotationRegion) {
      if (state.mode === 'drawing') change('idle', null, [...state.items, region]);
      else if (state.selected === region.id)
        change(
          'editing',
          region.id,
          state.items.map((item) => (item.id === region.id ? region : item))
        );
    },
  };
}

export type AnnotationController = ReturnType<typeof createAnnotationController>;
type Point = { x: number; y: number };
const corners = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

type Drag = {
  pointerId: number;
  start: Point;
  original: AnnotationRegion;
  anchor?: Point;
  offset?: Point;
  preview: AnnotationRegion;
  drawing: boolean;
};

/** A DOM overlay shares camera coordinates and leaves world bounds and Home untouched. */
export function attachAnnotationEditor(runtime: Runtime, surface: HTMLElement, editor: AnnotationController) {
  const host = surface.parentElement;
  if (!host) throw new Error('Mount the viewer before attaching an annotation editor');
  const release = positionHost(host);
  const doc = surface.ownerDocument;
  const win = doc.defaultView!;
  const overlay = doc.createElement('div');
  overlay.className = 'atlas-annotation-editor';
  overlay.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none';
  host.appendChild(overlay);
  const originalTouchAction = surface.style.touchAction;
  const originalCursor = surface.style.cursor;
  const needsTabIndex = !surface.hasAttribute('tabindex');
  if (needsTabIndex) surface.tabIndex = 0;
  surface.style.touchAction = 'none';
  let drag: Drag | undefined;
  let handled = false;

  function render() {
    const { items, selected, mode } = editor.getState();
    const options = editor.getOptions();
    overlay.dataset.mode = mode;
    surface.style.cursor = mode === 'drawing' ? 'crosshair' : originalCursor;
    const scale = runtime.getScaleFactor();
    const nodes = doc.createDocumentFragment();
    function draw(item: AnnotationRegion, active: boolean) {
      const { x, y, width, height, id } = item;
      const point = runtime.worldToViewer(x, y, 0, 0);
      const box = doc.createElement('div');
      box.dataset.annotationId = id;
      Object.assign(box.style, {
        border: '2px solid white',
        backgroundColor: 'rgba(0,80,200,.16)',
        boxShadow: '0 0 0 1px #0008',
        ...options.style,
        ...(active ? options.selectedStyle : {}),
        position: 'absolute',
        boxSizing: 'border-box',
        transformOrigin: '0 0',
        left: point.x + 'px',
        top: point.y + 'px',
        width: width * scale + 'px',
        height: height * scale + 'px',
        transform: 'scaleX(' + (runtime.viewFlip ? -1 : 1) + ') rotate(' + runtime.viewRotation + 'deg)',
      });
      if (active)
        for (const [cx, cy] of corners) {
          const handle = doc.createElement('span');
          Object.assign(handle.style, {
            width: '12px',
            height: '12px',
            borderRadius: '50%',
            background: 'white',
            border: '1px solid #123',
            ...options.handleStyle,
            position: 'absolute',
            left: cx * 100 + '%',
            top: cy * 100 + '%',
            transform: 'translate(-50%,-50%)',
          });
          box.appendChild(handle);
        }
      nodes.appendChild(box);
    }
    for (const item of items) draw(drag?.original.id === item.id ? drag.preview : item, item.id === selected);
    if (drag?.drawing) draw(drag.preview, false);
    overlay.replaceChildren(nodes);
  }

  function point(event: PointerEvent) {
    const bounds = surface.getBoundingClientRect();
    return runtime.viewerToWorld(event.clientX - bounds.left, event.clientY - bounds.top);
  }
  function releaseDrag() {
    if (!drag) return;
    const id = drag.pointerId;
    drag = undefined;
    if (surface.hasPointerCapture?.(id)) surface.releasePointerCapture(id);
    render();
  }
  function start(event: PointerEvent) {
    if (drag && event.pointerId !== drag.pointerId) {
      releaseDrag();
      return;
    }
    if (drag || event.button !== 0 || runtime.sketchPanOverride) return;
    handled = false;
    const start = point(event);
    const { items, selected, mode } = editor.getState();
    const drawing = mode === 'drawing';
    let original = items.find((item) => item.id === selected);
    let anchor: Point | undefined;
    let offset: Point | undefined;
    if (drawing) {
      original = { id: nanoid(), ...start, width: 0, height: 0 };
      anchor = start;
    } else {
      if (original) {
        const { x, y, width, height } = original;
        const corner = corners.find(
          ([cx, cy]) => Math.hypot(start.x - x - cx * width, start.y - y - cy * height) * runtime.getScaleFactor() <= 10
        );
        if (corner) {
          anchor = { x: x + (1 - corner[0]) * width, y: y + (1 - corner[1]) * height };
          offset = { x: start.x - x - corner[0] * width, y: start.y - y - corner[1] * height };
        }
      }
      if (!anchor)
        original = [...items]
          .reverse()
          .find(
            ({ x, y, width, height }) => start.x >= x && start.y >= y && start.x <= x + width && start.y <= y + height
          );
      if (!original) return;
      if (original.id !== selected) editor.select(original.id);
    }
    handled = true;
    event.preventDefault();
    event.stopImmediatePropagation();
    runtime.panMomentumActive = false;
    runtime.transitionManager.stopTransition({ preserveResume: false });
    surface.focus({ preventScroll: true });
    surface.setPointerCapture?.(event.pointerId);
    drag = { pointerId: event.pointerId, start, original, anchor, offset, preview: original, drawing };
    render();
  }
  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.stopImmediatePropagation();
    const { anchor, original, start } = drag;
    const current = point(event);
    const x = current.x - (drag.offset?.x ?? 0);
    const y = current.y - (drag.offset?.y ?? 0);
    drag.preview = anchor
      ? {
          ...original,
          x: Math.min(x, anchor.x),
          y: Math.min(y, anchor.y),
          width: Math.abs(x - anchor.x),
          height: Math.abs(y - anchor.y),
        }
      : { ...original, x: original.x + x - start.x, y: original.y + y - start.y };
    render();
  }
  function finish(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    move(event);
    const { preview, start } = drag;
    const end = point(event);
    releaseDrag();
    if (
      preview.width > 0 &&
      preview.height > 0 &&
      Math.hypot(end.x - start.x, end.y - start.y) * runtime.getScaleFactor() >= 1
    )
      editor.save(preview);
  }
  function cancel(event: PointerEvent) {
    if (event.pointerId === drag?.pointerId) releaseDrag();
  }
  function block(event: Event) {
    if (drag) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }
  function click(event: MouseEvent) {
    if (handled) {
      handled = false;
      event.stopImmediatePropagation();
    } else if (editor.getState().selected !== null && editor.getOptions().deselectOnOutsideClick !== false)
      editor.cancel();
  }
  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (drag) releaseDrag();
      else editor.cancel();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (editor.getState().selected === null) return;
      event.preventDefault();
      editor.removeSelected();
    }
  }
  const unsubscribe = editor.subscribe(() => {
    const { mode, selected, items } = editor.getState();
    if (drag && (drag.drawing ? mode !== 'drawing' : selected !== drag.original.id || !items.includes(drag.original)))
      releaseDrag();
    else render();
  });
  const unwatch = runtime.addViewportChangeListener(render);
  surface.addEventListener('pointerdown', start, true);
  surface.addEventListener('touchstart', block, { capture: true, passive: false });
  surface.addEventListener('mousedown', block, true);
  surface.addEventListener('click', click, true);
  surface.addEventListener('keydown', key);
  surface.addEventListener('lostpointercapture', cancel);
  win.addEventListener('pointermove', move, true);
  win.addEventListener('pointerup', finish, true);
  win.addEventListener('pointercancel', cancel, true);
  win.addEventListener('blur', releaseDrag);
  render();
  return () => {
    releaseDrag();
    unwatch();
    unsubscribe();
    surface.removeEventListener('pointerdown', start, true);
    surface.removeEventListener('touchstart', block, true);
    surface.removeEventListener('mousedown', block, true);
    surface.removeEventListener('click', click, true);
    surface.removeEventListener('keydown', key);
    surface.removeEventListener('lostpointercapture', cancel);
    win.removeEventListener('pointermove', move, true);
    win.removeEventListener('pointerup', finish, true);
    win.removeEventListener('pointercancel', cancel, true);
    win.removeEventListener('blur', releaseDrag);
    overlay.remove();
    surface.style.touchAction = originalTouchAction;
    surface.style.cursor = originalCursor;
    if (needsTabIndex) surface.removeAttribute('tabindex');
    release();
  };
}

export function createAnnotationEditor(
  viewer: Pick<AtlasViewer, 'canvas' | 'runtime' | 'onDestroy'>,
  options: AnnotationEditorOptions = {}
) {
  const editor = createAnnotationController(options);
  const destroy = viewer.onDestroy(attachAnnotationEditor(viewer.runtime, viewer.canvas, editor));
  return { ...editor, destroy };
}
