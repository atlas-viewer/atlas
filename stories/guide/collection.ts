import wave from './art/met45434.jpg';
import print from './art/met39799.jpg';
import venice from './art/met437853.jpg';
import seurat from './art/met437658.jpg';
import david from './art/met436105.jpg';
import portrait from './art/portrait.jpg';

export const works = {
  wave: {
    url: wave,
    title: 'Under the Wave off Kanagawa',
    artist: 'Katsushika Hokusai',
    date: 'ca. 1830–32',
    id: 45434,
    width: 3859,
    height: 2594,
  },
  print: {
    url: print,
    title: 'Under the Wave off Kanagawa',
    artist: 'Katsushika Hokusai',
    date: 'ca. 1830–32',
    id: 39799,
    width: 3867,
    height: 2644,
  },
  venice: {
    url: venice,
    title: 'Venice, from the Porch of Madonna della Salute',
    artist: 'J. M. W. Turner',
    date: 'ca. 1835',
    id: 437853,
    width: 1959,
    height: 1461,
  },
  park: {
    url: seurat,
    title: 'Study for “A Sunday on La Grande Jatte”',
    artist: 'Georges Seurat',
    date: '1884',
    id: 437658,
    width: 1959,
    height: 1332,
  },
  socrates: {
    url: david,
    title: 'The Death of Socrates',
    artist: 'Jacques Louis David',
    date: '1787',
    id: 436105,
    width: 4000,
    height: 2663,
  },
  portrait: {
    url: portrait,
    title: 'Self-Portrait Dedicated to Paul Gauguin',
    artist: 'Vincent van Gogh',
    date: '1888',
    id: 299843,
    width: 952,
    height: 1163,
  },
};
export type Work = typeof works.wave;
export const service = 'https://mps.lib.harvard.edu/assets/images/drs:1503376684';
export const stops = [
  { name: 'The cup', x: 1640, y: 935, width: 790, height: 526 },
  { name: 'Socrates', x: 2270, y: 800, width: 1100, height: 840 },
  { name: 'Plato', x: 820, y: 1180, width: 820, height: 970 },
];

// Matched features from the Met's full-resolution JP2569 and JP1847 scans.
// Keep these in native image pixels so zoom and viewport size do not affect the fit.
export const landmarks = [
  [323.1, 387.4, 291.6, 353.2],
  [1438.6, 385.9, 1424.2, 352.6],
  [2171.7, 707.9, 2169.6, 676],
  [3798.3, 1297.5, 3825.7, 1268.3],
  [456.5, 1300.1, 429.1, 1281.3],
  [1439.4, 1287.7, 1426.4, 1266],
  [2168.6, 1145, 2168.6, 1119.1],
  [3441.5, 1433.1, 3461.2, 1407.2],
  [447.9, 2163.8, 420, 2157.9],
  [1433.9, 2188.1, 1423.4, 2179.7],
  [2314.3, 2073.2, 2320.6, 2063.7],
  [3270.9, 2149, 3299.4, 2130.8],
].map(([x, y, u, v]) => ({ source: [x, y] as const, target: [u, v] as const }));
