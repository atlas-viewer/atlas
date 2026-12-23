/** @vitest-environment happy-dom */

import { describe, expect, test, vi } from 'vitest';
import type { Renderer } from '../../renderer/renderer';
import { Runtime } from '../../renderer/runtime';
import { DnaFactory } from '../../utility/precise-dna';
import { observeInset } from '../../home-inset';
import { World } from '../../world';

function createRuntime() {
  // The DOM measurement can still describe the old canvas during a resize.
  const renderer = {
    beforeFrame() {},
    paint() {},
    afterFrame() {},
    getScale: (width: number, height: number) => Math.min(546 / width, 711 / height),
    prepareLayer() {},
    finishLayer() {},
    afterPaintLayer() {},
    pendingUpdate: () => false,
    getPointsAt: () => [],
    getViewportBounds: () => null,
    isReady: () => true,
    resize() {},
    reset() {},
    getRendererScreenPosition: () => ({ x: 0, y: 0, top: 0, left: 0, width: 546, height: 711 }),
  } satisfies Renderer;
  const runtime = new Runtime(renderer, new World(3037, 4000), { x: 0, y: 0, width: 546, height: 711, scale: 1 });
  runtime.stop();
  return runtime;
}

describe('Runtime resizing', () => {
  test('uses asymmetric home padding as pan room beneath HTML overlays', () => {
    const runtime = createRuntime();
    runtime.setHomePaddingPx({ left: 100, right: 20, top: 30, bottom: 40 });

    expect(runtime.constrainBounds(DnaFactory.singleBox(546, 711, -100, -30))[0]).toBe(false);
    expect(runtime.constrainBounds(DnaFactory.singleBox(546, 711, 2511, 3329))[0]).toBe(false);

    const [, beforeStart] = runtime.constrainBounds(DnaFactory.singleBox(546, 711, -101, -31));
    expect(beforeStart[1]).toBe(-100);
    expect(beforeStart[2]).toBe(-30);
    const [, afterEnd] = runtime.constrainBounds(DnaFactory.singleBox(546, 711, 2512, 3330));
    expect(afterEnd[1]).toBe(2511);
    expect(afterEnd[2]).toBe(3329);
  });

  test.each([0, 5, { left: 20, right: 40, top: 10, bottom: 30 }])(
    'preserves the focal point without accumulating home padding %j',
    (padding) => {
      for (const rotation of [0, 37, 90]) {
        const runtime = createRuntime();
        runtime.setHomePaddingPx(padding);
        runtime.viewRotation = rotation;
        runtime.goHome();
        const before = { ...runtime.getViewport() };

        for (let i = 0; i < 10; i++) {
          runtime.resize(546, 355, 711, 711);
          expect(runtime.width / runtime.height).toBeCloseTo(355 / 711, 3);
          runtime.resize(355, 546, 711, 711);
        }

        const after = runtime.getViewport();
        for (const key of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(after[key] - before[key])).toBeLessThanOrEqual(2);
        }
      }
    }
  );

  test('preserves a zoomed and panned view across width and height changes', () => {
    const runtime = createRuntime();
    runtime.setHomePaddingPx(5);
    runtime.setViewport({ x: 800, y: 900, width: 546, height: 711 });
    const update = vi.spyOn(runtime, 'updateControllerPosition');
    runtime.resize(546, 900, 711, 400);
    expect(runtime.width / runtime.height).toBeCloseTo(900 / 400, 2);
    expect(Math.abs(runtime.x + runtime.width / 2 - 1073)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(runtime.y + runtime.height / 2 - 1255.5)).toBeLessThanOrEqual(0.5);
    runtime.resize(900, 546, 400, 711);
    expect(runtime.width).toBe(546);
    expect(runtime.height).toBe(711);
    expect(Math.abs(runtime.x - 800)).toBeLessThanOrEqual(1);
    expect(Math.abs(runtime.y - 900)).toBeLessThanOrEqual(1);
    expect(update).toHaveBeenCalledTimes(2);
  });
});

test('measured insets follow base padding and refit only while home', () => {
  const runtime = createRuntime();
  const element = document.createElement('div');
  const resize: Array<() => void> = [];
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect = disconnect;
      observe() {}
      constructor(measure: () => void) {
        resize.push(measure);
      }
    }
  );
  let height = 35;
  element.getBoundingClientRect = () => ({ width: 80, height } as DOMRect);
  try {
    runtime.setHomePaddingPx(10);
    runtime.goHome();
    const bottom = observeInset(runtime, element, { side: 'bottom', gap: 5 });
    const left = observeInset(runtime, element, { side: 'left' });
    const smaller = observeInset(runtime, element, { side: 'bottom' });
    expect(runtime.getHomePaddingPx()).toEqual({ top: 10, left: 90, right: 10, bottom: 50 });
    expect(runtime.isViewportAtHome()).toBe(true);
    runtime.setHomePaddingPx({ bottom: 8 });
    expect(runtime.getHomePaddingPx()).toMatchObject({ left: 80, bottom: 48 });
    expect(runtime.isViewportAtHome()).toBe(true);
    const home = vi.spyOn(runtime, 'goHome');
    resize[0]();
    expect(home).not.toHaveBeenCalled();
    runtime.setViewport({ x: 100, y: 200, width: 546, height: 711 });
    const before = runtime.getViewport();
    height = 60;
    resize[0]();
    expect(runtime.getHomePaddingPx()).toMatchObject({ bottom: 73 });
    bottom();
    expect(runtime.getHomePaddingPx()).toMatchObject({ bottom: 43 });
    resize[0]();
    left();
    smaller();
    bottom();
    expect(disconnect).toHaveBeenCalledTimes(3);
    expect(runtime.getHomePaddingPx()).toEqual({ bottom: 8 });
    expect(runtime.getViewport()).toEqual(before);
  } finally {
    runtime.dispose();
    vi.unstubAllGlobals();
  }
});
