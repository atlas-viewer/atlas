/** @vitest-environment happy-dom */

import { popmotionController } from '../../modules/popmotion-controller/popmotion-controller';
import type { Strand } from '@atlas-viewer/dna';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BrowserEventManager } from '../../modules/browser-event-manager/browser-event-manager';
import { CompositeRenderer } from '../../modules/composite-renderer/composite-renderer';
import type { Renderer } from '../../renderer/renderer';
import { Runtime, type RuntimeOptions } from '../../renderer/runtime';
import { DnaFactory } from '../../utility/precise-dna';
import type { PositionPair } from '../../types';
import { World } from '../../world';
import type { Paint } from '../../world-objects/paint';

class StaticRenderer implements Renderer {
  beforeFrame(): void {}
  paint(): void {}
  afterFrame(): void {}
  getScale(): number {
    return 1;
  }
  prepareLayer(): void {}
  finishLayer(): void {}
  afterPaintLayer(): void {}
  pendingUpdate(): boolean {
    return false;
  }
  getPointsAt(world: World, target: Strand, aggregate: Strand, scaleFactor: number): Paint[] {
    return world.getPointsAt(target, aggregate, scaleFactor);
  }
  getViewportBounds(): PositionPair | null {
    return null;
  }
  isReady(): boolean {
    return true;
  }
  resize(): void {}
  reset(): void {}
  getRendererScreenPosition() {
    return { x: 0, y: 0, top: 0, left: 0, width: 1000, height: 800 };
  }
}

describe('Runtime useAfterFrame scheduling', () => {
  test('idle propagates through composite renderers and suspends frame work until resumed', () => {
    const renderer = new StaticRenderer();
    const setIdle = vi.fn();
    Object.assign(renderer, { setIdle });
    const runtime = new Runtime(new CompositeRenderer([renderer]), new World(1000, 1000),
      { x: 0, y: 0, width: 1000, height: 800, scale: 1 });
    runtime.stop();
    const beforeFrame = vi.spyOn(renderer, 'beforeFrame');
    const frameHook = vi.fn();
    runtime.registerHook('useFrame', frameHook);
    runtime.setIdle(true);
    runtime.render(performance.now() + 16);
    runtime.stop();
    expect(setIdle).toHaveBeenLastCalledWith(true);
    expect(beforeFrame).not.toHaveBeenCalled();
    expect(frameHook).not.toHaveBeenCalled();
    runtime.setIdle(false);
    runtime.render(performance.now() + 32);
    runtime.stop();
    expect(setIdle).toHaveBeenLastCalledWith(false);
    expect(beforeFrame).toHaveBeenCalledTimes(1);
    expect(frameHook).toHaveBeenCalledTimes(1);
  });

  test('preserves updateNextFrame requests made in useAfterFrame', () => {
    const runtime = new Runtime(
      new StaticRenderer(),
      new World(1000, 1000),
      {
        x: 0,
        y: 0,
        width: 1000,
        height: 800,
        scale: 1,
      },
      []
    );
    runtime.stop();

    runtime.registerHook('useAfterFrame', () => {
      runtime.updateNextFrame();
    });

    runtime.updateNextFrame();
    runtime.render(performance.now() + 16);

    expect(runtime.pendingUpdate).toBe(true);
  });
});


