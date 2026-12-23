import { createHelper, type InputShape, type Point, type ValidTools } from 'polygon-editor';
import type { AtlasViewer } from './atlas';
import type { WorldObject } from './world-objects/world-object';
import { createDraft } from './modules/polygon-editor/draft';
import { bindPolygonInput } from './modules/polygon-editor/input';
import { positionHost } from './modules/shared/positioned-host';

export { attachPolygonInput, type PolygonInputOptions, type PolygonHelper } from './modules/polygon-editor/input';
export type { InputShape, Point } from 'polygon-editor';
export type PolygonDrawingTool = 'pen' | 'pencil' | 'box' | 'line' | 'lineBox' | 'triangle' | 'hexagon' | 'circle';

export type PolygonEditorOptions = {
  shape: InputShape;
  /** Omit for world coordinates. Otherwise points are local to this page or frame. */
  target?: WorldObject;
  /** Receives committed edits, including undo and redo. */
  onChange?: (shape: InputShape) => void;
};

type Host = Pick<AtlasViewer, 'canvas' | 'camera' | 'runtime' | 'onDestroy'>;
const ns = 'http://www.w3.org/2000/svg';

function pathData(points: Point[], open: boolean) {
  if (!points.length) return '';
  let d = 'M' + points[0][0] + ' ' + points[0][1];
  for (let i = 0; i < points.length - Number(open); i++) {
    const p = points[i],
      next = points[(i + 1) % points.length];
    d += p.length === 6 ? ` C${p[0] + p[2]} ${p[1] + p[3]} ${p[0] + p[4]} ${p[1] + p[5]}` : ' L';
    d += ` ${next[0]} ${next[1]}`;
  }
  return open ? d : d + ' Z';
}

/** One active polygon. Leave all other shapes in the scene as ordinary Geometry. */
export function createPolygonEditor(viewer: Host, { shape, target, onChange }: PolygonEditorOptions) {
  const { canvas } = viewer;
  const host = canvas.parentElement;
  if (!host) throw new Error('Mount the viewer before attaching a polygon editor');
  const doc = canvas.ownerDocument;

  const release = positionHost(host);

  const svg = doc.createElementNS(ns, 'svg');
  svg.classList.add('atlas-polygon-editor');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden';
  const group = doc.createElementNS(ns, 'g');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  path.setAttribute('stroke', 'white');
  path.setAttribute('stroke-width', '2');
  path.style.filter = 'drop-shadow(0 1px 1px #000a)';
  group.append(path);
  svg.append(group);
  host.append(svg);
  let ready = false;
  const helper = createHelper({ ...shape, tool: shape.open && !shape.points.length ? 'pen' : 'pointer' }, (next) => {
    if (ready) onChange?.(next);
  });
  const draft = createDraft(group);
  const insertion = doc.createElementNS(ns, 'path');
  insertion.setAttribute('d', 'M-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0 M-3 0h6 M0 -3v6');
  insertion.setAttribute('fill', '#fff');
  insertion.setAttribute('stroke', '#123d36');
  insertion.setAttribute('stroke-width', '1.5');
  insertion.style.display = 'none';
  group.append(insertion);
  const handles: SVGCircleElement[] = [];
  const listeners = new Set<() => void>();
  function snapshot() {
    const { currentTool, canUndo, canRedo } = helper.state.slowState;
    return {
      tool: currentTool as ValidTools,
      canUndo,
      canRedo,
      open: helper.state.isOpen,
      count: helper.state.polygon.points.length,
      selected: helper.state.selectedPoints.length,
    };
  }
  let current = snapshot();
  let scale = 1;
  helper.clock.set((state) => {
    const next = snapshot();
    if (
      current.tool !== next.tool ||
      current.canUndo !== next.canUndo ||
      current.canRedo !== next.canRedo ||
      current.open !== next.open ||
      current.selected !== next.selected ||
      current.count !== next.count
    ) {
      current = next;
      listeners.forEach((fn) => fn());
    }
    draft(state, scale);
    const points = state.transitionPoints ?? state.polygon.points;
    path.setAttribute('d', pathData(points, state.isOpen));
    path.setAttribute('fill', state.isOpen ? 'none' : 'rgba(48,133,212,.16)');
    while (handles.length > points.length) handles.pop()!.remove();
    const selected = new Set(state.selectedPoints);
    points.forEach(([x, y], i) => {
      let handle = handles[i];
      if (!handle) {
        handle = doc.createElementNS(ns, 'circle');
        handle.setAttribute('stroke', '#172a38');
        handle.setAttribute('stroke-width', '1.5');
        handle.setAttribute('vector-effect', 'non-scaling-stroke');
        handle.setAttribute('r', String(5 / scale));
        handles.push(handle);
        group.append(handle);
      }
      handle.setAttribute('cx', String(x));
      handle.setAttribute('cy', String(y));
      handle.setAttribute('fill', selected.has(i) ? '#70dcff' : 'white');
    });
  });
  let highlighted: SVGCircleElement | undefined;
  const binding = bindPolygonInput(
    viewer,
    { helper, target, pointerMode: 'shape' },
    {
      view(matrix, next, clip) {
        group.setAttribute('transform', 'matrix(' + matrix.join(' ') + ')');
        if (target) {
          svg.style.display = clip ? '' : 'none';
          svg.style.clipPath = clip ? 'polygon(' + clip.map((q) => q.x + 'px ' + q.y + 'px').join(',') + ')' : '';
        }
        if (next === scale) return;
        scale = next;
        for (const handle of handles) handle.setAttribute('r', String(5 / scale));
      },
      highlight(index) {
        const next = index == null ? undefined : handles[index];
        if (highlighted === next) return;
        highlighted?.setAttribute('stroke-width', '1.5');
        next?.setAttribute('stroke-width', '3');
        highlighted = next;
      },
      preview(edge) {
        draft(helper.state, scale);
        insertion.style.display = edge ? '' : 'none';
        if (edge) insertion.setAttribute('transform', `translate(${edge[0]} ${edge[1]}) scale(${1 / scale})`);
      },
      dispose() {
        listeners.clear();
        ready = false;
        helper.clock.stop();
        helper.clock.set(() => {});
        svg.remove();
        release();
      },
    }
  );
  helper.clock.flush();
  ready = true;
  return {
    // Keep the upstream helper type intact in bundled declarations.
    helper: helper as ReturnType<typeof createHelper>,
    ...binding,
    /** Replace the current draft and begin a new history. */
    startShape(tool: PolygonDrawingTool = 'pen', id?: string) {
      helper.setShape({ id, open: true, points: [] });
      if (tool === 'triangle' || tool === 'hexagon' || tool === 'circle') {
        helper.stamps[tool]();
        helper.tools.setTool('stamp', true);
      } else helper.tools.setTool(tool, true);
      binding.refresh();
    },
    finishShape() {
      const finished = helper.finishShape({ close: helper.state.slowState.currentTool !== 'line' });
      binding.refresh();
      return finished;
    },
    resetShape() {
      helper.setShape(shape);
      binding.refresh();
    },
    getSnapshot: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
