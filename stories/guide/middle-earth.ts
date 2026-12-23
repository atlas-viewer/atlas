// Coordinates are percentages of Tinland's extended map. Unlabelled points guide the path.
type Waypoint = [number, number] | [number, number, string, string];
const films: [string, Waypoint[]][] = [
  [
    'The Fellowship of the Ring',
    [
      [27.18, 23.44, 'Bag End', 'Gandalf sends Frodo east with the Ring. Sam joins him on the road out of the Shire.'],
      [27.4, 24.41],
      [29.8, 26.2],
      [30.5, 25.4],
      [32.37, 25.36, 'Bree', 'At the Prancing Pony the hobbits meet Strider. He guides them away from the road.'],
      [34, 24.7],
      [
        36.17,
        25.15,
        'Weathertop',
        'A Nazgûl wounds Frodo. Reaching the safety of Rivendell becomes a race against time.',
      ],
      [39.5, 25.6],
      [41.9, 26.3],
      [44.3, 25.5],
      [45.63, 24.13, 'Rivendell', 'Frodo volunteers to carry the Ring to Mordor. Eight companions join him.'],
      [44.4, 26.2],
      [43.8, 30.3],
      [45.2, 33.1],
      [43.2, 34.7],
      [
        43.75,
        35.77,
        'West-gate of Moria',
        'Snow turns the Fellowship back from the mountain pass. Their way now runs beneath the mountains.',
      ],
      [45.04, 34.72],
      [46.1, 35.3],
      [47.2, 37.2],
      [
        49.79,
        38.63,
        'Lothlórien',
        'After losing Gandalf in Moria, the company finds shelter with Galadriel. They depart by boat.',
      ],
      [51.2, 39.2],
      [52.3, 42],
      [51.7, 44.5],
      [53.6, 47.4],
      [54.1, 50.1],
      [53.7, 52.2],
      [54.96, 54.63],
      [
        55.1,
        56.88,
        'Amon Hen',
        'Frodo decides to cross the Anduin alone. Sam wades after him and they take the boat together.',
      ],
    ],
  ],
  [
    'The Two Towers',
    [
      [55.1, 56.88],
      [56.2, 56.1],
      [
        57.95,
        53.54,
        'Emyn Muil',
        'Lost among the rocky ridges, Frodo and Sam capture Gollum and enlist him as their guide.',
      ],
      [58.2, 54.7],
      [
        59.05,
        55.69,
        'Dead Marshes',
        'Gollum leads the hobbits along a narrow passage between pools haunted by the fallen.',
      ],
      [60.5, 55.9],
      [61.9, 57.23, 'The Black Gate', 'The entrance is guarded. Gollum offers another way into Mordor, farther south.'],
      [60.8, 58.2],
      [60.4, 60.8],
      [
        60.16,
        63.52,
        'Ithilien',
        'Faramir’s rangers take the travellers prisoner. The Ring is drawn into Gondor’s war.',
      ],
      [
        59.89,
        65.06,
        'Osgiliath',
        'In the film, Faramir takes the hobbits to the ruined city before letting them continue east.',
      ],
    ],
  ],
  [
    'The Return of the King',
    [
      [59.89, 65.06],
      [60.9, 64.3],
      [
        61.9,
        64.54,
        'Minas Morgul',
        'The travellers watch an army leave the city. Their route climbs the stairs above the valley.',
      ],
      [
        61.81,
        63.85,
        'Cirith Ungol',
        'After Shelob attacks, orcs take Frodo to the tower. Sam rescues him and returns the Ring.',
      ],
      [62.6, 62.7],
      [62.8, 60],
      [63.7, 59.7],
      [64.2, 60.5],
      [
        65.25,
        61.26,
        'Mount Doom',
        'At the edge of the fire, Frodo claims the Ring. Gollum seizes it and falls into the flames.',
      ],
      [63.1, 62.6],
      [60.7, 64.9],
      [
        58.56,
        65.57,
        'Minas Tirith',
        'Rescued by the Eagles, Frodo reunites with his friends and witnesses Aragorn’s coronation.',
      ],
      [54.3, 63.8],
      [50.5, 60.8],
      [45.2, 55.6],
      [41, 49.5],
      [39, 43.1],
      [37, 36],
      [34, 29],
      [32.37, 25.36],
      [29.8, 25.7],
      [27.16, 24.02, 'Hobbiton', 'The four hobbits come home. Frodo records their story, but his wounds remain.'],
      [24.5, 24.6],
      [21.3, 25.4],
      [18.83, 24.49, 'Grey Havens', 'Frodo says farewell to Sam, Merry and Pippin before sailing west with Bilbo.'],
    ],
  ],
];
export const source = 'https://github.com/Jean-Tinland/middle-earth/tree/10ae96c42d903d0fb7e893d410d2588e8da1b606';
const width = 22800,
  height = 15600;
