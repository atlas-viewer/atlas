import { expect, test, vi } from 'vitest';
import { createPolygonEditor, type InputShape } from '../../polygon-editor';
import { AtlasContainer } from '../../scene';

function setup(
  target?: AtlasContainer,
  shape: InputShape = {
    id: 'page',
    open: false,
    points: [
      [20, 20],
      [180, 20],
      [130, 130],
    ],
  }
) {
  const canvas = document.createElement('canvas');
  const host = document.createElement('div');
  canvas.style.cursor = 'grab';
  host.append(canvas);
  document.body.append(host);
  canvas.getBoundingClientRect = () => ({ left: 10, top: 15, width: 500, height: 400 } as DOMRect);
  let scale = 1;
  let update = () => {};
  const unsubscribe = vi.fn();
  const onChange = vi.fn();
  const stopTransition = vi.fn();
  const viewer = {
    canvas,
    camera: {
      toScreen: ({ x, y }: { x: number; y: number }) => ({ x: x * scale, y: y * scale }),
      toWorld: ({ x, y }: { x: number; y: number }) => ({ x: x / scale, y: y / scale }),
      subscribe(fn: () => void) {
        update = fn;
        return unsubscribe;
      },
    },
    runtime: { transitionManager: { stopTransition } },
    onDestroy: (fn: () => void) => fn,
  };
  const editor = createPolygonEditor(viewer as unknown as Parameters<typeof createPolygonEditor>[0], {
    target,
    shape,
    onChange,
  });
  function send(type: string, x: number, y: number, pointerId = 1, init: PointerEventInit = {}) {
    return canvas.dispatchEvent(
      new PointerEvent('pointer' + type, {
        pointerId,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: x + 10,
        clientY: y + 15,
        bubbles: true,
        cancelable: true,
        ...init,
      })
    );
  }
  return {
    host,
    canvas,
    send,
    editor,
    onChange,
    stopTransition,
    unsubscribe,
    zoom() {
      scale = 2;
      update();
    },
    cleanup() {
      editor.destroy();
      host.remove();
    },
  };
}

test('commits only the final point, forwards history and releases listeners', () => {
  const h = setup();
  expect(h.onChange).not.toHaveBeenCalled();
  expect(h.send('down', 275, 230)).toBe(true);
  h.send('up', 275, 230);
  expect(h.stopTransition).not.toHaveBeenCalled();
  expect(h.send('down', 20, 20)).toBe(false);
  h.send('move', 45, 45);
  expect(h.onChange).not.toHaveBeenCalled();
  h.send('up', 52, 47);
  expect(h.onChange).toHaveBeenCalledTimes(1);
  expect(h.onChange.mock.calls[0][0].points[0]).toEqual([52, 47]);
  h.editor.helper.history.undo();
  h.editor.refresh();
  expect(h.onChange.mock.calls.at(-1)?.[0].points[0]).toEqual([20, 20]);
  h.cleanup();
  expect(h.unsubscribe).toHaveBeenCalledOnce();
  expect(h.host.querySelector('svg')).toBeNull();
  expect(h.send('down', 20, 20)).toBe(true);
});

test.each([2, 4])('only primary-held movement edits a vertex during a mouse chord (%i)', (buttons) => {
  const h = setup();
  const button = buttons === 2 ? 2 : 1;
  h.send('down', 20, 20, 1, { buttons: 1 });
  h.send('move', 350, 320, 1, { button: -1, buttons });
  expect(h.editor.helper.state.pointer).toEqual([20, 20]);
  h.send('move', 45, 45, 1, { button: -1, buttons: buttons | 1 });
  expect(h.editor.helper.state.pointer).toEqual([45, 45]);
  h.send('up', 350, 320, 1, { button, buttons: 1 });
  expect(h.onChange).not.toHaveBeenCalled();
  h.send('up', 52, 47, 1, { button: 0 });
  expect(h.onChange).toHaveBeenCalledOnce();
  expect(h.onChange.mock.calls[0][0].points[0]).toEqual([52, 47]);
  h.cleanup();
});

