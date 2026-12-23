import type { createHelper, Point } from 'polygon-editor';
import type { AtlasViewer } from '../../atlas';
import type { WorldObject } from '../../world-objects/world-object';
import { createSceneGeometry } from '../../core/scene-geometry';

export type PolygonHelper = ReturnType<typeof createHelper>;
type Host = Pick<AtlasViewer, 'canvas' | 'camera' | 'runtime' | 'onDestroy'>;
type XY = { x: number; y: number };
export type PolygonInputOptions = {
  /** The caller keeps ownership of the shape, callbacks, clock, tools and history. */
  helper: PolygonHelper;
  /** Shape mode lets empty space pan, clears selection on outside clicks and splits edges with the pointer.
   * Helper mode preserves the host's marquee, handles and tool policy. */
  pointerMode?: 'shape' | 'helper';
  /** In helper mode, let pointer drags on empty space select vertices instead of panning. */
  background?: 'pan' | 'select';
  /** Route shortcuts only when this surface has focus. */
  keyboard?: boolean;
  /** Disable when the host renderer provides its own cursors. */
  cursor?: boolean;
} & (
  | { target?: WorldObject; element?: never }
  | {
      target?: never;
      /** A portal's own SVG supplies the page-to-client transform. */
      element: {
        readonly current: SVGSVGElement | null;
      };
    }
);

type Overlay = {
  view(matrix: number[], scale: number, clip?: XY[]): void;
  highlight(index?: number | null): void;
  preview(edge?: Point): void;
  dispose(): void;
};

/** Bind a host-owned helper without installing a second renderer or taking over its clock. */
export function attachPolygonInput(viewer: Host, options: PolygonInputOptions) {
  return bindPolygonInput(viewer, options);
}