const label = (text: string) => ({ en: [text] });
export function middleEarth(base: string) {
  const image = base + '/image',
    canvas = base + '/canvas/map';
  const info = {
    '@context': 'http://iiif.io/api/image/3/context.json',
    id: image,
    type: 'ImageService3',
    protocol: 'http://iiif.io/api/image',
    profile: 'level0',
    width,
    height,
    tiles: [{ width: 1024, scaleFactors: [1, 2, 4, 8, 16, 32] }],
  };
  const pages = films.map(([film, points], i) => {
    const id = base + '/page/' + (i + 1);
    const coords = points.map(([x, y]) => [Math.round((x * width) / 100), Math.round((y * height) / 100)]);
    const notes = points.flatMap((point, j) => {
      if (point.length === 2) return [];
      const [x, y] = coords[j];
      return [
        {
          id: id + '/note/' + j,
          type: 'Annotation',
          motivation: 'commenting',
          label: label(point[2]),
          body: { type: 'TextualBody', format: 'text/plain', language: 'en', value: point[3] },
          target: canvas + '#xywh=' + [x - 60, y - 60, 120, 120].join(','),
        },
      ];
    });
    const path = {
      id: id + '/route',
      type: 'Annotation',
      motivation: 'highlighting',
      label: label(film),
      target: {
        type: 'SpecificResource',
        source: canvas,
        selector: {
          type: 'SvgSelector',
          value: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><polyline fill="none" stroke="#982e14" stroke-width="12" points="${coords
            .map((p) => p.join(','))
            .join(' ')}"/></svg>`,
        },
      },
    };
    return { id, type: 'AnnotationPage', label: label(film), items: [path, ...notes] };
  });
  const manifest = {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: base + '/manifest.json',
    type: 'Manifest',
    label: label('Frodo’s journey through Middle-earth'),
    summary: label(
      'An approximate reconstruction of the film trilogy. Lines connect narrative stops, including the return west.'
    ),
    requiredStatement: {
      label: label('Map'),
      value: label('Jean Tinland · Middle-earth interactive map · GPL-3.0 · Compass adapted from Freepik'),
    },
    homepage: [{ id: source, type: 'Text', label: label('Map source and credits'), format: 'text/html' }],
    items: [
      {
        id: canvas,
        type: 'Canvas',
        width,
        height,
        items: [
          {
            id: base + '/page/painting',
            type: 'AnnotationPage',
            items: [
              {
                id: base + '/painting',
                type: 'Annotation',
                motivation: 'painting',
                target: canvas,
                body: {
                  id: image + '/full/max/0/default.jpg',
                  type: 'Image',
                  format: 'image/jpeg',
                  width,
                  height,
                  service: [{ id: image, type: info.type, profile: info.profile }],
                },
              },
            ],
          },
        ],
        annotations: pages,
      },
    ],
    structures: pages.map((page, i) => ({
      id: base + '/film/' + (i + 1),
      type: 'Range',
      label: page.label,
      items: page.items.flatMap((a) => (typeof a.target === 'string' ? [{ id: a.target, type: 'Canvas' }] : [])),
    })),
  };
  return { info, manifest };
}
