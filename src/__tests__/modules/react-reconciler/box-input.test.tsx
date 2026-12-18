import React from 'react';
import { createRoot } from 'react-dom/client';
import { test, expect, vi } from 'vitest';
import { act, setupActEnvironment } from '../../helpers/react-act';
import { AtlasContext } from '../../../modules/react-reconciler/components/AtlasContext';
import { ModeProvider } from '../../../modules/react-reconciler/hooks/use-mode';
import { DrawBox } from '../../../modules/react-reconciler/components/BoxDraw';
import { useResizeWorldItem } from '../../../modules/react-reconciler/hooks/use-resize-world-item';
import type { Preset } from '../../../modules/react-reconciler/presets/_types';

setupActEnvironment();

function mount(children: React.ReactNode) {
  const canvas = document.createElement('canvas');
  const container = document.createElement('div');
  document.body.append(canvas, container);
  const root = createRoot(container);
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 30 } as DOMRect);
  const capture = { setPointerCapture: vi.fn(), hasPointerCapture: () => true, releasePointerCapture: vi.fn() };
  Object.assign(canvas, capture);
  const runtime = {
    mode: 'sketch',
    invalidate: vi.fn(),
    updateNextFrame: vi.fn(),
    registerHook: vi.fn(() => vi.fn()),
    viewerToWorld: (x: number, y: number) => ({ x: 2 * x, y: 2 * y }),
    transitionManager: { stopTransition: vi.fn() },
  };
  const preset = { canvas, runtime } as unknown as Preset;
  act(() =>
    root.render(
      <AtlasContext.Provider value={preset}>
        <ModeProvider mode="sketch">{children}</ModeProvider>
      </AtlasContext.Provider>
    )
  );
  const target = container.querySelector('button') || canvas;
  Object.assign(target, capture);
  const send = (type: string, x: number, y: number, id = 1) =>
    act(() => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: id, button: 0 }));
    });
  return {
    send,
    cleanup: () => {
      act(() => root.unmount());
      canvas.remove();
      container.remove();
    },
  };
}

test('draws from the press without prior hover, normalizes reverse drags and ignores cancellation', () => {
  const save = vi.fn();
  const { send, cleanup } = mount(<DrawBox onCreate={save} />);
  try {
    send('pointerdown', 60, 90);
    send('pointerup', 25, 40, 2);
    send('pointerup', 30, 50);
    expect(save).toHaveBeenCalledWith({ x: 20, y: 40, width: 60, height: 80 });
    send('pointerdown', 70, 90);
    send('pointercancel', 50, 50);
    send('pointerup', 50, 50);
    expect(save).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();
  }
});

test('resize commits the last pointer position and cancels without saving', () => {
  const save = vi.fn();
  function Handle() {
    const { mouseEvent } = useResizeWorldItem({ x: 10, y: 20, width: 100, height: 80 }, save);
    return <button onPointerDown={mouseEvent('south-east')} />;
  }
  const { send, cleanup } = mount(<Handle />);
  try {
    send('pointerdown', 30, 40);
    send('pointermove', 42, 50);
    send('pointerup', 50, 60);
    expect(save).toHaveBeenCalledWith({ x: 10, y: 20, width: 140, height: 120 });
    send('pointerdown', 50, 60);
    send('pointercancel', 60, 80);
    expect(save).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();
  }
});
