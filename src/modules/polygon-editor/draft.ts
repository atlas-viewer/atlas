import type { Point, RenderState } from 'polygon-editor';

const ns = 'http://www.w3.org/2000/svg';

/** Transient guides in the same local coordinates as the editable path. */
export function createDraft(group: SVGGElement) {
  const guide = group.ownerDocument.createElementNS(ns, 'polyline');
  guide.setAttribute('vector-effect', 'non-scaling-stroke');
  guide.setAttribute('stroke', '#70dcff');
  guide.setAttribute('stroke-width', '2');
  guide.setAttribute('stroke-linejoin', 'round');
  guide.style.filter = 'drop-shadow(0 1px 1px #000a)';

  const tip = group.ownerDocument.createElementNS(ns, 'ellipse');
  tip.setAttribute('vector-effect', 'non-scaling-stroke');
  tip.setAttribute('stroke-width', '1.5');
  group.append(guide, tip);

  return (state: RenderState, scale: number) => {
    const { transitionDraw, selectionBox, line, lineBox, slowState } = state;
    const { actionIntentType, transitionIntentType } = slowState;
    const closing = actionIntentType === 'close-shape' || actionIntentType === 'close-shape-line';
    let points: Point[] = [];
    let endpoint: Point | null | undefined;

    if (selectionBox) {
      const { x, y, width, height } = selectionBox;
      points = [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
        [x, y],
      ];
    } else if (transitionDraw.length) {
      points = transitionDraw;
      endpoint = points[points.length - 1];
    } else if (!state.transitionPoints && !slowState.transitioning) {
      if (actionIntentType === 'close-line-box' && lineBox) {
        // The committed path already draws the first edge.
        points = [lineBox[1], lineBox[2], lineBox[3], lineBox[0]];
      } else if (closing && line) {
        const vertices = state.polygon.points;
        endpoint = vertices[state.selectedPoints[0] === 0 ? vertices.length - 1 : 0];
        points = [line[0], endpoint];
      } else if (actionIntentType === 'add-open-point') {
        points = line ?? [];
        endpoint = line?.[1] ?? state.previewPoint;
      } else if (transitionIntentType === 'draw-shape' || transitionIntentType === 'stamp-shape') {
        endpoint = state.previewPoint;
      }
    }

    guide.style.display = points.length ? '' : 'none';
    if (points.length) {
      guide.setAttribute('points', points.map(([x, y]) => x + ',' + y).join(' '));
      guide.setAttribute('stroke-dasharray', transitionDraw.length ? 'none' : '6 4');
      guide.setAttribute('fill', selectionBox || actionIntentType === 'close-line-box' ? '#3085d429' : 'none');
    }
    tip.style.display = endpoint ? '' : 'none';
    if (endpoint) {
      const radius = String((closing ? 8 : 4) / scale);
      tip.setAttribute('cx', String(endpoint[0]));
      tip.setAttribute('cy', String(endpoint[1]));
      tip.setAttribute('rx', radius);
      tip.setAttribute('ry', radius);
      tip.setAttribute('stroke', closing ? '#70dcff' : '#172a38');
      tip.setAttribute('fill', closing ? 'none' : '#70dcff');
    }
  };
}
