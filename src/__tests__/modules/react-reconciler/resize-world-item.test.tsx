import React from 'react';
import { createRoot } from 'react-dom/client';
import { act, setupActEnvironment } from '../../helpers/react-act';
import { afterEach, expect, test, vi } from 'vitest';
import { Box } from '../../../objects/box';
import { AtlasContext } from '../../../modules/react-reconciler/components/AtlasContext';
import { ModeProvider } from '../../../modules/react-reconciler/hooks/use-mode';
import {
  type ResizeConstraint,
  useResizeWorldItem,
} from '../../../modules/react-reconciler/hooks/use-resize-world-item';
import type { Preset } from '../../../modules/react-reconciler/presets/_types';

setupActEnvironment();
let cleanup: () => void;
afterEach(() => cleanup());

function mount(legacy = false, constrain?: ResizeConstraint, dom = false) {
  const surface = document.createElement(dom ? 'div' : 'canvas');
  const host = document.body.appendChild(document.createElement('div'));
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30 } as DOMRect);
  const runtime = {
    mode: 'sketch',
    updateNextFrame: vi.fn(),
    viewerToWorld: (x: number, y: number) => ({ x: 2 * x, y: 2 * y }),
  };
  const preset = { [dom ? 'container' : 'canvas']: surface, runtime } as unknown as Preset;
  const root = createRoot(host);
  const save = vi.fn();
  const portal = new Box();
  function Handle() {
    const { getHandleProps, mouseEvent, portalRef } = useResizeWorldItem(
      { x: 10, y: 20, width: 100, height: 80, constrain },
      save
    );
    portalRef.current = portal;
    const start = mouseEvent('south-east');
    return legacy ? <button onMouseDown={start} onTouchStart={start} /> : <button {...getHandleProps('south-east')} />;
  }
  const render = (mode: 'sketch' | 'explore' = 'sketch') =>
    act(() => {
      root.render(
        <AtlasContext.Provider value={preset}>
          <ModeProvider mode={mode}>
            <Handle />
          </ModeProvider>
        </AtlasContext.Provider>
      );
    });
  render();
  const button = host.querySelector('button')!;
  const send = (event: Event) =>
    act(() => {
      button.dispatchEvent(event);
    });
  const pointer = (type: string, pointerId = 7, x = 30) =>
    send(new PointerEvent(type, { bubbles: true, button: 0, pointerId, clientX: x, clientY: x + 10 }));
  const touch = (type: string, ...ids: number[]) => {
    const points = ids.map((identifier) => ({ identifier, clientX: identifier === 1 ? 35 : 70, clientY: 40 }));
    send(
      Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: points, changedTouches: points })
    );
  };
  cleanup = () => {
    act(() => root.unmount());
    host.remove();
  };
  return { button, pointer, touch, send, save, render, portal };
}
test('legacy mouse bindings use the final position and only commit once', () => {
  const { send, save } = mount(true);
  for (const [type, x] of [
    ['mousedown', 30],
    ['mousemove', 40],
    ['mouseup', 50],
    ['mouseup', 60],
  ] as const)
    send(new MouseEvent(type, { bubbles: true, clientX: x, clientY: x + 10 }));
  expect(save).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, width: 140, height: 120 });
});
test('legacy touch binding tracks its own touch and ignores other fingers', () => {
  const { touch, save } = mount(true);
  touch('touchstart', 1);
  touch('touchend', 2);
  expect(save).not.toHaveBeenCalled();
  touch('touchend', 2, 1);
  expect(save).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, width: 100, height: 80 });
  touch('touchstart', 1);
  touch('touchcancel', 1);
  touch('touchend', 1);
  expect(save).toHaveBeenCalledTimes(1);
});
test('fresh callbacks and unrelated lost capture leave the active pointer alone', () => {
  const { pointer, save, button, render } = mount();
  expect(button.style.touchAction).toBe('none');
  pointer('pointerdown');
  render();
  pointer('lostpointercapture', 8);
  pointer('pointerup', 7, 40);
  expect(save).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, width: 120, height: 100 });
});
test('constrains the live preview and commit in world coordinates and restores it on cancel', () => {
  const constrain: ResizeConstraint = (region, direction) => {
    expect(direction).toBe('south-east');
    return { ...region, width: Math.min(region.width, 120 - region.x) };
  };
  const { pointer, portal, save } = mount(false, constrain);
  pointer('pointerdown');
  pointer('pointermove', 7, 50);
  expect(Array.from(portal.points)).toEqual([1, 0, 0, 110, 120]);
  pointer('pointercancel');
  expect(Array.from(portal.points)).toEqual([1, 0, 0, 100, 80]);
  pointer('pointerup', 7, 50);
  expect(save).not.toHaveBeenCalled();
  pointer('pointerdown');
  pointer('pointerup', 7, 50);
  expect(save).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, width: 110, height: 120 });
});
test.each(['blur', 'escape', 'lostpointercapture', 'mode'])('cancels on %s and accepts a new gesture', (reason) => {
  const { pointer, save, render, send } = mount();
  pointer('pointerdown');
  if (reason === 'mode') {
    render('explore');
    render();
  } else if (reason === 'escape') send(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
  else if (reason === 'blur')
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
  else pointer(reason);
  pointer('pointerup');
  expect(save).not.toHaveBeenCalled();
  pointer('pointerdown');
  pointer('pointerup', 7, 40);
  expect(save).toHaveBeenCalledTimes(1);
});

test('independent viewers only finish the pointer that started on their handle', () => {
  const first = mount();
  const unmountFirst = cleanup;
  const second = mount();
  const unmountSecond = cleanup;
  cleanup = () => {
    unmountSecond();
    unmountFirst();
  };
  first.pointer('pointerdown', 3);
  second.pointer('pointerdown', 8);
  second.pointer('pointerup', 8, 45);
  expect(second.save).toHaveBeenCalledOnce();
  expect(first.save).not.toHaveBeenCalled();
  first.pointer('pointercancel', 3);
  first.pointer('pointerup', 3, 60);
  expect(first.save).not.toHaveBeenCalled();
});

test('container-only DOM presets resize with pointer handles and legacy bindings', () => {
  const pointerHandle = mount(false, undefined, true);
  pointerHandle.pointer('pointerdown');
  pointerHandle.pointer('pointerup', 7, 40);
  expect(pointerHandle.save).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, width: 120, height: 100 });
  cleanup();
  const { send, save } = mount(true, undefined, true);
  send(new MouseEvent('mousedown', { bubbles: true, clientX: 30, clientY: 40 }));
  send(new MouseEvent('mouseup', { bubbles: true, clientX: 40, clientY: 50 }));
  expect(save).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, width: 120, height: 100 });
});
