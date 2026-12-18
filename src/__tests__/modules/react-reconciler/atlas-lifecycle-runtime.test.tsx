/** @vitest-environment happy-dom */

import React from 'react';
const { act } = React as typeof React & { act: typeof import('react-dom/test-utils').act };
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { presets } from '../../../modules/react-reconciler/presets';

type MockPresetRecord = ReturnType<typeof createMockPreset>;

function createMockPreset(options: any) {
  if (options.canvasElement && !options.canvasElement.getContext) {
    options.canvasElement.getContext = vi.fn(() => null);
  }
  if (options.parityCanvasElement && !options.parityCanvasElement.getContext) {
    options.parityCanvasElement.getContext = vi.fn(() => null);
  }
  const layoutSubscribers = new Set<(type: string) => void>();
  const runtime = {
    id: `runtime-${Math.random().toString(36).slice(2)}`,
    mode: 'explore',
    world: {
      width: 1024,
      height: 1024,
      zones: [],
      getActiveZone: () => undefined,
      addLayoutSubscriber: vi.fn((callback: (type: string) => void) => {
        layoutSubscribers.add(callback);
        return () => {
          layoutSubscribers.delete(callback);
        };
      }),
    },
    hookOptions: {
      enableFilters: false,
      filters: {
        brightness: 0,
        contrast: 0,
        grayscale: 0,
        hueRotate: 0,
        invert: 0,
        saturate: 0,
        sepia: 0,
        blur: 0,
      },
    },
    manualHomePosition: false,
    viewRotation: 0,
    goHome: vi.fn(),
    getViewport: vi.fn(() => ({
      x: 12,
      y: 34,
      width: 300,
      height: 200,
      scale: 1,
    })),
    getHomeTarget: vi.fn(() => ({ x: 0, y: 0, width: 1024, height: 683 })),
    isViewportAtHomeZoomLevel: vi.fn(() => true),
    isViewportAtHome: vi.fn(() => false),
    setViewport: vi.fn(),
    setSketchPanOverride: vi.fn(),
    updateNextFrame: vi.fn(),
    setIdle: vi.fn(),
    setOptions: vi.fn(),
    setHomePosition: vi.fn((_position?: { x: number; y: number; width: number; height: number }) => {}),
    setHomePaddingPx: vi.fn(),
    resize: vi.fn(),
    registerHook: vi.fn((_name: string, _callback: () => void): (() => void) => () => {}),
    stopControllers: vi.fn(),
    stop: vi.fn(),
    reset: vi.fn(),
    resetReadyState: vi.fn(),
    setResourceTransitionKey: vi.fn(),
    getReadyState: vi.fn(() => ({
      cycle: 1,
      reason: 'initial',
      timestamp: undefined,
    })),
  };

  return {
    options,
    layoutSubscribers,
    runtime,
    preset: {
      name: 'default-preset',
      runtime,
      renderer: {
        renderers: [{ dpi: 1 }],
        getRendererScreenPosition: () => ({
          x: 0,
          y: 0,
          top: 0,
          left: 0,
          width: 300,
          height: 200,
        }),
      },
      em: {
        updateBounds: vi.fn(),
      },
      canvas: options.canvasElement,
      parityCanvas: options.parityCanvasElement,
      overlay: options.overlayElement,
      container: options.containerElement,
      navigator: options.navigatorElement,
      unmount: vi.fn(),
    },
  };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

describe('Atlas lifecycle runtime behavior', () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalDefaultPreset: (typeof presets)['default-preset'];

  beforeAll(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root.unmount();
        await flush();
      });
    }
    if (container?.parentNode) {
      container.parentNode.removeChild(container);
    }
    if (originalDefaultPreset) {
      presets['default-preset'] = originalDefaultPreset;
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test('top-level viewer options configure the preset and override corresponding nested values', async () => {
    container = document.createElement('div');
    root = createRoot(container);
    originalDefaultPreset = presets['default-preset'];
    const records: MockPresetRecord[] = [];
    vi.spyOn(presets, 'default-preset').mockImplementation((options: any) => {
      const record = createMockPreset(options);
      records.push(record);
      return record.preset as any;
    });
    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={500}
          unstable_noReconciler
          navigator={{ className: 'overview' }}
          homePadding={20}
          homePaddingPx={10}
          dpi={2}
          frameMode="demand"
          maxOverZoom={4}
          runtimeOptions={{ maxOverZoom: 1 }}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });
    expect(container.querySelector('.atlas-navigator.overview')).toBeTruthy();
    expect(records[0].options.dpi).toBe(2);
    expect(records[0].options.runtimeOptions).toMatchObject({ frameMode: 'demand', maxOverZoom: 4 });
    expect(records[0].runtime.setHomePaddingPx).toHaveBeenCalledWith(20);
  });

  test('Hand/Draw updates the existing sketch runtime and enforces touch-action with inline styles hidden', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    originalDefaultPreset = presets['default-preset'];
    const created: MockPresetRecord[] = [];
    const factory = vi.spyOn(presets, 'default-preset').mockImplementation((options: any) => {
      const record = createMockPreset(options);
      created.push(record);
      return record.preset as any;
    });
    const render = async (hand: boolean) => {
      await act(async () => {
        root.render(
          <Atlas width={300} height={500} mode="sketch" sketchPanOverride={hand} hideInlineStyle unstable_noReconciler>
            <React.Fragment />
          </Atlas>
        );
        await flush();
      });
    };
    await render(false);
    await render(true);
    await render(false);
    expect(factory).toHaveBeenCalledTimes(1);
    expect(created[0].runtime.setSketchPanOverride.mock.calls).toEqual([[false], [true], [false]]);
    expect((container.querySelector('.atlas') as HTMLElement).style.touchAction).toBe('none');
  });

  test('callback churn and same-value navigator options do not recreate the preset', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      createdPresets.push(record);
      return record.preset as any;
    }) as any;

    const firstOnImageError = vi.fn();
    const firstOnWebGLFallback = vi.fn();

    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          unstable_noReconciler
          onImageError={firstOnImageError}
          onWebGLFallback={firstOnWebGLFallback}
          navigatorOptions={{
            width: 140,
            style: {
              viewportStroke: 'rgba(1, 2, 3, 0.4)',
            },
          }}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(createdPresets).toHaveLength(1);

    const secondOnImageError = vi.fn();
    const secondOnWebGLFallback = vi.fn();

    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          unstable_noReconciler
          onImageError={secondOnImageError}
          onWebGLFallback={secondOnWebGLFallback}
          navigatorOptions={{
            width: 140,
            style: {
              viewportStroke: 'rgba(1, 2, 3, 0.4)',
            },
          }}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(createdPresets).toHaveLength(1);

    act(() => {
      createdPresets[0].options.onImageError?.({ renderer: 'canvas' });
      createdPresets[0].options.onWebGLFallback?.({ reason: 'image-load-failed' });
    });

    expect(firstOnImageError).not.toHaveBeenCalled();
    expect(firstOnWebGLFallback).not.toHaveBeenCalled();
    expect(secondOnImageError).toHaveBeenCalledTimes(1);
    expect(secondOnWebGLFallback).toHaveBeenCalledTimes(1);
  });

  test('home navigator hides after idle at home zoom and keeps partial fade when zoomed in', async () => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      createdPresets.push(record);
      return record.preset as any;
    }) as any;

    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          enableNavigator
          unstable_noReconciler
          navigatorOptions={{ className: 'my-nav', idleMs: 50 }}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });
    const navigator = container.querySelector('.atlas-navigator')!;
    expect(navigator.classList.contains('my-nav')).toBe(true);
    expect((navigator as HTMLElement).style.getPropertyValue('--atlas-navigator-opacity-idle')).toBe('');
    expect(container.querySelector('.atlas-navigator-expand')).toBeNull();
    expect(navigator.classList.contains('atlas-navigator--hidden-at-home')).toBe(false);

    await act(async () => vi.advanceTimersByTime(51));
    expect(navigator.classList.contains('atlas-navigator--idle')).toBe(true);
    expect(navigator.classList.contains('atlas-navigator--hidden-at-home')).toBe(true);

    createdPresets[0].runtime.isViewportAtHomeZoomLevel.mockReturnValue(false);
    await act(async () => {
      createdPresets[0].layoutSubscribers.forEach((subscriber) => subscriber('repaint'));
    });
    expect(navigator.classList.contains('atlas-navigator--idle')).toBe(true);
    expect(navigator.classList.contains('atlas-navigator--hidden-at-home')).toBe(false);
    expect(createdPresets[0].runtime.registerHook).toHaveBeenCalledWith('useAfterFrame', expect.any(Function));

    createdPresets[0].runtime.isViewportAtHomeZoomLevel.mockReturnValue(true);
    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          enableNavigator
          unstable_noReconciler
          navigatorOptions={{ className: 'my-nav', idleMs: 50, hideAtHomeWhenIdle: false }}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
      createdPresets[0].layoutSubscribers.forEach((subscriber) => subscriber('repaint'));
    });
    expect(navigator.classList.contains('atlas-navigator--idle')).toBe(true);
    expect(navigator.classList.contains('atlas-navigator--hidden-at-home')).toBe(false);
  });

  test('hideUnlessZoomed hides immediately at home zoom and shows on zoom in', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      createdPresets.push(record);
      return record.preset as any;
    }) as any;

    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          enableNavigator
          unstable_noReconciler
          navigatorOptions={{ hideUnlessZoomed: true }}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    const navigator = container.querySelector('.atlas-navigator')!;
    expect(navigator.classList.contains('atlas-navigator--hidden-at-home')).toBe(true);
    expect(navigator.classList.contains('atlas-navigator--idle')).toBe(false);

    createdPresets[0].runtime.isViewportAtHomeZoomLevel.mockReturnValue(false);
    await act(async () => {
      createdPresets[0].layoutSubscribers.forEach((subscriber) => subscriber('repaint'));
    });
    expect(navigator.classList.contains('atlas-navigator--hidden-at-home')).toBe(false);
  });

  test('navigator reports a user resize and accepts a restored width', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      createdPresets.push(record);
      return record.preset as any;
    }) as any;
    const onResize = vi.fn();

    const render = async (width: number) => {
      await act(async () => {
        root.render(
          <Atlas width={300} height={200} enableNavigator unstable_noReconciler navigatorOptions={{ width, onResize }}>
            <React.Fragment />
          </Atlas>
        );
        await flush();
      });
    };

    await render(120);
    const grip = container.querySelector('.atlas-navigator-resize')!;
    const canvas = container.querySelector('.atlas-navigator-canvas') as HTMLCanvasElement;
    expect(canvas.style.width).toBe('120px');

    await act(async () => {
      grip.dispatchEvent(new PointerEvent('pointerdown', { clientX: 100, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 80 }));
      window.dispatchEvent(new PointerEvent('pointerup'));
    });
    expect(onResize).toHaveBeenCalledExactlyOnceWith(140);
    expect(canvas.style.width).toBe('140px');

    await act(async () => {
      grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(onResize).toHaveBeenLastCalledWith(150);
    expect(canvas.style.width).toBe('150px');

    await render(160);
    expect(createdPresets).toHaveLength(1);
    expect(canvas.style.width).toBe('160px');
  });

  test('rotation refreshes the home navigator region', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const beforeFrameHooks = new Set<() => void>();
    const setRegion = vi.fn();
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      (record.preset.renderer.renderers as any[]).push({ setRegion, invalidateWorldLayer: vi.fn() });
      (record.preset.canvas as HTMLCanvasElement).getContext = vi.fn(() => ({
        setTransform: vi.fn(),
        scale: vi.fn(),
      })) as any;
      record.runtime.getHomeTarget.mockImplementation(() => ({
        x: 0,
        y: 0,
        width: record.runtime.viewRotation ? 683 : 1024,
        height: record.runtime.viewRotation ? 1024 : 683,
      }));
      record.runtime.registerHook.mockImplementation((name: string, callback: () => void) => {
        if (name === 'useBeforeFrame') beforeFrameHooks.add(callback);
        return () => { beforeFrameHooks.delete(callback); };
      });
      createdPreset = record;
      return record.preset as any;
    }) as any;
    let createdPreset!: MockPresetRecord;

    await act(async () => {
      root.render(
        <Atlas width={300} height={200} enableNavigator unstable_noReconciler>
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });
    expect(setRegion).toHaveBeenCalledWith({ x: 0, y: 0, width: 1024, height: 683 });

    const canvas = container.querySelector('.atlas-navigator-canvas') as HTMLCanvasElement;
    let backingWidth = canvas.width;
    let backingWrites = 0;
    Object.defineProperty(canvas, 'width', {
      configurable: true,
      get: () => backingWidth,
      set: (width: number) => {
        backingWidth = width;
        backingWrites++;
      },
    });

    createdPreset.runtime.viewRotation = 90;
    await act(async () => {
      beforeFrameHooks.forEach((hook) => hook());
    });
    expect(setRegion).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 683, height: 1024 });
    expect(backingWrites).toBe(0);
  });

  test('annotation visibility updates the navigator without recreating the preset', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const setShowAnnotations = vi.fn();
    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      (record.preset.renderer.renderers as any[]).push({ setShowAnnotations, invalidateWorldLayer: vi.fn() });
      createdPresets.push(record);
      return record.preset as any;
    }) as any;

    const render = async (showAnnotations: boolean) => {
      await act(async () => {
        root.render(
          <Atlas width={300} height={200} enableNavigator unstable_noReconciler navigatorOptions={{ showAnnotations }}>
            <React.Fragment />
          </Atlas>
        );
        await flush();
      });
    };

    await render(false);
    await render(true);
    expect(createdPresets).toHaveLength(1);
    expect(setShowAnnotations).toHaveBeenLastCalledWith(true);
  });

  test('visibility and explicit idle combine without remounting, and disconnect on unmount', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      createdPresets.push(record);
      return record.preset as any;
    }) as any;
    const observers: {
      callback: IntersectionObserverCallback;
      observe: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        constructor(public callback: IntersectionObserverCallback) {
          observers.push(this);
        }
      }
    );
    const render = async (idle: boolean, loadWhenVisible = true) => {
      await act(async () => {
        root.render(
          <Atlas width={300} height={200} unstable_noReconciler idle={idle} loadWhenVisible={loadWhenVisible}>
            <React.Fragment />
          </Atlas>
        );
        await flush();
      });
    };
    const reportVisible = (visible: boolean) =>
      act(() => {
        observers[0].callback([{ isIntersecting: visible } as IntersectionObserverEntry], {} as IntersectionObserver);
      });

    await render(false);
    const runtime = createdPresets[0].runtime;
    expect(runtime.setIdle).toHaveBeenLastCalledWith(true);
    expect(observers[0].observe).toHaveBeenCalledWith(createdPresets[0].preset.canvas);
    reportVisible(true);
    expect(runtime.setIdle).toHaveBeenLastCalledWith(false);
    await render(true);
    reportVisible(true);
    expect(runtime.setIdle).toHaveBeenLastCalledWith(true);
    reportVisible(false);
    await render(false);
    expect(runtime.setIdle).toHaveBeenLastCalledWith(true);
    reportVisible(true);
    expect(runtime.setIdle).toHaveBeenLastCalledWith(false);
    reportVisible(false);
    await render(false, false);
    expect(runtime.setIdle).toHaveBeenLastCalledWith(false);
    expect(observers[0].disconnect).toHaveBeenCalledTimes(1);
    reportVisible(false);
    expect(runtime.setIdle).toHaveBeenLastCalledWith(false);
    await render(false);
    expect(observers).toHaveLength(2);
    expect(createdPresets).toHaveLength(1);
    await act(async () => {
      root.render(null);
      await flush();
    });
    expect(observers[1].disconnect).toHaveBeenCalledTimes(1);
  });

  test('visibility loading falls back to normal loading without IntersectionObserver', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    originalDefaultPreset = presets['default-preset'];
    let record!: MockPresetRecord;
    presets['default-preset'] = ((options: any) => {
      record = createMockPreset(options);
      return record.preset as any;
    }) as any;
    vi.stubGlobal('IntersectionObserver', undefined);
    await act(async () => {
      root.render(
        <Atlas width={300} height={200} unstable_noReconciler loadWhenVisible>
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });
    expect(record.runtime.setIdle).toHaveBeenLastCalledWith(false);
    await act(async () => {
      root.render(
        <Atlas width={300} height={200} unstable_noReconciler loadWhenVisible idle>
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });
    expect(record.runtime.setIdle).toHaveBeenLastCalledWith(true);
  });

  test('hard-construction changes recreate once and immediately reapply runtime options', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      createdPresets.push(record);
      return record.preset as any;
    }) as any;

    const runtimeOptions = { maxOverZoom: 7 };

    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          unstable_noReconciler
          runtimeOptions={runtimeOptions}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(createdPresets).toHaveLength(1);
    expect(createdPresets[0].options.runtimeOptions).toEqual(runtimeOptions);
    expect(createdPresets[0].runtime.setOptions).toHaveBeenCalledWith(runtimeOptions);

    await act(async () => {
      root.render(
        <Atlas
          width={300}
          height={200}
          unstable_noReconciler
          controllerConfig={{ enableWheel: false }}
          runtimeOptions={runtimeOptions}
        >
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(createdPresets).toHaveLength(2);
    expect(createdPresets[0].preset.unmount).toHaveBeenCalledTimes(1);
    expect(createdPresets[1].options.runtimeOptions).toEqual(runtimeOptions);
    expect(createdPresets[1].runtime.setOptions).toHaveBeenCalledWith(runtimeOptions);
  });

  test('configures the cover home before the one-time initial goHome', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    originalDefaultPreset = presets['default-preset'];
    let record!: MockPresetRecord;
    presets['default-preset'] = ((options: any) => {
      record = createMockPreset(options);
      record.runtime.world.width = 2400;
      record.runtime.world.height = 1600;
      record.runtime.goHome.mockImplementation(() => {
        expect(record.runtime.manualHomePosition).toBe(true);
        expect(record.runtime.setHomePosition).toHaveBeenCalled();
        const home = record.runtime.setHomePosition.mock.lastCall![0]!;
        expect(home.width / home.height).toBeCloseTo(300 / 200);
      });
      return record.preset as any;
    }) as any;
    const onCreated = vi.fn(() => {
      expect(record.runtime.goHome).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      root.render(
        <Atlas width={300} height={200} homeCover homePaddingPx={12} onCreated={onCreated} unstable_noReconciler>
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(record.runtime.setHomePaddingPx).toHaveBeenCalledWith(12);
    expect(record.runtime.goHome).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  test('world layout events preserve the latest static container and overlay measurements', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    let record!: MockPresetRecord;
    vi.spyOn(presets, 'static-preset').mockImplementation((options: any) => {
      record = createMockPreset(options);
      return record.preset as any;
    });

    await act(async () => {
      root.render(
        <Atlas width={300} height={200} renderPreset="static-preset" unstable_noReconciler>
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    const element = container.querySelector('.atlas')!;
    const measure = vi.spyOn(element, 'getBoundingClientRect');
    for (const [width, height] of [
      [300, 200],
      [480, 320],
    ]) {
      measure.mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height } as DOMRect);
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
        await flush();
      });
      for (const event of ['recalculate-world-size', 'zone-changed']) {
        act(() => record.layoutSubscribers.forEach((callback) => callback(event)));
        for (const target of [record.preset.container, record.preset.overlay]) {
          expect(target.style.width).toBe(`${width}px`);
          expect(target.style.height).toBe(`${height}px`);
        }
      }
    }
  });

  test.each([
    { homeOnResize: false },
    { homeOnResize: true },
    { homeOnResize: true, homeCover: true },
    { homeOnResize: true, homeCover: 'start' },
    { homeOnResize: true, homeCover: 'end' },
    { homeOnResize: true, renderPreset: 'static-preset' },
  ] as const)('sizes the renderer before positioning the view: %j', async (props) => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    let record!: MockPresetRecord;
    originalDefaultPreset = presets['default-preset'];
    vi.spyOn(presets, props.renderPreset === 'static-preset' ? 'static-preset' : 'default-preset').mockImplementation((options: any) => {
      record = createMockPreset(options);
      return record.preset as any;
    });

    const render = async (width: number, height = 711) => {
      await act(async () => {
        root.render(
          <Atlas width={width} height={height} homePaddingPx={5} {...props} unstable_noReconciler>
            <React.Fragment />
          </Atlas>
        );
        await flush();
      });
    };

    await render(546);
    for (const [width, height] of [[355, 711], [546, 711], [700, 500], [546, 711]]) {
      record.runtime.goHome.mockClear();
      record.runtime.resize.mockClear();
      record.preset.em.updateBounds.mockClear();
      record.runtime.resize.mockImplementation(() => {
        const element = record.preset.canvas || record.preset.container;
        expect(element.style.width).toBe(`${width}px`);
        expect(element.style.height).toBe(`${height}px`);
        if (record.preset.canvas) {
          expect(record.preset.canvas.width).toBe(width);
          expect(record.preset.canvas.height).toBe(height);
        }
        expect(record.preset.em.updateBounds).toHaveBeenCalled();
      });
      record.runtime.goHome.mockImplementation(() => {
        expect(record.runtime.resize).toHaveBeenCalledTimes(1);
      });
      await render(width, height);
      expect(record.runtime.resize).toHaveBeenCalledTimes(1);
      const shouldGoHome = props.homeOnResize;
      expect(record.runtime.goHome).toHaveBeenCalledTimes(shouldGoHome ? 1 : 0);
      if ('homeCover' in props) {
        const home = record.runtime.setHomePosition.mock.lastCall![0]!;
        expect(home.width / home.height).toBeCloseTo(width / height);
      }
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
        record.layoutSubscribers.forEach((callback) => callback('recalculate-world-size'));
        await flush();
      });
      expect(record.runtime.resize).toHaveBeenCalledTimes(1);
    }
  });

  test('resets readiness on the first key change after the initial effects have settled', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    let record!: MockPresetRecord;
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      record = createMockPreset(options);
      return record.preset;
    }) as any;
    const render = async (key: string) => {
      await act(async () => {
        root.render(<Atlas width={300} height={200} readyResetKey={key} unstable_noReconciler><React.Fragment /></Atlas>);
        await flush();
      });
    };
    await render('one');
    expect(record.runtime.resetReadyState).not.toHaveBeenCalled();
    await render('two');
    expect(record.runtime.resetReadyState).toHaveBeenCalledExactlyOnceWith('ready-reset-key-change');
  });

  test('forwards resourceTransitionKey to the runtime', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    const createdPresets: MockPresetRecord[] = [];
    originalDefaultPreset = presets['default-preset'];
    presets['default-preset'] = ((options: any) => {
      const record = createMockPreset(options);
      if (record.preset.canvas) {
        record.preset.canvas.width = 300;
        record.preset.canvas.height = 200;
      }
      createdPresets.push(record);
      return record.preset as any;
    }) as any;

    await act(async () => {
      root.render(
        <Atlas width={300} height={200} unstable_noReconciler readyResetKey="one" resourceTransitionKey="one">
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(createdPresets[0].runtime.setResourceTransitionKey).toHaveBeenLastCalledWith('one');

    const runtime = createdPresets[0].runtime;
    runtime.setResourceTransitionKey.mockImplementationOnce(() => {
      runtime.resetReadyState('resource-transition-key-change');
      return true;
    });
    await act(async () => {
      root.render(
        <Atlas width={300} height={200} unstable_noReconciler readyResetKey="two" resourceTransitionKey="two">
          <React.Fragment />
        </Atlas>
      );
      await flush();
    });

    expect(runtime.setResourceTransitionKey).toHaveBeenLastCalledWith('two');
    expect(runtime.resetReadyState).toHaveBeenCalledTimes(1);
    expect(runtime.resetReadyState).toHaveBeenCalledWith('resource-transition-key-change');
  });
});
