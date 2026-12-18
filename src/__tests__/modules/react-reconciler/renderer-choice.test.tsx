/** @vitest-environment happy-dom */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { act, setupActEnvironment } from '../../helpers/react-act';
import '../../../modules/react-reconciler/presets';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { getDiagnostics, observeRenderer, type RendererChoice } from '../../../diagnostics';
import type { Runtime } from '../../../renderer/runtime';
import type { Preset } from '../../../modules/react-reconciler/presets/_types';

setupActEnvironment();

test('renderer changes preserve the camera and report startup fallback', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const ctx = {
    setTransform: vi.fn(),
    scale: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
  };
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const node = create(tag);
    if (tag === 'canvas') Object.assign(node, { getContext: (type: string) => (type === '2d' ? ctx : null) });
    return node;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: 400,
    height: 300,
    bottom: 300,
    right: 400,
  } as DOMRect);
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const status = vi.fn();
  let runtime!: Runtime;
  const created = ({ runtime: rt }: Preset) => {
    runtime = rt;
  };
  const render = (renderer: RendererChoice) =>
    act(async () => {
      root.render(
        <Atlas width={400} height={300} renderer={renderer} onRendererChange={status} onCreated={created}>
          <world-object width={1600} height={1200} />
        </Atlas>
      );
    });
  try {
    await render('canvas');
    expect(status).toHaveBeenLastCalledWith({
      requested: 'canvas',
      primary: 'canvas',
      fallback: false,
      compositionFallback: false,
    });
    runtime.render(performance.now());
    const viewport = { x: 420, y: 230, width: 600, height: 450 };
    runtime.setViewport(viewport);
    runtime.viewRotation = 35;
    runtime.viewFlip = true;
    await render('dom');
    expect(status).toHaveBeenLastCalledWith({
      requested: 'dom',
      primary: 'dom',
      fallback: false,
      compositionFallback: false,
    });
    runtime.render(performance.now());
    expect(runtime.getViewport()).toMatchObject(viewport);
    expect(runtime.viewRotation).toBe(35);
    expect(runtime.viewFlip).toBe(true);
    await render('auto');
    expect(status).toHaveBeenLastCalledWith({
      requested: 'auto',
      primary: 'canvas',
      fallback: true,
      compositionFallback: false,
    });
    runtime.render(performance.now());
    expect(runtime.getViewport()).toMatchObject(viewport);
    expect(getDiagnostics(runtime)).toMatchObject({ primary: 'canvas', idle: false, requests: 0, queued: 0, tiles: 0 });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});

test('temporary composition changes are observed without duplicate frame events', () => {
  let update!: () => void;
  const detach = vi.fn();
  const renderer = { renderers: [{ gl: {} }, {}], usingCompositionFallback: false };
  const runtime = {
    renderer,
    registerHook: (_name: string, fn: () => void) => {
      update = fn;
      return detach;
    },
  } as unknown as Runtime;
  const status = vi.fn();
  const release = observeRenderer(runtime, 'webgl', status);
  update();
  renderer.usingCompositionFallback = true;
  update();
  update();
  renderer.usingCompositionFallback = false;
  update();
  expect(status.mock.calls.map(([s]) => [s.primary, s.fallback, s.compositionFallback])).toEqual([
    ['webgl', false, false],
    ['webgl', false, true],
    ['webgl', false, false],
  ]);
  release();
  expect(detach).toHaveBeenCalledOnce();
});
