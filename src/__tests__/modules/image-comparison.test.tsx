/** @vitest-environment happy-dom */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { compareImages, createRegisteredImage, type ComparisonController } from '../../comparison';
import '../../modules/react-reconciler/presets';
import { Atlas } from '../../modules/react-reconciler/Atlas';
import { ImageComparison } from '../../modules/react-reconciler/components/Comparison';
import type { WarpedImage } from '../../spacial-content/warped-image';
import { act, setupActEnvironment } from '../helpers/react-act';

setupActEnvironment();
const first = { src: '/frame.jpg', width: 200, height: 100 };
const second = { src: '/scan.jpg', width: 50, height: 50 };
const registration = [
  { source: [0, 0], target: [30, 10] },
  { source: [50, 0], target: [80, 10] },
  { source: [0, 50], target: [30, 60] },
] as const;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

test('registered images retain the same mesh layer while switching alignments', () => {
  const image = createRegisteredImage({ ...second, frame: first, registration });
  const layer = image.layers[0] as WarpedImage;
  const check = (x: number, y: number, width: number, height: number) => {
    const bounds = layer.getWarpBounds()!;
    expect(bounds.x).toBeCloseTo(x);
    expect(bounds.y).toBeCloseTo(y);
    expect(bounds.width).toBeCloseTo(width);
    expect(bounds.height).toBeCloseTo(height);
  };
  check(30, 10, 50, 50);
  image.setAlignment('contain');
  check(50, 0, 100, 100);
  image.setAlignment('stretch');
  check(0, 0, 200, 100);
  image.setAlignment('native');
  check(0, 0, 50, 50);
  image.setAlignment('registered');
  expect(layer.getWarpBounds()?.x).toBeCloseTo(30);
  expect(image.layers[0]).toBe(layer);
  expect(() => createRegisteredImage({ ...second, alignment: 'registered' })).toThrow(/registration points/);
});

test('viewer owns the slider and preserves the split across alignment changes', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 200 } as DOMRect);
  vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const create = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    const node = create(tag);
    if (tag === 'canvas') Object.assign(node, { getContext: () => new Proxy({}, { get: () => vi.fn() }) });
    return node;
  });
  const viewer = await compareImages(host, { first, second, registration, interactive: false });
  try {
    const slider = host.querySelector('[role=slider]')!;
    slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    viewer.comparison.setAlignment('stretch');
    expect(viewer.comparison.getState().split.position).toBeCloseTo(0.51);
    expect(viewer.world.getObjects()).toEqual([viewer.first, viewer.second]);
  } finally {
    viewer.destroy();
  }
  expect(host.children.length).toBe(0);
  expect(host.style.position).toBe('');
});

test('a failed URL cancels the other request without mounting a viewer', async () => {
  const host = document.createElement('div');
  const remove = vi.fn();
  vi.stubGlobal(
    'Image',
    class {
      onerror?: () => void;
      set src(url: string) {
        if (url === '/missing') this.onerror?.();
      }
      removeAttribute = remove;
    }
  );
  await expect(compareImages(host, { first: '/missing', second: '/pending' })).rejects.toThrow(/missing/);
  expect(remove).toHaveBeenCalledWith('src');
  expect(host.children.length).toBe(0);
});

test('React mounts one DOM slider and updates alignment without replacing the comparison', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const ref = React.createRef<ComparisonController>();
  const render = (divider: boolean) =>
    act(async () => {
      root.render(
        <Atlas width={400} height={200} renderPreset="static-preset">
          <ImageComparison
            ref={ref}
            first={first}
            second={second}
            registration={registration}
            divider={divider}
            alignment={divider ? 'registered' : 'stretch'}
          />
        </Atlas>
      );
    });
  try {
    await render(true);
    const comparison = ref.current!;
    expect(comparison.getRuntime()).toBeDefined();
    expect(host.querySelectorAll('[role=slider]')).toHaveLength(1);
    await render(false);
    expect(ref.current).toBe(comparison);
    expect(host.querySelectorAll('[role=slider]')).toHaveLength(0);
  } finally {
    await act(async () => root.unmount());
  }
  expect(ref.current).toBeNull();
});
