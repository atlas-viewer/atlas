import annotation from '../fixtures/allmaps-east-boston.json';
import type { GeoJSONLineString, MapGeoJSONFeatureCollection, WarpControlPoint } from '../../src/modules/maps';

export const frame = {
  width: 10000,
  height: 5600,
  bounds: { west: -71.084, south: 42.34, east: -70.93, north: 42.402 },
};
export const chart = {
  id: annotation.target.source.id,
  width: 6980,
  height: 5160,
  tiles: [{ width: 1024, height: 1024, scaleFactors: [1, 2, 4, 8, 16, 32, 64] }],
};
export const controlPoints: WarpControlPoint[] = annotation.body.features.map(({ properties, geometry }) => ({
  image: { x: properties.resourceCoords[0], y: properties.resourceCoords[1] },
  map: { lng: geometry.coordinates[0], lat: geometry.coordinates[1] },
}));
export const mask: [number, number][] = [
  [237, 275],
  [6752, 270],
  [6768, 4913],
  [231, 4916],
];

// Approximate paths traced from the printed sailing lines on the Winthrop sheet.
// These are historic illustrations, not present-day navigation data.
export const sailings: MapGeoJSONFeatureCollection<GeoJSONLineString> = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'Winthrop',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-71.049242, 42.353606],
          [-71.047721, 42.355023],
          [-71.045769, 42.356104],
          [-71.044166, 42.356502],
          [-71.041637, 42.356508],
          [-71.024517, 42.353876],
          [-71.017796, 42.354568],
          [-71.004829, 42.35889],
          [-70.998403, 42.360553],
          [-70.993588, 42.361314],
          [-70.988052, 42.362138],
          [-70.980359, 42.36265],
          [-70.978346, 42.363074],
          [-70.97729, 42.36375],
          [-70.974817, 42.368161],
          [-70.971861, 42.371076],
        ],
      },
    },
    {
      type: 'Feature',
      id: 'Cottage Park',
      geometry: {
        type: 'LineString',
        coordinates: [
          [-70.993588, 42.361314],
          [-70.992319, 42.362038],
          [-70.989727, 42.365138],
          [-70.987172, 42.36853],
        ],
      },
    },
  ],
};
export const stops = [
  { name: 'Boston', lng: -71.049242, lat: 42.353606 },
  { name: 'Cottage Park', lng: -70.987172, lat: 42.36853 },
  { name: 'Winthrop', lng: -70.971861, lat: 42.371076 },
];
export const landings: MapGeoJSONFeatureCollection = {
  type: 'FeatureCollection',
  features: stops.map(({ name, lng, lat }) => ({
    type: 'Feature',
    id: name,
    geometry: { type: 'Point', coordinates: [lng, lat] },
  })),
};
