import type { Example } from './examples';
import { works, service as portrait } from './collection';
import { chart } from './harbor';
import { fujiAtSea, manifest, record, service } from './fuji-at-sea';

type Credit = { title: string; byline: string; rights?: string; links: { label: string; href: string }[] };

export const met = (id: number | string) => 'https://www.metmuseum.org/art/collection/search/' + id;

export const fujiCredit: Credit = {
  title: fujiAtSea.title,
  byline: 'Katsushika Hokusai, One Hundred Views of Mount Fuji, vol. 2, 1835',
  rights: 'Smithsonian Libraries, via Internet Archive. Public domain.',
  links: [
    { label: 'Source', href: record },
    { label: 'IIIF manifest', href: manifest },
    { label: 'Image API', href: service + '/info.json' },
  ],
};

/** Credit line and source links for the artwork in an example. */
export function creditFor({ id, group, art }: Example): Credit {
  const byline = art.artist + ', ' + art.date;
  if (id === 'hokusai') return fujiCredit;
  if (id === 'iiif') {
    return {
      title: art.title,
      byline,
      rights: 'Harvard Art Museums',
      links: [
        { label: 'Source', href: 'https://harvardartmuseums.org/collections/object/299843' },
        { label: 'Image API', href: portrait + '/info.json' },
      ],
    };
  }
  if (id === 'middle-earth' || id === 'frodo') {
    return {
      title: art.title,
      byline,
      links: [
        { label: 'IIIF manifest', href: './middle-earth/manifest.json' },
        { label: 'Image API', href: './middle-earth/image/info.json' },
        { label: 'Credits', href: './middle-earth/credits.html' },
      ],
    };
  }
  if (group === 'Maps') {
    return {
      title: art.title,
      byline: art.date,
      rights: 'Digital Commonwealth. Georeferenced with Allmaps.',
      links: [
        { label: 'Allmaps', href: 'https://annotations.allmaps.org/maps/a9458d2f895dcdfb' },
        { label: 'Image API', href: chart.id + '/info.json' },
      ],
    };
  }
  const rights = 'The Metropolitan Museum of Art. Public domain.';
  if (id === 'collection') {
    return {
      title: 'La Grande Jatte and Venice',
      byline: 'Georges Seurat, 1884, and J. M. W. Turner, ca. 1835',
      rights,
      links: [
        { label: 'Seurat', href: met(works.park.id) },
        { label: 'Turner', href: met(works.venice.id) },
      ],
    };
  }
  if (id === 'compare') {
    return {
      title: art.title,
      byline: byline + '. Two impressions',
      rights,
      links: [
        { label: 'JP1847', href: met(works.wave.id) },
        { label: 'JP2569', href: met(works.print.id) },
      ],
    };
  }
  return { title: art.title, byline, rights, links: [{ label: 'Source', href: met(art.id) }] };
}