export function bindPolygonInput(
  viewer: Host,
  {
    helper,
    target,
    element,
    pointerMode = 'helper',
    background = 'pan',
    keyboard = false,
    cursor: manageCursor = true,
  }: PolygonInputOptions,
  overlay?: Overlay
) {
  const { canvas, camera, runtime } = viewer;
  const doc = canvas.ownerDocument;
  const win = doc.defaultView!;
  const needsFocus = keyboard && !element && !canvas.hasAttribute('tabindex');
  if (needsFocus) canvas.tabIndex = 0;
  const geometry = createSceneGeometry(viewer);
  let ready = true;
  let clip: XY[] | undefined;
  const project = (p: XY) => (target ? geometry.localToScreen(target, p) : camera.toScreen(p));
  function updateView() {
    if (element) return;
    const origin = project({ x: 0, y: 0 });
    const u = project({ x: 1, y: 0 });
    const v = project({ x: 0, y: 1 });
    const a = u.x - origin.x,
      b = u.y - origin.y,
      c = v.x - origin.x,
      d = v.y - origin.y;
    const scale = Math.hypot(a, b) || 1;
    if (helper.state.scale !== 1 / scale) helper.setScale(1 / scale);
    if (target) clip = geometry.visibleRegion(target)?.polygon;
    overlay?.view([a, b, c, d, origin.x, origin.y], scale, clip?.map(project));
  }
  updateView();
  const unsubscribe = camera.subscribe(() => {
    updateView();
    refreshHover();
  });
  const contacts = new Set<number>();
  let active: number | undefined;
  let handled = false;
  let inserting = false;
  let backdrop: PointerEvent | undefined;
  function restoreTool() {
    if (!inserting) return;
    inserting = false;
    helper.tools.setTool('pointer', true);
  }
  const touchAction = canvas.style.touchAction;
  canvas.style.touchAction = 'none';
  const originalCursor = canvas.style.cursor;
  const originalPriority = canvas.style.getPropertyPriority?.('cursor');
  let hover: PointerEvent | undefined;

  function cursor(value?: string, index?: number | null) {
    if (!manageCursor) return;
    const nextCursor = value ?? originalCursor;
    const priority = value ? 'important' : originalPriority;
    if (canvas.style.cursor !== nextCursor || canvas.style.getPropertyPriority?.('cursor') !== priority) {
      canvas.style.setProperty('cursor', nextCursor, priority);
    }
    overlay?.highlight(index);
  }
  function clearHover() {
    hover = undefined;
    overlay?.preview();
    cursor();
  }
  function point(e: MouseEvent): Point | undefined {
    let p: { x: number; y: number };
    if (element) {
      const m = element.current?.getScreenCTM();
      if (!m || !Number.isFinite(m.a * m.d - m.b * m.c) || m.a * m.d === m.b * m.c) return;
      const inv = m.inverse();
      const scale = 1 / Math.hypot(m.a, m.b);
      if (helper.state.scale !== scale) helper.setScale(scale);
      p = { x: inv.a * e.clientX + inv.c * e.clientY + inv.e, y: inv.b * e.clientX + inv.d * e.clientY + inv.f };
    } else {
      const rect = canvas.getBoundingClientRect();
      const screen = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      p = target ? geometry.screenToLocal(target, screen) : camera.toWorld(screen);
    }
    return [p.x, p.y];
  }
  function modifiers(e: MouseEvent) {
    for (const [name, held] of [
      ['Shift', e.shiftKey],
      ['Alt', e.altKey],
      ['Meta', e.metaKey || e.ctrlKey],
    ] as const) {
      if (held !== helper.state.slowState.modifiers[name]) {
        if (held) helper.modifiers.set(name);
        else helper.modifiers.unset(name);
      }
    }
  }
  function releasePointer() {
    const id = active;
    active = undefined;
    if (id !== undefined && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  function cancel(reason: string) {
    clearHover();
    releasePointer();
    helper.cancelGesture(reason);
    restoreTool();
    helper.modifiers.reset();
    helper.clock.flush();
  }
  function contact(e: PointerEvent) {
    // Another pane can consume its own pointerup before our window listener runs.
    if (e.button !== 0 || (e.target !== canvas && active === undefined)) return;
    contacts.add(e.pointerId);
    if (contacts.size > 1) backdrop = undefined;
    if (contacts.size > 1 && active !== undefined) cancel('multiple-pointers');
  }
  function hit(e: MouseEvent, syncModifiers = true) {
    const p = point(e);
    if (!p) return;
    // The viewport clipped against rectangular frames is convex.
    if (target) {
      if (!clip) return;
      const ring = clip;
      const sides = ring.map((a, i) => {
        const b = ring[(i + 1) % ring.length];
        return (b.x - a.x) * (p[1] - a.y) - (b.y - a.y) * (p[0] - a.x);
      });
      if (sides.some((s) => s > 1e-6) && sides.some((s) => s < -1e-6)) return;
    }
    if (syncModifiers) modifiers(e);
    const type = 'pointerType' in e ? e.pointerType : 'mouse';
    helper.setPointerType(type === 'touch' || type === 'pen' ? type : 'mouse');
    helper.pointer([p]);
    const s = helper.state.slowState;
    if (s.currentTool === 'hand') return;
    if (pointerMode === 'shape' && s.currentTool === 'pointer') {
      // Shape mode has no bounding-box handles. Only the actual outline and
      // its filled interior should intercept navigation, even after Select All.
      const state = helper.state;
      const vertex = s.closestPoint == null ? undefined : state.polygon.points[s.closestPoint];
      const nearVertex = vertex && Math.hypot(p[0] - vertex[0], p[1] - vertex[1]) < s.modifiers.proximity;
      if (!nearVertex && s.transitionIntentType !== 'move-bezier-control') {
        if (state.closestLinePoint && !s.modifiers.Meta && !s.isToolSwitchingLocked) {
          return { p, edge: state.closestLinePoint };
        }
        if (state.isOpen || !s.pointerInsideShape) return;
      }
    }
    // Host renderers can expose their own bounding boxes and marquee tools.
    if (
      background === 'pan' &&
      s.currentTool === 'pointer' &&
      !s.actionIntentType &&
      (!s.transitionIntentType || s.transitionIntentType === 'select-multiple-points')
    )
      return;
    return { p };
  }
  function refreshHover(syncModifiers = false) {
    if (!hover || active !== undefined || contacts.size) return;
    // The built-in overlay highlights a vertex directly. Custom renderers may also show guides.
    const inside = hit(hover, syncModifiers);
    if (!overlay) helper.clock.flush();
    if (!ready) return;
    overlay?.preview(inside?.edge);
    if (!inside) return cursor();
    if (inside.edge) return cursor('copy');
    const s = helper.state.slowState;
    cursor(s.cursor, s.transitionIntentType === 'move-point' ? s.closestPoint : undefined);
  }
  function over(e: PointerEvent) {
    if (active !== undefined || e.pointerType === 'touch' || e.buttons || contacts.size) return;
    hover = e;
    refreshHover(true);
  }
  function leave() {
    if (active !== undefined) return;
    clearHover();
    if (!helper.state.boxOrigin) {
      helper.blur();
      helper.clock.flush();
    }
  }
  function start(e: PointerEvent) {
    if (e.button !== 0) return;
    handled = false;
    backdrop = undefined;
    if (active !== undefined) return;
    clearHover();
    if (contacts.size > 1 || e.isPrimary === false) return;
    updateView();
    const match = hit(e);
    if (!match) {
      if (
        pointerMode === 'shape' &&
        helper.state.slowState.currentTool === 'pointer' &&
        helper.state.selectedPoints.length
      )
        backdrop = e;
      return;
    }
    const { p, edge } = match;
    if (edge) {
      // Delegate insertion, drag splitting, curve subdivision and history to the peer.
      helper.tools.setTool('pen', true);
      helper.pointer([p]);
      inserting = true;
    }
    active = e.pointerId;
    handled = true;
    block(e);
    runtime.panMomentumActive = false;
    runtime.transitionManager.stopTransition({ preserveResume: false });
    if (keyboard) (element?.current ?? canvas).focus({ preventScroll: true });
    if (!ready) return;
    try {
      canvas.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic events may have no active pointer. Window listeners still finish the drag.
    }
    helper.pointerDown(p);
    helper.clock.flush();
    if (ready) cursor(helper.state.slowState.cursor);
  }
  function move(e: PointerEvent) {
    if (active !== e.pointerId) return;
    block(e);
    // Movement reports the held buttons, not necessarily the button that changed.
    if (e.buttons && !(e.buttons & 1)) return;
    const p = point(e);
    if (!p) return cancel('unmeasurable');
    modifiers(e);
    helper.pointer([p]);
    helper.clock.flush();
    if (ready) cursor(helper.state.slowState.cursor);
  }
  function end(e: PointerEvent) {
    // Never commit a drag at the release coordinates of a different button.
    // Once the last button lifts, discard any preview even without pointer capture.
    const secondary = e.type === 'pointerup' && e.button !== 0;
    if (secondary && (e.buttons & 1)) return;
    contacts.delete(e.pointerId);
    const wasBackdrop = backdrop?.pointerId === e.pointerId;
    if (wasBackdrop && backdrop) {
      if (
        e.type === 'pointerup' &&
        !secondary &&
        Math.hypot(backdrop.clientX - e.clientX, backdrop.clientY - e.clientY) < 4
      ) {
        helper.tools.clearSelection();
        helper.clock.flush();
      }
      backdrop = undefined;
    }
    if (active !== e.pointerId) {
      if (wasBackdrop && e.target === canvas && e.type === 'pointerup') over(e);
      return;
    }
    block(e);
    if (secondary || e.type === 'pointercancel') return cancel('pointercancel');
    const p = point(e);
    if (!p) return cancel('unmeasurable');
    modifiers(e);
    helper.pointer([p]);
    const wasOpen = helper.state.isOpen;
    helper.pointerUp(p);
    if (pointerMode === 'shape' && wasOpen && !helper.state.isOpen && helper.state.slowState.currentTool === 'pen') {
      helper.tools.setTool('pointer', true);
    }
    if (inserting && helper.state.selectedPoints.length > 1) helper.tools.clearSelection();
    restoreTool();
    releasePointer();
    clearHover();
    helper.clock.flush();
    if (ready && e.target === canvas) {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      if (x >= 0 && x < rect.width && y >= 0 && y < rect.height) over(e);
    }
  }
  function lost(e: PointerEvent) {
    if (active === e.pointerId) cancel('lostpointercapture');
  }
  function releaseKeys() {
    for (const key of pressed) helper.key.up(key);
    pressed.clear();
  }
  function blur(event: Event) {
    if (event.target instanceof Element) return;
    releaseKeys();
    backdrop = undefined;
    contacts.clear();
    cancel('blur');
  }
  const pressed = new Set<string>();
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && active !== undefined) {
      cancel('escape');
      return;
    }
    if (!keyboard || e.defaultPrevented || doc.activeElement !== (element?.current ?? canvas)) return;
    const target = e.target as HTMLElement;
    if (target.isContentEditable || target.closest?.('input,textarea,select,[role="textbox"]')) return;
    pressed.add(e.key);
    if (helper.key.down(e.key)) e.preventDefault();
    helper.clock.flush();
    refreshHover();
  }
  function keyup(e: KeyboardEvent) {
    if (!pressed.delete(e.key)) return;
    helper.key.up(e.key);
    helper.clock.flush();
    refreshHover();
  }
  function doubleClick(e: MouseEvent) {
    if (e.button || contacts.size) return;
    const match = hit(e);
    if (!match || !helper.doubleClick(match.p)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    helper.clock.flush();
  }
  function block(e: Event) {
    if (active !== undefined) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }
  function click(e: MouseEvent) {
    if (handled) {
      handled = false;
      e.stopImmediatePropagation();
    }
  }
  win.addEventListener('pointerdown', contact, true);
  canvas.addEventListener('pointerdown', start, true);
  canvas.addEventListener('pointermove', over);
  canvas.addEventListener('pointerenter', over);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('mousedown', block, true);
  canvas.addEventListener('touchstart', block, { capture: true, passive: false });
  canvas.addEventListener('click', click, true);
  canvas.addEventListener('lostpointercapture', lost, true);
  win.addEventListener('pointermove', move, true);
  win.addEventListener('pointerup', end, true);
  win.addEventListener('pointercancel', end, true);
  // Captured blur also fires when the editor takes focus from another field.
  win.addEventListener('blur', blur);
  win.addEventListener('keydown', keydown, true);
  if (keyboard) win.addEventListener('keyup', keyup, true);
  canvas.addEventListener('dblclick', doubleClick, true);
  const destroy = viewer.onDestroy(() => {
    ready = false;
    win.removeEventListener('pointerdown', contact, true);
    canvas.removeEventListener('pointerdown', start, true);
    canvas.removeEventListener('pointermove', over);
    canvas.removeEventListener('pointerenter', over);
    canvas.removeEventListener('pointerleave', leave);
    canvas.removeEventListener('mousedown', block, true);
    canvas.removeEventListener('touchstart', block, true);
    canvas.removeEventListener('click', click, true);
    canvas.removeEventListener('lostpointercapture', lost, true);
    win.removeEventListener('pointermove', move, true);
    win.removeEventListener('pointerup', end, true);
    win.removeEventListener('pointercancel', end, true);
    win.removeEventListener('blur', blur);
    win.removeEventListener('keydown', keydown, true);
    win.removeEventListener('keyup', keyup, true);
    canvas.removeEventListener('dblclick', doubleClick, true);
    releaseKeys();
    if (needsFocus) canvas.removeAttribute('tabindex');
    unsubscribe();
    clearHover();
    releasePointer();
    helper.cancelGesture('unmount');
    restoreTool();
    helper.modifiers.reset();
    canvas.style.touchAction = touchAction;
    overlay?.dispose();
  });
  return {
    destroy,
    refresh() {
      if (!ready) return;
      updateView();
      helper.clock.flush();
      refreshHover();
    },
  };
}
