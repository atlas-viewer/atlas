import type { createPolygonEditor } from '../../src/polygon-editor';
import { compareImages } from '../../src/comparison';
import { AtlasContainer, atlas, SingleImage, World, type AtlasViewer, type AtlasOptions } from '../../src/standalone';

import { works, service, landmarks } from './collection';
import { fujiPoints, fujiRegion, pixelArea } from './fuji';
import type { Example } from './examples';
import { cloth, openFujiAtSea } from './fuji-at-sea';

export const paper = '#eceded';
export const landscapes = [works.park, works.venice].map((art, i) => ({
  art,
  x: i ? works.park.width + 60 : 0,
  y: (works.venice.height - art.height) / 2,
  width: art.width,
  height: art.height,
}));

export async function openScene(
  element: HTMLElement,
  story: Exclude<Example, { react: true }>,
  signal: AbortSignal,
  report: (message: string) => void
): Promise<
  AtlasViewer & {
    polygon?: ReturnType<typeof createPolygonEditor>;
    alignPrints?: (enabled: boolean) => void;
    tiltPanels?: (degrees: number) => void;
  }
> {
  const options: AtlasOptions = {
    label: story.art.title,
    background: paper,
    homePadding: 20,
    frameMode: 'demand',
    maxOverZoom: 5,
  };
  if (story.id === 'polygon') {
    const { createPolygonEditor } = await import('../../src/polygon-editor');
    const viewer = await atlas.image(element, story.art.url, {
      ...options,
      signal,
      initialView: { region: fujiRegion },
    });
    try {
      report(pixelArea(fujiPoints).toLocaleString() + ' px²');
      const polygon = createPolygonEditor(viewer, {
        shape: { id: 'fuji', open: false, points: structuredClone(fujiPoints) },
        onChange: ({ points, open }) =>
          report(
            !points.length
              ? ''
              : open
              ? points.length + (points.length === 1 ? ' point' : ' points')
              : pixelArea(points).toLocaleString() + ' px²'
          ),
      });
      return Object.assign(viewer, { polygon });
    } catch (error) {
      viewer.destroy();
      throw error;
    }
  }
  if (story.id === 'scroll') return atlas.image(element, story.art.url, { ...options, signal, interactive: false });
  if (story.id === 'overview') {
    return atlas.image(element, story.art.url, {
      ...options,
      signal,
      navigator: true,
      initialView: { zoom: 2.8, origin: { x: story.art.width * 0.35, y: story.art.height * 0.35 } },
    });
  }
  if (story.id === 'hokusai') {
    report('IIIF · 5,946 × 4,824');
    return openFujiAtSea(atlas, element, {
      ...options,
      signal,
      background: cloth,
      maxOverZoom: 3,
      onUnavailable: () => report('Preview only · service unavailable'),
    });
  }
  if (story.id === 'iiif') {
    const viewer = await atlas.iiif(element, service, {
      ...options,
      signal,
      timeout: 7000,
      fallback: story.art.url,
      rendererOptions: {
        onImageError: (e) => {
          if (!e.willRetry) report('Tile unavailable');
        },
      },
    });
    report(viewer.image.width === story.art.width ? 'Local preview · service unavailable' : 'IIIF · 7,609 × 9,304');
    return viewer;
  }
  if (story.id === 'frames') {
    const world = new World();
    const group = new AtlasContainer({ id: 'triptych', width: 2300, height: 1500, clip: true });
    const panels: AtlasContainer[] = [];
    group.batch(() => {
      for (let i = 0; i < 3; i++) {
        const panel = new AtlasContainer({
          id: 'panel-' + i,
          x: 158 + 685 * i,
          y: 175,
          width: 613,
          height: 1150,
          clip: true,
          transformOrigin: 'center',
          rotation: (i - 1) * 5,
        });
        panel.appendChild(
          new SingleImage({ id: 'view-' + i, uri: story.art.url, width: 1959, height: 1461, x: -653 * i, y: -155 })
        );
        panels.push(panel);
        group.appendChild(panel);
      }
    });
    world.appendChild(group);
    const viewer = atlas(element, { ...options, world });
    return Object.assign(viewer, {
      tiltPanels(degrees: number) {
        group.batch(() => {
          panels[0].update({ rotation: -degrees });
          panels[2].update({ rotation: degrees });
        });
      },
    });
  }
  if (story.id === 'compare') {
    const viewer = await compareImages(element, {
      ...options,
      signal,
      first: works.wave.url,
      second: works.print.url,
      registration: landmarks,
      dividerLabel: 'Compare impressions',
    });
    return Object.assign(viewer, {
      alignPrints(enabled: boolean) {
        viewer.comparison.setAlignment(enabled ? 'registered' : 'stretch');
      },
    });
  }
  if (story.id === 'collection') {
    const viewer = atlas(element, options);
    try {
      await viewer.addImages(
        landscapes.map(({ art }) => ({ src: art.url, width: art.width, height: art.height })),
        { gap: 60, align: 'center', signal }
      );
      return viewer;
    } catch (error) {
      viewer.destroy();
      throw error;
    }
  }
  if (story.id === 'density') {
    const viewer = await atlas.image(element, story.art.url, { ...options, signal });
    const start = performance.now();
    viewer.image.addBoxes(
      Array.from({ length: 10000 }, (_, index) => ({
        x: (index % 100) * 19 + 35,
        y: Math.floor(index / 100) * 13 + 20,
        width: 5,
        height: 5,
      })),
      { style: { backgroundColor: '#fff' } }
    );
    report('10,000 boxes built in ' + Math.round(performance.now() - start) + ' ms');
    return viewer;
  }
  return atlas.image(element, story.art.url, { ...options, signal });
}