test('a pen barrel press does not cancel a primary drag on a different pointer', () => {
  const h = setup();
  h.send('down', 20, 20, 1, { buttons: 1 });
  h.send('move', 45, 45, 1, { button: -1, buttons: 1 });
  h.send('down', 300, 300, 2, { pointerType: 'pen', button: 2, buttons: 2 });
  h.send('up', 300, 300, 2, { pointerType: 'pen', button: 2 });
  h.send('up', 52, 47);
  expect(h.onChange).toHaveBeenCalledOnce();
  expect(h.onChange.mock.calls[0][0].points[0]).toEqual([52, 47]);
  h.cleanup();
});

test('a secondary final release discards a chorded drag even without pointer capture', () => {
  const h = setup();
  h.send('down', 20, 20, 1, { buttons: 1 });
  h.send('move', 45, 45, 1, { button: 2, buttons: 3 });
  h.send('move', 350, 320, 1, { button: 0, buttons: 2 });
  h.send('up', 350, 320, 1, { button: 2, buttons: 0 });
  expect(h.onChange).not.toHaveBeenCalled();
  expect(h.editor.getSnapshot().canUndo).toBe(false);
  h.send('down', 20, 20);
  h.send('move', 45, 45);
  h.send('up', 52, 47);
  expect(h.onChange.mock.calls[0][0].points[0]).toEqual([52, 47]);
  h.cleanup();
});

test.each(['pen', 'touch'])('%s cancellation ignores the button field and restores a split edge', (pointerType) => {
  const h = setup();
  h.send('down', 100, 20, 1, { pointerType, buttons: 1 });
  h.send('move', 110, 60, 1, { pointerType, button: -1, buttons: 1 });
  expect(h.host.querySelectorAll('circle')).toHaveLength(4);
  h.send('cancel', 110, 60, 1, { pointerType, button: -1 });
  expect(h.editor.getSnapshot()).toMatchObject({ count: 3, tool: 'pointer', canUndo: false });
  expect(h.onChange).not.toHaveBeenCalled();
  h.cleanup();
});

test('keeps handles screen sized and edits in clipped frame coordinates', () => {
  const frame = new AtlasContainer({ x: 30, y: 20, width: 100, height: 100, clip: true });
  const h = setup(frame);
  h.zoom();
  expect(h.host.querySelector('circle')?.getAttribute('r')).toBe('2.5');
  expect(h.send('down', 420, 80)).toBe(true);
  h.send('up', 420, 80);
  h.send('down', 100, 80);
  h.send('move', 140, 120);
  h.send('up', 140, 120);
  expect(h.onChange.mock.calls[0][0].points[0]).toEqual([40, 40]);
  h.cleanup();
});

test('focus leaving a text field does not cancel a new drag in a different pane', () => {
  const h = setup();
  const input = document.createElement('input');
  document.body.append(input);
  try {
    input.focus();
    h.send('down', 20, 20);
    input.blur();
    h.send('move', 44, 46);
    h.send('up', 44, 46);
    expect(h.onChange.mock.calls.at(-1)?.[0].points[0]).toEqual([44, 46]);
  } finally {
    input.remove();
    h.cleanup();
  }
});

