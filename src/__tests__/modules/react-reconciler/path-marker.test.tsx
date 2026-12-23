/** @vitest-environment happy-dom */
import React from 'react';
import '../../../modules/react-reconciler/presets';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import type { TourState } from '../../../camera-tour';
import { createPath } from '../../../paths';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { Marker } from '../../../modules/react-reconciler/components/Marker';
import { Path } from '../../../modules/react-reconciler/components/Path';
import { DnaFactory } from '../../../utility/precise-dna';
import { Runtime } from '../../../renderer/runtime';
import { act, setupActEnvironment } from '../../helpers/react-act';

setupActEnvironment();

test('camera changes move the path and marker together without re-rendering HTML', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const cameraOff = vi.fn();
  const subscribe = vi.spyOn(Runtime.prototype, 'addViewportChangeListener').mockReturnValue(cameraOff);
  let scale = 1;
  vi.spyOn(Runtime.prototype, 'worldToViewer').mockImplementation((x, y) => ({
    x: 100 - y * scale,
    y: 50 + x * scale,
    width: 0,
    height: 0,
    strand: DnaFactory.singleBox(0, 0, x, y),
  }));
  const points = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 30 },
  ];
  const path = createPath(points);
  const onClick = vi.fn();
  const Label = vi.fn(() => <button>Stop</button>);
  const state: TourState<string> = {
    chapter: { region: 'home', data: 'start' },
    index: 0,
    progress: 0,
    playing: false,
    position: path.pointAt(0),
  };
  const tourOff = vi.fn();
  const tour = { read: () => state, subscribe: vi.fn((listener: (next: TourState<string>) => void) => tourOff) };
  try {
    await act(async () =>
      root.render(
        <Atlas width={400} height={300} renderPreset="static-preset">
          <Path points={points} stroke="red" dash={[4, 6]} />
          <Marker tour={tour} anchor="bottom" offset={[0, -4]} onClick={onClick}>
            <Label />
          </Marker>
        </Atlas>
      )
    );
    const line = host.querySelector('polyline')!;
    const marker = host.querySelector<HTMLElement>('.atlas-marker')!;
    expect(line.getAttribute('transform')).toBe('matrix(0 1 -1 0 100 50)');
    expect(line.getAttribute('points')).toBe('0,0 10,0 10,30');
    expect(line.getAttribute('stroke-dasharray')).toBe('4 6');
    expect(line.getAttribute('vector-effect')).toBe('non-scaling-stroke');
    expect(marker.style.transform).toBe('translate3d(100px, 46px, 0) translate(-50%, -100%)');
    state.position = path.pointAt(0.5);
    tour.subscribe.mock.calls[0][0](state);
    expect(marker.hidden).toBe(false);
    expect(marker.style.transform).toBe('translate3d(90px, 56px, 0) translate(-50%, -100%)');
    scale = 2;
    for (const [draw] of subscribe.mock.calls) draw({} as Parameters<typeof draw>[0]);
    expect(line.getAttribute('transform')).toBe('matrix(0 2 -2 0 100 50)');
    expect(marker.style.transform).toBe('translate3d(80px, 66px, 0) translate(-50%, -100%)');
    expect(marker.style.pointerEvents).toBe('auto');
    host.querySelector('button')!.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(Label).toHaveBeenCalledTimes(1);
    await act(async () =>
      root.render(
        <Atlas width={400} height={300} renderPreset="static-preset">
          <Path path={path} progress={0.5} />
          <Marker point={points[1]}>Pin</Marker>
        </Atlas>
      )
    );
    expect(line.getAttribute('points')).toBe('0,0 10,0 10,10');
    expect(marker.style.transform).toBe('translate3d(100px, 70px, 0) translate(-50%, -50%)');
    expect(marker.style.pointerEvents).toBe('none');
    expect(tourOff).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  }
  expect(cameraOff).toHaveBeenCalledTimes(3);
});

test('pointsTo splits at a distance without duplicating corners or changing the path', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 3, y: 0 },
    { x: 3, y: 9 },
  ];
  const path = createPath(points);
  expect(path.pointsTo(-1)).toEqual([points[0]]);
  expect(path.pointsTo(0.25)).toEqual(points.slice(0, 2));
  expect(path.pointsTo(0.5)).toEqual([points[0], points[1], { x: 3, y: 3 }]);
  expect(path.pointsTo(2)).toBe(path.points);
  expect(path.points).toEqual(points);
  expect(() => path.pointsTo(NaN)).toThrow(RangeError);
});

test('initial view waits for the first real scene and does not replace later camera moves', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  let runtime!: Runtime;
  const scene = (loaded: boolean) => (
    <Atlas
      width={400}
      height={300}
      renderPreset="static-preset"
      initialView={{ region: { x: 1400, y: 900, width: 400, height: 300 } }}
      onCreated={(ctx) => {
        runtime = ctx.runtime;
      }}
    >
      {loaded ? <world-object id="late" width={3200} height={2400} /> : null}
    </Atlas>
  );
  try {
    await act(async () => root.render(scene(false)));
    await act(async () => root.render(scene(true)));
    runtime.render(performance.now());
    const view = runtime.getViewport();
    expect(view.x + view.width / 2).toBeCloseTo(1600);
    expect(view.y + view.height / 2).toBeCloseTo(1050);
    runtime.goHome();
    runtime.render(performance.now() + 16);
    expect(runtime.getViewport().width).toBeCloseTo(runtime.getHomeTarget().width);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
