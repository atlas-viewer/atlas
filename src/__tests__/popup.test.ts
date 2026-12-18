/** @vitest-environment happy-dom */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAnchor, createPopup } from '../popup';
import type { ViewportChangeEvent } from '../renderer/runtime';

function fixture(toScreen = ({ x, y }: { x: number; y: number }) => ({ x, y })) {
  const container = document.createElement('div');
  const element = document.createElement('div');
  container.append(element);
  document.body.append(container);
  Object.defineProperties(container, {
    clientWidth: { value: 300, configurable: true },
    clientHeight: { value: 200, configurable: true },
  });
  Object.defineProperties(element, {
    offsetWidth: { value: 100, configurable: true },
    offsetHeight: { value: 40, configurable: true },
  });
  let listener: ((event: ViewportChangeEvent) => void) | undefined;
  const unsubscribe = vi.fn();
  return {
    container,
    element,
    camera: {
      toScreen,
      subscribe(callback: (event: ViewportChangeEvent) => void) {
        listener = callback;
        return unsubscribe;
      },
    },
    emit: () =>
      listener?.({
        viewport: { x: 0, y: 0, width: 0, height: 0 },
        center: { x: 0, y: 0 },
        rotation: 0,
        scaleFactor: 1,
      }),
    unsubscribe,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('createPopup', () => {
  test('follows its region, flips at an edge and clamps to the overlay', () => {
    const h = fixture();
    const popup = createPopup({
      camera: h.camera,
      container: h.container,
      element: h.element,
      region: { x: 280, y: 180, width: 10, height: 10 },
    });
    // Bottom would overflow; top is used and its horizontal position is clamped.
    expect(h.element.style.transform).toContain('translate3d(192px, 132px, 0)');
    popup.update({ x: 100, y: 20, width: 20, height: 20 });
    expect(h.element.style.transform).toContain('translate3d(60px, 48px, 0)');
  });

  test('uses all four transformed corners and hides fully offscreen regions', () => {
    const h = fixture(({ x, y }) => ({ x: y, y: 300 - x }));
    const popup = createPopup({
      camera: h.camera,
      container: h.container,
      element: h.element,
      region: { x: 20, y: 30, width: 40, height: 20 },
    });
    // The rotated rectangle occupies x:30..50, y:240..280, so it is off the 200px viewport.
    expect(h.element.style.visibility).toBe('hidden');
    popup.update({ x: 120, y: 30, width: 40, height: 20 });
    expect(h.element.style.visibility).toBe('');
    expect(h.element.style.transform).toContain('translate3d(8px, 92px, 0)');
  });

  test('refreshes on camera updates and restores caller styles on teardown', () => {
    const h = fixture();
    h.element.style.position = 'fixed';
    h.element.style.left = '7px';
    h.element.style.top = '9px';
    h.element.style.transform = 'scale(1.2)';
    const popup = createPopup({
      camera: h.camera,
      container: h.container,
      element: h.element,
      region: { x: 20, y: 20, width: 10, height: 10 },
    });
    expect(h.container.style.position).toBe('relative');
    expect(h.element.style.transform).toContain('scale(1.2)');
    h.emit();
    expect(h.element.style.position).toBe('absolute');
    popup.destroy();
    expect(h.unsubscribe).toHaveBeenCalledOnce();
    expect(h.element.style.position).toBe('fixed');
    expect(h.element.style.left).toBe('7px');
    expect(h.element.style.top).toBe('9px');
    expect(h.element.style.transform).toBe('scale(1.2)');
    expect(h.container.style.position).toBe('');
  });

  test('accepts annotation-shaped regions and does not remeasure on camera frames', () => {
    const h = fixture();
    const measure = vi.spyOn(h.element, 'getBoundingClientRect');
    const annotation = { id: 'anno-1', x: 20, y: 20, width: 10, height: 10 };
    const popup = createPopup({
      camera: h.camera,
      container: h.container,
      element: h.element,
      region: annotation,
    });
    const initialCalls = measure.mock.calls.length;
    h.emit();
    expect(measure).toHaveBeenCalledTimes(initialCalls);
    popup.destroy();
  });
});

test('popups share their containing block and refresh can remeasure content', () => {
  const h = fixture();
  const region = { x: 140, y: 30, width: 20, height: 10 };
  const first = createPopup({ ...h, region });
  const other = document.createElement('div');
  h.container.appendChild(other);
  const second = createPopup({ ...h, element: other, region });
  Object.defineProperty(h.element, 'offsetWidth', { value: 160 });
  first.refresh();
  expect(h.element.style.transform).toContain('translate3d(70px, 48px, 0)');
  first.destroy();
  expect(h.container.style.position).toBe('relative');
  second.destroy();
  expect(h.container.style.position).toBe('');
});

test('anchors scale around a point, follow camera changes, and reset styles', () => {
  const h = fixture();
  let scaleFactor = 2;
  h.element.style.transformOrigin = '50% 50%';
  const anchor = createAnchor({
    ...h,
    point: { x: 150, y: 100 },
    scale: 'world',
    camera: { ...h.camera, read: () => ({ scaleFactor }) },
  });
  expect(h.element.style.transform).toBe('translate3d(50px, 60px, 0) scale(2)');
  scaleFactor = 1;
  h.emit();
  expect(h.element.style.transform).toBe('translate3d(100px, 80px, 0) scale(1)');
  anchor.update({ x: -10, y: 30 });
  expect(h.element.style.visibility).toBe('hidden');
  anchor.update({ x: 20, y: 20, width: 100, height: 80 });
  expect(h.element.style.transform).toBe('translate3d(20px, 40px, 0) scale(1)');
  anchor.destroy();
  anchor.destroy();
  expect(h.unsubscribe).toHaveBeenCalledOnce();
  expect(h.element.style.transformOrigin).toBe('50% 50%');
  expect(h.element.style.transform).toBe('');
});

test('anchors only clamp when requested and never flip placement', () => {
  const h = fixture();
  const options = {
    ...h,
    camera: { ...h.camera, read: () => ({ scaleFactor: 3 }) },
    point: { x: 400, y: 180 },
    placement: 'bottom' as const,
  };
  const pin = createAnchor({ ...options, offscreen: 'clamp', padding: 10 });
  expect(h.element.style.transform).toBe('translate3d(190px, 150px, 0)');
  pin.destroy();
  const free = createAnchor({ ...options, offscreen: 'show' });
  expect(h.element.style.transform).toBe('translate3d(350px, 180px, 0)');
  free.destroy();
});
