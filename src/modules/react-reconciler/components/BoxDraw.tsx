import React, { type ReactNode, useEffect, useRef } from 'react';
import type { Runtime } from '../../../renderer/runtime';
import type { Projection } from '../../../types';
import { useCanvas } from '../hooks/use-canvas';
import { useRuntime } from '../hooks/use-runtime';
import { useMode } from '../hooks/use-mode';

type DrawBoxProps = { children?: ReactNode; onCreate: (bounds: Projection) => void };

export const DrawBox: React.FC<DrawBoxProps> = ({ onCreate }) => {
  const canvas = useCanvas();
  const runtime = useRuntime();
  const mode = useMode();
  const save = useRef(onCreate);
  useEffect(() => {
    save.current = onCreate;
  }, [onCreate]);
  useEffect(() => {
    if (!canvas || !runtime || mode !== 'sketch') return;
    return bindBoxDrawing(canvas, runtime, (bounds) => save.current(bounds));
  }, [canvas, runtime, mode]);
  return null;
};

function bindBoxDrawing(canvas: HTMLCanvasElement, runtime: Runtime, onCreate: DrawBoxProps['onCreate']) {
  type Point = { x: number; y: number };
  let drag: { id: number; start: Point; end: Point } | undefined;
  function point(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const { x, y } = runtime.viewerToWorld(e.clientX - rect.left, e.clientY - rect.top);
    return { x: Math.round(x), y: Math.round(y) };
  }
  function start(e: PointerEvent) {
    if (drag || e.button !== 0 || runtime.sketchPanOverride) return;
    const first = point(e);
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, start: first, end: first };
    runtime.transitionManager.stopTransition({ preserveResume: false });
    runtime.panMomentumActive = false;
  }
  function move(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    drag.end = point(e);
    runtime.invalidate();
  }
  function cancel(e?: PointerEvent) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const { id } = drag;
    drag = undefined;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    runtime.invalidate();
  }
  function finish(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return;
    const a = drag.start,
      b = point(e);
    cancel();
    if (a.x === b.x || a.y === b.y) return;
    onCreate({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape') cancel();
  }
  const remove = runtime.registerHook('useAfterFrame', () => {
    if (!drag) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { start: a, end: b } = drag;
    ctx.save();
    ctx.beginPath();
    for (const [x, y] of [
      [a.x, a.y],
      [b.x, a.y],
      [b.x, b.y],
      [a.x, b.y],
    ]) {
      const p = runtime.worldToViewer(x, y, 0, 0);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#173e35';
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.restore();
  });
  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', cancel);
  canvas.addEventListener('lostpointercapture', cancel);
  window.addEventListener('keydown', escape);
  return () => {
    cancel();
    remove();
    canvas.removeEventListener('pointerdown', start);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', finish);
    canvas.removeEventListener('pointercancel', cancel);
    canvas.removeEventListener('lostpointercapture', cancel);
    window.removeEventListener('keydown', escape);
  };
}
