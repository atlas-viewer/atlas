import React from 'react';
import '../../../modules/react-reconciler/presets';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { useCamera, useCameraTour } from '../../../modules/react-reconciler/hooks/use-camera';
import { useTourState } from '../../../modules/react-reconciler/components/ScrollTour';
import type { CameraTour } from '../../../camera-tour';
import { act, setupActEnvironment } from '../../helpers/react-act';

setupActEnvironment();
const stops = [
  { region: { x: 100, y: 100, width: 200, height: 150 }, data: { name: 'Start' } },
  { region: { x: 500, y: 100, width: 200, height: 150 }, data: { name: 'End' } },
];

test('a tour waits for attachment, survives rerenders and releases the previous playback', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  let tour: CameraTour<{ name: string }> | undefined;
  function Scene({ id, path }: { id?: string; path?: typeof stops }) {
    const camera = useCamera();
    tour = useCameraTour(camera, path, { interpolation: 'path', padding: { left: 4 }, duration: 10000 });
    const state = useTourState(tour);
    return (
      <>
        <output>{state?.progress ?? 'waiting'}</output>
        {id && (
          <Atlas key={id} camera={camera} width={400} height={300} renderPreset="static-preset">
            <world-object id="print" width={800} height={600} />
          </Atlas>
        )}
      </>
    );
  }
  const render = async (id?: string, path?: typeof stops) => {
    await act(async () =>
      root.render(
        <React.StrictMode>
          <Scene id={id} path={path} />
        </React.StrictMode>
      )
    );
  };
  try {
    await render(undefined, stops);
    expect(tour).toBeUndefined();
    await render('one');
    expect(tour).toBeUndefined();
    await render('one', stops);
    const initial = tour!;
    act(() => initial.seek(0.35));
    await render('one', stops);
    expect(tour).toBe(initial);
    expect(host.querySelector('output')?.textContent).toBe('0.35');
    let playing!: Promise<boolean>;
    act(() => {
      playing = initial.play();
    });
    const replacement = [...stops].reverse();
    await render('one', replacement);
    expect(await playing).toBe(false);
    expect(tour).not.toBe(initial);
    expect(tour!.read().chapter.data?.name).toBe('End');
    const second = tour!;
    await render('two', replacement);
    expect(tour).not.toBe(second);
    expect(tour).toBeDefined();
    await render(undefined, replacement);
    expect(tour).toBeUndefined();
    expect(host.querySelector('output')?.textContent).toBe('waiting');
  } finally {
    await act(async () => root.unmount());
  }
});

test('a selected chapter skips progress frames and unmount cancels playback', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  let current!: CameraTour<{ name: string }>;
  let renders = 0;
  function Scene() {
    const camera = useCamera();
    const tour = useCameraTour(camera, stops);
    const title = useTourState(tour, (s) => s.chapter.data?.name);
    if (tour) current = tour;
    renders++;
    return (
      <>
        <output>{title}</output>
        <Atlas camera={camera} width={400} height={300} renderPreset="static-preset">
          <world-object id="print" width={800} height={600} />
        </Atlas>
      </>
    );
  }
  let playback!: Promise<boolean>;
  try {
    await act(async () => root.render(<Scene />));
    expect(host.querySelector('output')?.textContent).toEqual('Start');
    const before = renders;
    act(() => current.seek(0.1));
    act(() => current.seek(0.2));
    expect(renders).toEqual(before);
    act(() => current.seek(1));
    expect(host.querySelector('output')?.textContent).toEqual('End');
    act(() => {
      playback = current.play();
    });
  } finally {
    await act(async () => root.unmount());
  }
  expect(await playback).toBe(false);
});
