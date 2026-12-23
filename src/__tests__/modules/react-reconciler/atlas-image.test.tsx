/** @vitest-environment happy-dom */
import React from 'react';
import type { ImageService as Service } from '@iiif/presentation-3';
import { TileSet } from '../../../modules/react-reconciler/components/TileSet';
import { loadIIIFImageResource } from '../../../modules/iiif/image-resource';
import type { CompositeResource } from '../../../spacial-content/composite-resource';
import { ImageLayout } from '../../../modules/react-reconciler/components/ImageLayout';
import { afterEach, expect, test, vi } from 'vitest';
import { AtlasImage, ImageService, ReactAtlas, staticPreset } from '../../../react';
import { ImageResourceLoadingContext } from '../../../modules/react-reconciler/components/ImageResourceLoadingContext';

function scene() {
  const preset = staticPreset({
    containerElement: document.createElement('div'),
    viewport: { x: 0, y: 0, width: 200, height: 100, scale: 1 },
    forceRefresh() {},
    interactive: false,
  });
  preset.runtime.stop();
  const complete = vi.fn();
  const dispose = vi.fn();
  const loading = { beginLoad: () => ({ complete, dispose }) };
  return {
    complete,
    dispose,
    render(children: React.ReactNode) {
      ReactAtlas.render(
        <ImageResourceLoadingContext.Provider value={loading}>{children}</ImageResourceLoadingContext.Provider>,
        preset.runtime
      );
    },
    objects: () => preset.runtime.world.getObjects().filter(Boolean),
    object: () => preset.runtime.world.getObjects().filter(Boolean)[0]!,
    async close() {
      await new Promise<void>((resolve) => ReactAtlas.unmountComponentAtNode(preset.runtime, resolve));
      preset.unmount();
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

test('natural image sizing cancels stale loads, preserves aspect ratio and includes children', async () => {
  const host = scene();
  const images: Probe[] = [];
  class Probe {
    naturalWidth = 800;
    naturalHeight = 400;
    removeAttribute = vi.fn();
    onload?: () => void;
    constructor() {
      images.push(this);
    }
  }
  vi.stubGlobal('Image', Probe);
  try {
    host.render(<AtlasImage src="first" />);
    await vi.waitFor(() => expect(images).toHaveLength(1));
    host.render(
      <AtlasImage src="second" width={200} x={9}>
        <box target={{ x: 0, y: 0, width: 1, height: 1 }} />
      </AtlasImage>
    );
    await vi.waitFor(() => expect(images).toHaveLength(2));
    expect(images[0].removeAttribute).toHaveBeenCalledWith('src');
    expect(host.dispose).toHaveBeenCalledTimes(1);
    images[1].onload!();
    await vi.waitFor(() => expect(host.complete).toHaveBeenCalledTimes(1));
    expect(host.object()).toMatchObject({ width: 200, height: 100, x: 9 });
    expect(host.object().layers).toHaveLength(2);
    expect(host.object().layers[0].display.width).toBe(800);
  } finally {
    await host.close();
  }
});

test('IIIF services discover dimensions and accept inline metadata without another fetch', async () => {
  const host = scene();
  const info = {
    id: 'https://example.org/image',
    type: 'ImageService3',
    profile: 'level1',
    width: 800,
    height: 400,
    tiles: [{ width: 256, scaleFactors: [1, 2] }],
  } as const;
  const fetch = vi.fn(async () => ({ ok: true, json: async () => info }));
  vi.stubGlobal('fetch', fetch);
  try {
    host.render(<ImageService id={info.id} />);
    await vi.waitFor(() => expect(host.object()).toMatchObject({ width: 800, height: 400 }));
    host.render(<ImageService service={{ ...info, tiles: [{ width: 256, scaleFactors: [1, 2] }] }} height={100} />);
    await vi.waitFor(() => expect(host.object()).toMatchObject({ width: 200, height: 100 }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(host.complete).toHaveBeenCalledTimes(2);
  } finally {
    await host.close();
  }
});

test.each([1, 4])('fallback preserves off-centre source pixels with a %sx reduction', async (factor) => {
  const host = scene();
  const images: Probe[] = [];
  class Probe {
    naturalWidth = 400;
    naturalHeight = 200;
    removeAttribute = vi.fn();
    onload?: () => void;
    onerror?: () => void;
    set src(_value: string) {
      images.push(this);
    }
  }
  vi.stubGlobal('Image', Probe);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: false, status: 503 }))
  );
  const crop = { x: 100, y: 20, width: 200, height: 100 };
  try {
    host.render(
      <ImageService
        id="https://example.org/service"
        fallback="/preview.jpg"
        fallbackSourceSize={{ width: 400 * factor, height: 200 * factor }}
        crop={crop}
      />
    );
    await vi.waitFor(() => expect(images).toHaveLength(1));
    images[0].onload!();
    await vi.waitFor(() => expect(host.object()).toMatchObject({ width: 200, height: 100 }));
    expect(host.object().layers[0]).toMatchObject({
      uri: '/preview.jpg',
      display: { width: 400, height: 200 },
      source: { x: 100 / factor, y: 20 / factor, width: 200 / factor, height: 100 / factor },
    });
  } finally {
    await host.close();
  }
});

test('ImageLayout aligns children with different frames and applies cover position', async () => {
  const host = scene();
  try {
    host.render(
      <ImageLayout direction="vertical" gap={10} align="end">
        <AtlasImage src="one" width={200} height={100} />
        <AtlasImage
          src="two"
          width={100}
          height={100}
          sourceWidth={400}
          sourceHeight={200}
          fit="cover"
          position="right"
        />
      </ImageLayout>
    );
    await vi.waitFor(() => expect(host.objects()).toHaveLength(2));
    const second = host.objects()[1]!;
    expect(Array.from(second.points)).toEqual([1, 100, 110, 200, 210]);
    expect(second.layers[0]).toMatchObject({ source: { x: 200, y: 0, width: 200, height: 200 } });
  } finally {
    await host.close();
  }
});

test('TileSet falls back to sizes beside a valid tiled scene while native loads stay strict', async () => {
  const host = scene();
  const size = { width: 800, height: 400 };
  const bad = {
    ...size,
    type: 'ImageService3',
    profile: 'level1',
    id: 'https://example.org/bad',
    tiles: [{ width: 256 }],
    sizes: [{ width: 200, height: 100 }],
  } as Service;
  const good = { ...bad, id: 'https://example.org/good', tiles: [{ width: 256, scaleFactors: [1, 2] }] };
  try {
    await expect(loadIIIFImageResource(bad)).rejects.toThrow(/scale factors/);
    host.render(
      <>
        <TileSet {...size} tiles={{ ...size, id: 'bad', imageService: bad }} />
        <TileSet {...size} tiles={{ ...size, id: 'good', imageService: good }} />
      </>
    );
    await vi.waitFor(() => expect(host.objects()).toHaveLength(2));
    const [fallback, tiled] = host.objects().map((o) => (o!.layers[0] as CompositeResource).allImages);
    expect(fallback).toHaveLength(1);
    expect(fallback[0].getImageUrl?.(0)).toBe('https://example.org/bad/full/200,100/0/default.jpg');
    expect(tiled).toHaveLength(2);
  } finally {
    await host.close();
  }
});