test.each(['cancel', 'escape', 'blur', 'multitouch'])('discards previews on %s', (reason) => {
  const h = setup();
  h.send('down', 20, 20);
  h.send('move', 44, 46);
  if (reason === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  if (reason === 'blur') window.dispatchEvent(new Event('blur'));
  if (reason === 'cancel') h.send('cancel', 44, 46);
  if (reason === 'multitouch') {
    h.send('down', 60, 60, 2);
    h.send('up', 60, 60, 2);
  }
  h.send('up', 44, 46);
  expect(h.canvas.style.cursor).toBe('grab');
  expect(h.onChange).not.toHaveBeenCalled();
  expect(h.host.querySelector('circle')?.getAttribute('cx')).toBe('20');
  h.cleanup();
});

test('a new shape accepts pen taps and closes without an idle clock', () => {
  const h = setup(undefined, { id: 'new', open: true, points: [] });
  for (const [x, y] of [
    [20, 20],
    [180, 20],
    [130, 130],
  ]) {
    h.send('down', x, y);
    h.send('up', x, y);
  }
  expect(h.editor.helper.finishShape()).toBe(true);
  h.editor.refresh();
  expect(h.onChange.mock.calls.at(-1)?.[0]).toEqual({
    id: 'new',
    open: false,
    points: [
      [130, 130],
      [180, 20],
      [20, 20],
    ],
  });
  h.cleanup();
});

test('hover follows the editing intent, leaving backdrop pan and host cursors intact', () => {
  const h = setup();
  const cursor = () => h.canvas.style.cursor;
  const vertex = h.host.querySelector('circle')!;
  h.send('move', 20, 20);
  expect(cursor()).toBe('move');
  expect(vertex.getAttribute('stroke-width')).toBe('3');
  h.send('move', 125, 60);
  expect(cursor()).toBe('move');
  expect(vertex.getAttribute('stroke-width')).toBe('1.5');
  h.send('move', 100, 20);
  expect(cursor()).toBe('copy');
  h.send('move', 100, 5);
  expect(cursor()).toBe('grab');
  expect(h.send('down', 100, 5)).toBe(true);
  h.send('move', 20, 20);
  expect(cursor()).toBe('grab');
  h.send('up', 260, 240);
  h.send('move', 20, 20);
  h.send('leave', -10, 0);
  expect(cursor()).toBe('grab');
  h.send('move', 20, 20);
  h.zoom();
  expect(cursor()).toBe('grab');
  h.send('move', 40, 40);
  expect(cursor()).toBe('move');
  expect(h.onChange).not.toHaveBeenCalled();
  h.cleanup();
  expect(cursor()).toBe('grab');
});

test('updates the cursor during a drag and after release', () => {
  const h = setup();
  h.send('down', 20, 20);
  h.send('move', 48, 52);
  expect(h.canvas.style.cursor).toBe('grabbing');
  h.send('up', 48, 52);
  expect(h.canvas.style.cursor).toBe('move');
  h.cleanup();
});

test('pen and hand tool changes re-evaluate a stationary pointer', () => {
  const h = setup(undefined, { open: true, points: [] });
  h.send('move', 50, 50);
  expect(h.canvas.style.cursor).toBe('crosshair');
  h.editor.helper.tools.setTool('hand');
  h.editor.refresh();
  expect(h.canvas.style.cursor).toBe('grab');
  h.cleanup();
});

test('pen distinguishes inserting an edge point from moving an existing vertex', () => {
  const h = setup();
  h.editor.helper.tools.setTool('pen');
  h.editor.refresh();
  h.send('move', 125, 60);
  expect(h.canvas.style.cursor).toBe('crosshair');
  h.send('move', 100, 20);
  expect(h.canvas.style.cursor).toBe('copy');
  h.send('move', 20, 20);
  expect(h.canvas.style.cursor).toBe('move');
  h.cleanup();
  expect(h.canvas.style.cursor).toBe('grab');
});

test('clicking an edge inserts a vertex with one history step, including on the closing edge', () => {
  const h = setup();
  h.send('down', 100, 23);
  h.send('up', 100, 23);
  expect(h.onChange).toHaveBeenCalledOnce();
  expect(h.editor.helper.state.polygon.points).toEqual([
    [20, 20],
    [100, 20],
    [180, 20],
    [130, 130],
  ]);
  expect(h.editor.getSnapshot()).toMatchObject({ count: 4, tool: 'pointer', canUndo: true });
  h.editor.helper.history.undo();
  h.editor.refresh();
  expect(h.editor.getSnapshot()).toMatchObject({ count: 3, canUndo: false, canRedo: true });
  h.send('down', 75, 75);
  h.send('up', 75, 75);
  expect(h.editor.helper.state.polygon.points.at(-1)).toEqual([75, 75]);
  h.cleanup();
});

test('edge drags preview before committing; cancelled splits leave the pointer tool and geometry intact', () => {
  const h = setup();
  h.send('down', 100, 20);
  h.send('move', 110, 60);
  expect(h.host.querySelectorAll('circle')).toHaveLength(4);
  expect(h.onChange).not.toHaveBeenCalled();
  h.send('cancel', 110, 60);
  expect(h.editor.getSnapshot()).toMatchObject({ count: 3, tool: 'pointer', canUndo: false });
  h.send('down', 100, 20);
  h.send('move', 110, 60);
  h.send('up', 115, 65);
  expect(h.editor.helper.state.polygon.points[1]).toEqual([115, 65]);
  expect(h.onChange).toHaveBeenCalledOnce();
  h.cleanup();
});

test('the empty notch of a concave outline stays available to pan even when all points are selected', () => {
  const h = setup(undefined, {
    open: false,
    points: [
      [10, 10],
      [210, 10],
      [210, 70],
      [70, 70],
      [70, 210],
      [10, 210],
    ],
  });
  const click = (x: number, y: number) => {
    h.send('down', x, y);
    h.send('up', x, y);
  };
  click(150, 150);
  expect(h.editor.getSnapshot().selected).toBe(0);
  click(40, 100);
  expect(h.editor.getSnapshot().selected).toBe(6);
  h.send('move', 150, 150);
  expect(h.canvas.style.cursor).toBe('grab');
  expect(h.send('down', 150, 150)).toBe(true);
  h.send('move', 165, 165);
  h.send('up', 165, 165);
  expect(h.editor.getSnapshot().selected).toBe(6);
  click(150, 150);
  expect(h.editor.getSnapshot().selected).toBe(0);
  expect(h.onChange).not.toHaveBeenCalled();
  h.cleanup();
});

test('drawing from scratch closes the path and reset recovers the original trace', () => {
  const h = setup();
  h.editor.startShape('pen', 'new');
  expect(h.editor.getSnapshot()).toMatchObject({ tool: 'pen', count: 0, open: true });
  for (const [x, y] of [
    [10, 10],
    [200, 10],
    [200, 180],
    [10, 10],
  ]) {
    h.send('move', x, y);
    h.send('down', x, y);
    h.send('up', x, y);
  }
  expect(h.editor.getSnapshot()).toMatchObject({ tool: 'pointer', count: 3, open: false });
  h.editor.resetShape();
  expect(h.editor.helper.state.polygon.points[0]).toEqual([20, 20]);
  expect(h.editor.getSnapshot().canUndo).toBe(false);
  h.cleanup();
});

test('toolbar subscriptions follow history and drawing commands without updating on hover', () => {
  const h = setup();
  const notify = vi.fn();
  const off = h.editor.subscribe(notify);
  h.send('move', 100, 20);
  h.send('move', 105, 20);
  expect(notify).not.toHaveBeenCalled();
  h.editor.startShape('line');
  expect(h.editor.finishShape()).toBe(false);
  for (const x of [20, 180]) {
    h.send('down', x, 80);
    h.send('up', x, 80);
  }
  expect(h.editor.finishShape()).toBe(true);
  expect(h.editor.getSnapshot()).toMatchObject({ tool: 'pointer', open: true, count: 2, canUndo: true });
  expect(notify).toHaveBeenCalled();
  off();
  notify.mockClear();
  h.editor.resetShape();
  expect(notify).not.toHaveBeenCalled();
  h.cleanup();
});
