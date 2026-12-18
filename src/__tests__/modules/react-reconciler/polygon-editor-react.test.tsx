import React, { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { createHelper, type InputShape } from 'polygon-editor';
import { act, setupActEnvironment } from '../../helpers/react-act';
import { AtlasContext } from '../../../modules/react-reconciler/components/AtlasContext';
import type { Preset } from '../../../modules/react-reconciler/presets/_types';
import {
  PolygonEditor,
  type PolygonEditorHandle,
  usePolygonEditorInput,
  type PolygonEditorInputProps,
} from '../../../polygon-editor-react';

setupActEnvironment();
const shape = (): InputShape => ({
  id: 'current',
  open: false,
  points: [
    [20, 20],
    [180, 20],
    [130, 130],
  ],
});
function Input(props: PolygonEditorInputProps) {
  usePolygonEditorInput(props);
  return null;
}
let cleanup: () => void;
afterEach(() => cleanup());
function setup() {
  const host = document.body.appendChild(document.createElement('div'));
  const canvas = host.appendChild(document.createElement('canvas'));
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 500 } as DOMRect);
  const root = createRoot(host.appendChild(document.createElement('div')));
  const disposers = new Set<() => void>();
  const runtime = {
    worldToViewer: (x: number, y: number) => ({ x, y }),
    viewerToWorld: (x: number, y: number) => ({ x, y }),
    transitionManager: { stopTransition: vi.fn() },
    addViewportChangeListener: () => () => {},
    onDispose: (fn: () => void) => {
      const off = () => {
        if (disposers.delete(off)) fn();
      };
      disposers.add(off);
      return off;
    },
  };
  const atlas = { canvas, runtime } as unknown as Preset;
  const render = (children: React.ReactNode) =>
    act(() => {
      root.render(
        <React.StrictMode>
          <AtlasContext.Provider value={atlas}>{children}</AtlasContext.Provider>
        </React.StrictMode>
      );
    });
  const send = (type: string, x: number, y: number, extra: PointerEventInit = {}) =>
    canvas.dispatchEvent(
      new PointerEvent('pointer' + type, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        ...extra,
      })
    );
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
  };
  return { render, send, canvas, host, disposers };
}

test('a parent rerender keeps one helper and uses the latest save callback; a key changes sessions', () => {
  const { render, send, host, disposers } = setup();
  const first = vi.fn(),
    second = vi.fn();
  const ref = createRef<PolygonEditorHandle>();
  render(<PolygonEditor key="one" ref={ref} initialShape={shape()} onChange={first} />);
  const helper = ref.current!.helper;
  send('down', 20, 20);
  send('move', 38, 38);
  render(<PolygonEditor key="one" ref={ref} initialShape={shape()} onChange={second} />);
  expect(ref.current!.helper).toBe(helper);
  expect(host.querySelectorAll('svg')).toHaveLength(1);
  send('up', 40, 40);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledOnce();
  render(<PolygonEditor key="two" ref={ref} initialShape={shape()} onChange={second} />);
  expect(ref.current!.helper).not.toBe(helper);
  expect(disposers.size).toBe(1);
  disposers.forEach((off) => off());
  expect(host.querySelector('svg')).toBeNull();
  render(null);
  expect(ref.current).toBeNull();
});

test('a borrowed helper keeps the store renderer, tool, history and save callback across navigation', () => {
  const { render, send, host } = setup();
  const save = vi.fn(),
    paint = vi.fn();
  const helper = createHelper({ ...shape(), tool: 'pointer' }, save);
  helper.clock.set(paint);
  helper.clock.flush();
  save.mockClear();
  const stop = vi.spyOn(helper.clock, 'stop');
  const set = vi.spyOn(helper.clock, 'set');
  const scene = (enabled: boolean) => <Input helper={helper} enabled={enabled} background="select" />;
  render(scene(true));
  expect(host.querySelector('svg')).toBeNull();
  send('down', 20, 20);
  send('move', 44, 44);
  render(scene(true));
  send('up', 45, 45);
  expect(save).toHaveBeenCalledOnce();
  expect(helper.history.canUndo).toBe(true);
  send('down', 45, 45);
  send('move', 60, 60);
  render(scene(false));
  expect(send('up', 60, 60)).toBe(true);
  expect(send('down', 45, 45)).toBe(true);
  send('up', 45, 45);
  expect(save).toHaveBeenCalledOnce();
  expect(helper.state.polygon.points[0]).toEqual([45, 45]);
  render(scene(true));
  expect(helper.state.slowState.currentTool).toBe('pointer');
  helper.history.undo();
  helper.clock.flush();
  expect(helper.state.polygon.points[0]).toEqual([20, 20]);
  expect(send('down', 290, 290)).toBe(false);
  send('cancel', 290, 290);
  render(null);
  paint.mockClear();
  helper.clock.flush();
  expect(paint).toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
});

test('uses a live portal matrix for rotated pen input and safely cancels when the portal disappears', () => {
  const { render, send, host } = setup();
  const svg = host.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  const element: { current: SVGSVGElement | null } = { current: svg };
  // Screen = (200 - 2y, 30 + 2x)
  svg.getScreenCTM = () =>
    ({ a: 0, b: 2, c: -2, d: 0, inverse: () => ({ a: 0, b: -0.5, c: 0.5, d: 0, e: -15, f: 100 }) } as DOMMatrix);
  const save = vi.fn();
  const helper = createHelper({ ...shape(), tool: 'pointer' }, save);
  helper.clock.flush();
  save.mockClear();
  render(<Input helper={helper} element={element} cursor={false} />);
  send('down', 160, 70, { pointerType: 'pen' });
  send('move', 120, 120, { pointerType: 'pen' });
  send('up', 120, 120, { pointerType: 'pen' });
  expect(helper.state.scale).toBe(0.5);
  expect(helper.state.polygon.points[0]).toEqual([45, 40]);
  send('down', 120, 120);
  element.current = null;
  send('up', 100, 100);
  expect(save).toHaveBeenCalledOnce();
  expect(send('down', 100, 100)).toBe(true);
});

test('shortcuts require focus and do not take over text fields', () => {
  const { host, render, canvas, send } = setup();
  const helper = createHelper({ ...shape(), tool: 'pointer' }, () => {});
  const down = vi.spyOn(helper.key, 'down');
  const key = () => new KeyboardEvent('keydown', { key: 'v', bubbles: true });
  render(<Input helper={helper} keyboard />);
  send('down', 20, 20);
  send('up', 20, 20);
  canvas.dispatchEvent(key());
  expect(down).toHaveBeenCalledOnce();
  const input = host.appendChild(document.createElement('input'));
  input.focus();
  input.dispatchEvent(key());
  expect(down).toHaveBeenCalledOnce();
  render(null);
  expect(canvas.hasAttribute('tabindex')).toBe(false);
});

test('a borrowed helper can opt into shape hits without a built-in overlay', () => {
  const { render, send } = setup();
  const helper = createHelper({ ...shape(), tool: 'pointer' }, () => {});
  helper.clock.flush();
  render(<Input helper={helper} pointerMode="shape" />);
  expect(send('down', 30, 115)).toBe(true);
  send('up', 30, 115);
  send('move', 100, 20);
  send('down', 100, 20);
  send('up', 100, 20);
  expect(helper.state.polygon.points).toHaveLength(4);
  expect(helper.state.slowState.currentTool).toBe('pointer');
});
