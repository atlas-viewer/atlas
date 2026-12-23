import type { AtlasOptions, AtlasViewer } from '../../src/atlas';
import type { ImageService } from '@iiif/presentation-3';
import preview from './art/fuji-at-sea.jpg';

const item = 'fugakuhyakkeiv2kats';
export const service = `https://iiif.archive.org/image/iiif/3/${item}%2F${item}_jp2.zip%2F${item}_jp2%2F${item}_0010.jp2`;
export const manifest = `https://iiif.archive.org/iiif/${item}/manifest.json`;
export const record = 'https://archive.org/details/' + item;

/** The cloth behind the book, sampled from the edge of the photograph. */
export const cloth = '#2b292b';

export const fujiAtSea = {
  url: preview,
  title: 'Fuji at Sea',
  artist: 'Katsushika Hokusai',
  date: '1835',
  id: 'fuji-at-sea',
  width: 5946,
  height: 4824,
};

// Measured in the full-resolution IIIF image.
export const details = [
  {
    name: 'Spray and birds',
    note: 'The foam breaks into a flock in flight.',
    x: 1540,
    y: 980,
    width: 1260,
    height: 1100,
  },
  { name: 'Mount Fuji', note: 'Small and still behind the swell.', x: 640, y: 1990, width: 1420, height: 860 },
  { name: 'The crest', note: 'Every claw of foam is a carved line.', x: 3230, y: 870, width: 1790, height: 1720 },
  { name: 'The title', note: '海上の不二, printed beside the wave.', x: 4960, y: 830, width: 420, height: 400 },
];

// The preview matches scale factor 4. Coarser levels would only cover it with softer tiles while loading.
const levels: ImageService = {
  id: service,
  type: 'ImageService3',
  profile: 'level2',
  protocol: 'http://iiif.io/api/image',
  width: fujiAtSea.width,
  height: fujiAtSea.height,
  tiles: [{ width: 512, height: 512, scaleFactors: [1, 2, 4] }],
};

type OpenOptions = AtlasOptions & { signal: AbortSignal; onUnavailable: () => void };

/** Draw the small local preview straight away, then lay the IIIF tiles over it in the same coordinates. */
export function openFujiAtSea(
  atlas: (element: HTMLElement, options?: AtlasOptions) => AtlasViewer,
  element: HTMLElement,
  { signal, onUnavailable, ...options }: OpenOptions
) {
  const viewer = atlas(element, {
    ...options,
    rendererOptions: {
      onImageError: ({ willRetry }) => {
        if (!willRetry && !signal.aborted) onUnavailable();
      },
    },
  });
  viewer.addImage({ src: preview, width: fujiAtSea.width, height: fujiAtSea.height });
  viewer.addIIIF(levels, { signal }).catch((error) => {
    if (!signal.aborted) {
      console.warn(error);
      onUnavailable();
    }
  });
  return viewer;
}
