/** @vitest-environment happy-dom */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { act, setupActEnvironment } from '../../helpers/react-act';
import '../../../modules/react-reconciler/presets';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { MapObject } from '../../../modules/react-reconciler/components/MapObject';
import { MapScaleBar } from '../../../modules/react-reconciler/components/MapScaleBar';
import { useAllmaps } from '../../../modules/react-reconciler/hooks/use-allmaps';
import type { MapCamera } from '../../../modules/maps/map-camera';
import { parseAllmaps } from '../../../allmaps';
import annotation from '../../../../stories/fixtures/allmaps-east-boston.json';

setupActEnvironment();
afterEach(() => vi.unstubAllGlobals());
const info = { ...annotation.target.source, tiles: [{ width: 1024, scaleFactors: [1, 2, 4] }] };
test('in-memory annotation pages reuse supplied IIIF metadata, including via the hook', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const data = await parseAllmaps({ type: 'AnnotationPage', items: [annotation] }, { services: [info] });
  expect(data.maps[0].mask).toHaveLength(4);
  expect(data.maps[0].service.width).toBe(6980);
  const host = document.createElement('div');
  const root = createRoot(host);
  function App() {
    const result = useAllmaps(annotation, { services: [info] });
    return <span>{result.data?.maps.length}</span>;
  }
  try {
    await act(async () => root.render(<App />));
    await act(async () => vi.dynamicImportSettled());
    expect(host.textContent).toBe('1');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
  }
});

test('MapObject publishes a camera for its placed frame and mounts scale bar HTML', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const ref = React.createRef<MapCamera>();
  try {
    await act(async () =>
      root.render(
        <Atlas width={400} height={300} renderPreset="static-preset">
          <MapObject
            cameraRef={ref}
            x={50}
            y={60}
            width={300}
            height={180}
            bounds={{ west: -1, east: 1, south: -1, north: 1 }}
          >
            <MapScaleBar />
          </MapObject>
        </Atlas>
      )
    );
    expect(ref.current).toBeTruthy();
    expect(host.querySelector('[data-atlas-map-scale]')).toBeTruthy();
    const center = ref.current!.toLngLat(ref.current!.toScreen({ lng: 0, lat: 0 }));
    expect(center.lng).toBeCloseTo(0);
    expect(center.lat).toBeCloseTo(0);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
  expect(ref.current).toBeNull();
});
