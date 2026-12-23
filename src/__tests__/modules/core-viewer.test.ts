/** @vitest-environment happy-dom */
import { afterEach, expect, test, vi } from 'vitest';
import { WorldObject, createViewer } from '../../core';

const context = {
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  translate: vi.fn(),
  rotate: vi.fn(),
};
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
test('v4 viewer wraps the existing runtime and cleans up its owned element', () => {
  const createElement = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const element = createElement(tag);
    if (tag === 'canvas') Object.assign(element, { getContext: () => context });
    return element;
  });
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  vi.spyOn(window, 'cancelAnimationFrame');
  const host = document.createElement('div');
  document.body.append(host);
  const viewer = createViewer(host, { width: 400, height: 300, interactive: false });
  expect(viewer.element.parentElement).toBe(host);
  expect(viewer.canvas.width).toBeGreaterThan(0);
  expect(viewer.runtime.options.frameMode).toBe('demand');
  const object = WorldObject.createWithProps({ width: 1600, height: 1200, id: 'painting' });
  expect(viewer.append(object)).toBe(object);
  expect(viewer.world.getObjects()).toContain(object);
  viewer.goHome();
  expect(viewer.runtime.getViewport().width).toBe(1600);
  viewer.camera.zoomBy(2);
  const before = viewer.camera.read();
  viewer.resize(600, 450);
  expect(viewer.camera.read().center).toEqual(before.center);
  expect(viewer.camera.read().scaleFactor).toBeCloseTo(before.scaleFactor);
  expect(viewer.element.style.width).toBe('600px');
  viewer.remove(object);
  expect(viewer.world.getObjects()).not.toContain(object);
  viewer.goHome();
  viewer.dispose();
  viewer.dispose();
  const second = createViewer(host, {
    width: 400,
    height: 300,
    interactive: false,
    runtimeOptions: { frameMode: 'demand' },
    rendererOptions: { imageLoading: { maxConcurrentRequests: 3 } },
  });
  expect(second.runtime.options.frameMode).toBe('demand');
  expect(second.renderer.imageLoadingConfig.maxConcurrentRequests).toBe(3);
  second.destroy();
  expect(host.children.length).toBe(0);
  expect(() => viewer.append(object)).toThrow('disposed');
});
