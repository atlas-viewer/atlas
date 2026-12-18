/** @vitest-environment happy-dom */
import React from 'react';
import '../../../modules/react-reconciler/presets';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { HomeInset } from '../../../modules/react-reconciler/components/HomeInset';
import type { Runtime } from '../../../renderer/runtime';
import { act, setupActEnvironment } from '../../helpers/react-act';

setupActEnvironment();

test('HomeInset renders live HTML and releases its measured padding on removal', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const onClick = vi.fn();
  let runtime!: Runtime;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { top: 0, left: 0, width: 400, height: this.dataset.atlasInset ? 40 : 300 } as DOMRect;
  });
  const render = (visible: boolean) =>
    act(async () => {
      root.render(
        <Atlas
          width={400}
          height={300}
          renderPreset="static-preset"
          homePadding={10}
          onCreated={(ctx) => {
            runtime = ctx.runtime;
          }}
        >
          {visible && (
            <HomeInset side="bottom" gap={6}>
              <button onClick={onClick}>Test</button>
            </HomeInset>
          )}
        </Atlas>
      );
    });
  try {
    await render(true);
    host.querySelector('button')!.click();
    expect(onClick).toHaveBeenCalledOnce();
    expect(runtime.getHomePaddingPx()).toMatchObject({ bottom: 56 });
    await render(false);
    expect(host.querySelector('button')).toBeNull();
    expect(runtime.getHomePaddingPx()).toBe(10);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
});
