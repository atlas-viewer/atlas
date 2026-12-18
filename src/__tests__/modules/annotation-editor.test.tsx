/** @vitest-environment happy-dom */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { atlas, World } from '../../standalone';
import { createAnnotationEditor, createAnnotationController } from '../../annotations';
import '../../modules/react-reconciler/presets';
import { Atlas } from '../../modules/react-reconciler/Atlas';
import { AnnotationEditor, useAnnotationEditor } from '../../modules/react-reconciler/components/AnnotationEditor';
import { act, setupActEnvironment } from '../helpers/react-act';

setupActEnvironment();
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
const item = { id: 'cup', x: 100, y: 100, width: 60, height: 40 };
function scene() {
  const host = document.body.appendChild(document.createElement('div'));
  const canvas = host.appendChild(document.createElement('canvas'));
  const captures = new Set<number>();
  Object.assign(canvas, {
    getContext: () => new Proxy({}, { get: () => vi.fn() }),
    setPointerCapture: (id: number) => captures.add(id),
    hasPointerCapture: (id: number) => captures.has(id),
    releasePointerCapture: (id: number) => captures.delete(id),
  });
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 300, left: 20, top: 10 } as DOMRect);
  const viewer = atlas(canvas, { world: new World(400, 300), maxOverZoom: 5 });
  const onChange = vi.fn();
  const editor = createAnnotationEditor(viewer, { items: [item], onChange });
  const point = (type: string, x: number, y: number) => {
    const p = viewer.camera.toScreen({ x, y });
    canvas.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, clientX: p.x + 20, clientY: p.y + 10 })
    );
  };
  return { host, canvas, viewer, onChange, editor, point, captures };
}

test('selects, moves, resizes and removes regions in world coordinates under rotation', () => {
  const { canvas, viewer, onChange, editor, point } = scene();
  viewer.camera.zoomBy(2);
  viewer.camera.rotateBy(90);
  point('pointerdown', 130, 120);
  point('pointerup', 140, 130);
  expect(editor.getState()).toMatchObject({ mode: 'editing', selected: 'cup', items: [{ ...item, x: 110, y: 110 }] });
  point('pointerdown', 170, 150);
  point('pointerup', 190, 170);
  expect(editor.getState().items[0]).toMatchObject({ width: 80, height: 60 });
  canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
  expect(editor.getState()).toEqual({ mode: 'idle', selected: null, items: [] });
  expect(onChange).toHaveBeenCalledTimes(3);
  viewer.destroy();
});

test('cancels interrupted previews, commits a reverse drag once, and releases capture during teardown', () => {
  const { host, viewer, onChange, editor, point, captures } = scene();
  editor.draw();
  point('pointerdown', 270, 130);
  point('pointermove', 220, 90);
  point('pointercancel', 220, 90);
  expect(captures.size).toBe(0);
  expect(onChange).not.toHaveBeenCalled();
  point('pointerdown', 270, 130);
  point('pointerup', 220, 90);
  expect(editor.getState().items[1]).toMatchObject({ x: 220, y: 90, width: 50, height: 40 });
  point('pointerdown', 240, 110);
  point('pointermove', 260, 110);
  window.dispatchEvent(new Event('blur'));
  point('pointerup', 260, 110);
  expect(onChange).toHaveBeenCalledTimes(1);
  point('pointerdown', 240, 110);
  viewer.destroy();
  editor.destroy();
  expect(captures.size).toBe(0);
  expect(host.querySelector('.atlas-annotation-editor')).toBeNull();
});

test('controlled editing requests changes without mutating inputs', () => {
  const onSelect = vi.fn();
  const onChange = vi.fn();
  const options = { regions: [item], selected: null, onSelect, onChange };
  const editor = createAnnotationController(options);
  editor.select('cup');
  expect(onSelect).toHaveBeenCalledWith('cup');
  expect(editor.getState().selected).toBeNull();
  editor.update({ ...options, selected: 'cup' });
  editor.save({ ...item, width: 180 });
  expect(onChange).toHaveBeenCalledWith([{ ...item, width: 180 }]);
  expect(editor.getState().items).toEqual([item]);
});

test('React controls outside Atlas drive the mounted overlay and respect outside click preferences', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  function Scene({ deselect }: { deselect: boolean }) {
    const editor = useAnnotationEditor({
      items: [item],
      deselectOnOutsideClick: deselect,
      selectedStyle: { border: '3px solid red' },
    });
    return (
      <>
        <button onClick={() => editor.select('cup')}>{editor.mode}</button>
        <Atlas width={400} height={300} renderPreset="static-preset">
          <AnnotationEditor editor={editor} />
        </Atlas>
      </>
    );
  }
  try {
    await act(async () => root.render(<Scene deselect={false} />));
    const button = host.querySelector('button')!;
    await act(async () => button.click());
    expect(button.textContent).toBe('editing');
    expect(host.querySelector<HTMLElement>('[data-annotation-id]')!.style.border).toContain('red');
    const surface = host.querySelector<HTMLElement>('.atlas-static-container')!;
    await act(async () => surface.click());
    expect(button.textContent).toBe('editing');
    await act(async () => root.render(<Scene deselect />));
    await act(async () => surface.click());
    expect(button.textContent).toBe('idle');
  } finally {
    await act(async () => root.unmount());
  }
});

test('annotation overlays follow a flip without a simultaneous pan or zoom', () => {
  const { viewer, host } = scene();
  viewer.runtime.render(performance.now() + 16);
  viewer.runtime.viewFlip = true;
  viewer.runtime.render(performance.now() + 32);
  expect(host.querySelector<HTMLElement>('[data-annotation-id]')!.style.left).toBe('300px');
  viewer.destroy();
});
