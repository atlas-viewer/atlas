import { describe, expect, test } from 'vitest';
import { existsSync } from 'node:fs';
import { middleEarth } from './middle-earth';
import { readJourney } from './journey-track';
import { loadIIIFImageResource } from '../../src/iiif';
import { CompositeResource } from '../../src/spacial-content/composite-resource';

const base = 'https://example.org/gallery/middle-earth';
const { manifest, info } = middleEarth(base);
describe('Middle-earth', () => {
  test('every URL Atlas requests has a corresponding static level 0 tile', async () => {
    const { content } = await loadIIIFImageResource(info as any);
    expect(content).toBeInstanceOf(CompositeResource);
    const urls = new Set<string>();
    for (const layer of (content as CompositeResource).allImages) {
      if (!('columns' in layer && 'rows' in layer)) throw Error('Expected tiles');
      for (let i = 0; i < Number(layer.columns) * Number(layer.rows); i++) {
        const url = layer.getImageUrl!(i);
        expect(url.startsWith(base + '/image/')).toBe(true);
        expect(existsSync('public/middle-earth' + url.slice(base.length)), url).toBe(true);
        urls.add(url);
      }
    }
    expect(urls.size).toBe(497);
  });
  test('the three paths meet, and every range target resolves to a place on its path', () => {
    const { films, points, stops } = readJourney(JSON.parse(JSON.stringify(manifest)));
    expect(films).toHaveLength(3);
    expect(stops.map((s) => s.name)).toEqual([
      'Bag End',
      'Bree',
      'Weathertop',
      'Rivendell',
      'West-gate of Moria',
      'Lothlórien',
      'Amon Hen',
      'Emyn Muil',
      'Dead Marshes',
      'The Black Gate',
      'Ithilien',
      'Osgiliath',
      'Minas Morgul',
      'Cirith Ungol',
      'Mount Doom',
      'Minas Tirith',
      'Hobbiton',
      'Grey Havens',
    ]);
    for (const [i, film] of films.entries()) {
      expect(stops.filter((s) => s.film === i)).toHaveLength(manifest.structures[i].items.length);
      if (i) {
        const prev = points[film.start - 1];
        expect(points[film.start]).toMatchObject({ x: prev.x, y: prev.y });
      }
    }
  });
});
