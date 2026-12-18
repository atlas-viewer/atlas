import { Box, type BoxStyle } from '../../objects/box';
import { Geometry, type GeometryStyle } from '../../objects/geometry';
import type { Runtime } from '../../renderer/runtime';
import type { WorldObject } from '../../world-objects/world-object';
import type { MapGeoJSONFeature, MapGeoJSONInput, MapProjection, WorldRect } from './types';
import { projectMapGeoJSON } from './project-geojson';

type FeatureStyle<T> = T | ((feature: MapGeoJSONFeature | undefined) => T);
export type GeoJSONLayerOptions = {
  id?: string;
  visible?: boolean;
  markerSize?: number;
  markerSizeUnit?: 'world' | 'screen';
  strokeWidthUnit?: 'world' | 'screen';
  markerStyle?: FeatureStyle<BoxStyle>;
  lineStyle?: FeatureStyle<GeometryStyle>;
  polygonStyle?: FeatureStyle<GeometryStyle>;
  onFeatureClick?: (feature: MapGeoJSONFeature | undefined, event: PointerEvent) => void;
};

export function populateGeoJSON(
  runtime: Runtime,
  object: WorldObject,
  projection: MapProjection,
  target: WorldRect,
  data: MapGeoJSONInput,
  options: GeoJSONLayerOptions
) {
  const size = options.markerSize ?? 8;
  if (!Number.isFinite(size) || size <= 0) throw new RangeError('Marker size must be positive and finite');
  const markers: ((size: number) => void)[] = [];
  const screen = options.markerSizeUnit !== 'world';
  let scale = runtime.getScaleFactor();
  const nodes = projectMapGeoJSON(data, projection).map((item) => {
    const interactive = !!options.onFeatureClick;
    let node: Box | Geometry;
    if (item.kind === 'point') {
      const box = new Box();
      const source = options.markerStyle;
      const style = {
        ...((typeof source === 'function' ? source(item.feature) : source) ?? {
          backgroundColor: '#dc2626',
          border: '1px solid white',
        }),
      };
      const resize = (width: number) =>
        box.applyProps({
          id: item.key,
          interactive,
          relativeStyle: screen,
          style,
          target: { x: item.x - width / 2, y: item.y - width / 2, width, height: width },
        });
      resize(screen ? size / scale : size);
      if (screen) markers.push(resize);
      node = box;
    } else {
      const shape = new Geometry();
      const source = item.open ? options.lineStyle : options.polygonStyle;
      shape.applyProps({
        id: item.key,
        interactive,
        relativeStyle: options.strokeWidthUnit !== 'world',
        target,
        open: item.open,
        points: item.points,
        holes: item.holes,
        style: {
          ...((typeof source === 'function' ? source(item.feature) : source) ?? {
            backgroundColor: item.open ? undefined : 'rgba(37,99,235,.25)',
            borderColor: '#1d4ed8',
            borderWidth: '2',
            borderStyle: 'solid',
          }),
        },
      });
      node = shape;
    }
    if (options.onFeatureClick)
      node.addEventListener('click', (event) => options.onFeatureClick?.(item.feature, event));
    return node;
  });
  object.addLayers(nodes);
  if (!markers.length) return;
  // Update before selection so animated zoom and hit testing see the same marker bounds.
  return runtime.registerHook('useBeforeFrame', () => {
    const next = runtime.getScaleFactor();
    if (next === scale) return;
    scale = next;
    for (const resize of markers) resize(size / scale);
  });
}
