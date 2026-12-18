/** @vitest-environment happy-dom */
import React from 'react';
import '../../../modules/react-reconciler/presets';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { AnnotationPopup, HtmlAnchor } from '../../../modules/react-reconciler/components/AnnotationPopup';
import { DnaFactory } from '../../../utility/precise-dna';
import { Runtime } from '../../../renderer/runtime';
import { act, setupActEnvironment } from '../../helpers/react-act';

setupActEnvironment();

test('popup HTML follows scene edits without remounting or leaking camera subscriptions', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const onClick = vi.fn();
  const unsubscribe = vi.fn();
  const subscribe = vi.spyOn(Runtime.prototype, 'addViewportChangeListener').mockReturnValue(unsubscribe);
  vi.spyOn(Runtime.prototype, 'worldToViewer').mockImplementation((x, y) => ({
    x,
    y,
    width: 0,
    height: 0,
    strand: DnaFactory.singleBox(0, 0, x, y),
  }));
  const render = (x?: number, offset = 8) =>
    act(async () => {
      root.render(
        <Atlas width={400} height={300} renderPreset="static-preset">
          {x !== undefined && (
            <AnnotationPopup region={{ x, y: 50, width: 20, height: 10 }} offset={offset}>
              <button onClick={onClick}>{x}</button>
            </AnnotationPopup>
          )}
        </Atlas>
      );
    });
  try {
    await render(40);
    const button = host.querySelector('button')!;
    const popup = button.parentElement!;
    const container = popup.parentElement!;
    Object.defineProperties(container, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
    window.dispatchEvent(new Event('resize'));
    expect(popup.style.transform).toBe('translate3d(50px, 68px, 0)');
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    await render(70);
    expect(host.querySelector('button')).toBe(button);
    expect(button.textContent).toBe('70');
    expect(popup.style.transform).toBe('translate3d(80px, 68px, 0)');
    expect(subscribe).toHaveBeenCalledTimes(1);
    await render(70, 12);
    expect(popup.style.transform).toBe('translate3d(80px, 72px, 0)');
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    await render();
    expect(host.querySelector('button')).toBeNull();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});

test('HtmlAnchor keeps interactive children mounted when its point moves', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  vi.spyOn(Runtime.prototype, 'worldToViewer').mockImplementation((x, y) => ({
    x,
    y,
    width: 0,
    height: 0,
    strand: DnaFactory.singleBox(0, 0, x, y),
  }));
  const render = (x: number) =>
    act(async () => {
      root.render(
        <Atlas width={400} height={300} renderPreset="static-preset">
          <HtmlAnchor point={{ x, y: 42 }}>
            <button>Anchor</button>
          </HtmlAnchor>
        </Atlas>
      );
    });
  try {
    await render(20);
    const button = host.querySelector('button')!;
    const anchor = button.parentElement!;
    Object.defineProperties(anchor.parentElement!, { clientWidth: { value: 400 }, clientHeight: { value: 300 } });
    window.dispatchEvent(new Event('resize'));
    expect(anchor.style.transform).toBe('translate3d(20px, 42px, 0)');
    await render(75);
    expect(host.querySelector('button')).toBe(button);
    expect(anchor.style.transform).toBe('translate3d(75px, 42px, 0)');
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});