describe('Runtime demand scheduling', () => {
  afterEach(() => vi.restoreAllMocks());

  function createRuntime(options: Partial<RuntimeOptions> = { frameMode: 'demand' }) {
    const callbacks = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callbacks.set(frameId, callback);
      return frameId++;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => { callbacks.delete(id); });

    const renderer = new StaticRenderer();
    const paint = vi.spyOn(renderer, 'beforeFrame');
    const world = new World(1000, 1000);
    const runtime = new Runtime(renderer, world, { x: 0, y: 0, width: 100, height: 100, scale: 1 }, [], options);
    const step = (time: number) => {
      expect(callbacks.size).toBe(1);
      const [id, frame] = callbacks.entries().next().value!;
      callbacks.delete(id);
      now.mockReturnValue(time);
      frame(time);
    };
    return { runtime, world, renderer, callbacks, paint, request, now, step };
  }

  test('coalesces invalidations and stops callbacks and paints after settling', () => {
    const { runtime, world, renderer, callbacks, request, paint, step } = createRuntime();
    expect(paint).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();

    runtime.invalidate();
    runtime.updateNextFrame();
    runtime.pendingUpdate = true;
    world.triggerRepaint();
    runtime.triggerResize();
    expect(request).toHaveBeenCalledTimes(1);
    step(16);
    expect(paint).toHaveBeenCalledTimes(2);
    expect(callbacks.size).toBe(0);

    const replacement = new World(1000, 1000);
    runtime.world = replacement;
    step(32);
    world.triggerRepaint();
    expect(callbacks.size).toBe(0);
    replacement.triggerRepaint();
    step(48);
    expect(paint).toHaveBeenCalledTimes(4);
    expect(callbacks.size).toBe(0);

    runtime.dispose();
    replacement.triggerRepaint();
    runtime.invalidate();
    expect(callbacks.size).toBe(0);
    expect(renderer.pendingUpdate()).toBe(false);
  });

  test('keeps the default loop and demand hooks that explicitly run every frame', () => {
    const continuous = createRuntime({});
    continuous.step(16);
    expect(continuous.paint).toHaveBeenCalledTimes(1);
    expect(continuous.callbacks.size).toBe(1);
    continuous.runtime.dispose();

    const { runtime, step, callbacks } = createRuntime();
    const onFrame = vi.fn();
    const remove = runtime.registerHook('useFrame', onFrame);
    const removeDuplicate = runtime.registerHook('useFrame', onFrame);
    remove();
    remove();
    step(16);
    step(32);
    expect(onFrame).toHaveBeenCalledTimes(2);
    removeDuplicate();
    step(48);
    expect(callbacks.size).toBe(0);
    expect(onFrame).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  test('processes pointer moves after sleeping without leaving input hooks running', () => {
    const { runtime, step, world, callbacks } = createRuntime();
    const element = document.createElement('div');
    const input = new BrowserEventManager(element, runtime);
    const pointerMove = vi.spyOn(world, 'propagatePointerEvent');
    step(16);
    expect(callbacks.size).toBe(0);
    element.dispatchEvent(new PointerEvent('pointermove', { clientX: 1, clientY: 2 }));
    element.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 7 }));
    step(2000);
    expect(pointerMove.mock.calls.map(call => [call[0], call[2], call[3]])).toEqual([
      ['onPointerMove', 5, 7], ['onMouseMove', 5, 7],
    ]);
    expect(callbacks.size).toBe(0);
    input.stop();
    runtime.dispose();
  });

  test('a trackpad stream advances on successive frames even as wheel events replace the transition', () => {
    const { runtime, world, step, renderer } = createRuntime({ frameMode: 'demand', maxOverZoom: 5 });
    vi.spyOn(renderer, 'getScale').mockImplementation((...args: number[]) => 100 / args[0]);
    const stop = popmotionController().start(runtime);
    for (let frame = 1; frame <= 8; frame++) {
      const before = runtime.width;
      world.zoomTo(0.95, { x: 50, y: 50 }, true);
      step(2000 + 16 * frame);
      if (frame > 1) expect(runtime.width).toBeLessThan(before);
    }
    stop?.();
    runtime.dispose();
  });

  test('a flick wakes from sleep, keeps requesting frames without tile loads, and settles', () => {
    const { runtime, world, step, now, callbacks } = createRuntime();
    const stop = popmotionController().start(runtime);
    runtime.setViewport({ x: 300, y: 300 });
    step(16);
    now.mockReturnValue(2000);
    world.propagateEvent('onMouseDown', { atlas: { x: 370, y: 350 }, preventDefault: vi.fn() }, []);
    now.mockReturnValue(2020);
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 50, clientY: 50 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(runtime.panMomentumActive).toBe(true);
    step(2032);
    expect(runtime.x).toBeCloseTo(320);
    for (let i = 1; i <= 5; i++) {
      const before = runtime.x;
      step(2032 + i * 16);
      expect(runtime.x).toBeGreaterThan(before);
    }
    for (let i = 6; i < 200 && callbacks.size; i++) step(2032 + i * 16);
    expect(runtime.panMomentumActive).toBe(false);
    expect(callbacks.size).toBe(0);
    stop?.();
    runtime.dispose();
  });

  test('times the first frame from transition start and clamps progress after suspension', () => {
    const { runtime, now, callbacks, step } = createRuntime();
    const complete = vi.fn();
    now.mockReturnValue(2000);
    runtime.transitionManager.applyTransition(DnaFactory.singleBox(100, 100, 10, 0), undefined, {
      duration: 500,
      easing: t => t,
      callback: complete,
    });
    step(2050);
    expect(runtime.x).toBe(1);
    expect(complete).not.toHaveBeenCalled();
    step(5000);
    expect(runtime.x).toBe(10);
    expect(complete).toHaveBeenCalledOnce();
    expect(callbacks.size).toBe(0);
    runtime.dispose();
  });

  test('clears transition bookkeeping on completion and explicit interruption', () => {
    const { runtime, step, callbacks } = createRuntime();
    runtime.transitionManager.zoomTo(0.9, { transition: { duration: 20 } });
    step(32);
    expect(runtime.transitionManager.lastZoomTo).toBeNull();

    runtime.transitionManager.goToRegion({ x: 20, y: 20, width: 100, height: 100 });
    step(48);
    expect(runtime.transitionManager.lastGoToRegion).not.toBeNull();
    runtime.transitionManager.stopTransition();
    runtime.resize(100, 200, 100, 200);
    step(64);
    expect(runtime.transitionManager.lastGoToRegion).toBeNull();
    expect(runtime.transitionManager.hasPending()).toBe(false);
    expect(callbacks.size).toBe(0);
    runtime.dispose();
  });

  test('handles failed scheduled work without waking a retry and ignores late completion after disposal', async () => {
    const onScheduledUpdateError = vi.fn();
    const { runtime, world, callbacks, step } = createRuntime({ frameMode: 'demand', onScheduledUpdateError });
    const error = new Error('update failed');
    let complete!: () => void;
    const update = vi.fn()
      .mockRejectedValueOnce(error)
      .mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
    vi.spyOn(world, 'getScheduledUpdates').mockReturnValue([update]);

    runtime.invalidate();
    step(16);
    await Promise.resolve();
    expect(onScheduledUpdateError).toHaveBeenCalledWith(error);
    expect(callbacks.size).toBe(0);

    runtime.invalidate();
    step(32);
    runtime.invalidate();
    step(48);
    expect(update).toHaveBeenCalledTimes(2);
    runtime.dispose();
    complete();
    await Promise.resolve();
    expect(callbacks.size).toBe(0);
  });

  test('ignores wakeups while paused and cannot restart after disposal', () => {
    const { runtime, callbacks, step } = createRuntime();
    const resume = runtime.stop();
    runtime.invalidate();
    expect(callbacks.size).toBe(0);
    resume();
    runtime.invalidate();
    expect(callbacks.size).toBe(1);
    runtime.setIdle(true);
    expect(callbacks.size).toBe(0);
    runtime.setIdle(false);
    step(16);
    expect(callbacks.size).toBe(0);
    runtime.dispose();
    resume();
    expect(callbacks.size).toBe(0);
  });
});
