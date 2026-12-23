import type { ComparisonOptions } from '../comparison/comparison';
import type React from 'react';
import type { EventListenerProps } from '../shared/event-types';
import type { BoxStyle } from '../../objects/box';
import type { TextLabelObjectProps } from '../../objects/text-label';
import type { GeometryProps } from '../../objects/geometry';
import type { CompositeResourceProps } from '../../spacial-content/composite-resource';
import type { UpdateTextureFunction } from '../../spacial-content/image-texture';
import type { MapTilePyramidProps } from '../../spacial-content/map-tile-pyramid';
import type { WarpedImageProps } from '../../spacial-content/warped-image';
import type { WarpedMapResourceProps } from '../../spacial-content/warped-map-layer';
import type { MapBounds, MapTileSource } from '../maps/types';
import type { AtlasContainer, ContainerProps } from '../../world-objects/container';

type BaseElement = {
  id?: string;
  ref?: any;
  key?: string | number;
  priority?: boolean;
};

export type AllEvents = EventListenerProps;
type ContainerElement = Omit<BaseElement, 'ref'> &
  ContainerProps &
  AllEvents & { ref?: React.Ref<AtlasContainer>; children?: React.ReactNode };

type TiledImageElement = BaseElement & AllEvents & {
  uri: string;
  display: { width: number; height: number };
  tile: { width: number; height?: number };
  scaleFactor: number;
  crop?: import('../../types').Projection;
  format?: string;
  useFloorCalc?: boolean;
  version3?: boolean;
};

type ZoneVisibilityProps = {
  onZoneVisible?: () => void;
  onZoneHidden?: () => void;
  onZoneVisibilityChange?: (visible: boolean) => void;
};

interface AtlasIntrinsicElements {
  comparison: BaseElement & ComparisonOptions;
  container: ContainerElement;
  world: BaseElement & {
    width?: number;
    height?: number;
    children?: React.ReactNode;
  } & AllEvents;
  worldObject: BaseElement & {
    children?: React.ReactNode;
    height: number;
    scale?: number;
    width: number;
    x?: number;
    y?: number;
  } & AllEvents;
  ['world-object']: BaseElement & {
    children?: React.ReactNode;
    height: number;
    scale?: number;
    width: number;
    x?: number;
    y?: number;
    rotation?: number;
  } & AllEvents;
  zone: BaseElement & {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    margin?: number;
    children?: React.ReactNode;
  } & ZoneVisibilityProps;
  worldImage: BaseElement & {
    uri: string;
    target: any;
    display: any;
  } & AllEvents;
  ['world-image']: BaseElement & {
    source?: import('../../types').Projection;
    uri: string;
    target: any;
    display: any;
    crop?: any;
  } & AllEvents;
  texture: BaseElement & {
    getTexture: UpdateTextureFunction;
    target: any;
    display: any;
  } & AllEvents;
  compositeImage: BaseElement & {
    id?: string;
    width: number;
    height: number;
    children?: React.ReactNode;
  };
  'text-label': BaseElement & TextLabelObjectProps & AllEvents;
  shape: BaseElement & GeometryProps;
  ['composite-image']: BaseElement & {
    /** Initial layers for an already loaded resource. */
    images?: import('../../spacial-content/spacial-content').SpacialContent[];
    id?: string;
    width: number;
    height: number;
    children?: React.ReactNode;
    crop?: any;
    renderOptions?: CompositeResourceProps;
  } & AllEvents;
  tiledImage: TiledImageElement;
  'tiled-image': TiledImageElement;
  mapTiledImage: BaseElement & {
    bounds: MapBounds;
    worldWidth: number;
    worldHeight: number;
    zoom: number;
    tileSize?: number;
    scaleFactor?: number;
    tileSource?: MapTileSource;
    tileUrlTemplate?: string;
    subdomains?: string[];
    retina?: boolean;
    region?: MapBounds;
    maxTiles?: number;
  } & AllEvents;
  warpedImage: BaseElement & WarpedImageProps & { style?: { opacity?: number } } & AllEvents;
  ['warped-map-layer']: BaseElement & WarpedMapResourceProps & AllEvents;
  ['warped-image']: BaseElement & WarpedImageProps & { style?: { opacity?: number } } & AllEvents;
  mapTilePyramid: BaseElement & MapTilePyramidProps & AllEvents;
  ['map-tile-pyramid']: BaseElement & MapTilePyramidProps & AllEvents;
  ['map-tiled-image']: BaseElement & {
    bounds: MapBounds;
    worldWidth: number;
    worldHeight: number;
    zoom: number;
    tileSize?: number;
    scaleFactor?: number;
    tileSource?: MapTileSource;
    tileUrlTemplate?: string;
    subdomains?: string[];
    retina?: boolean;
    region?: MapBounds;
    maxTiles?: number;
  } & AllEvents;
  box: BaseElement & {
    interactive?: boolean;
    backgroundColor?: string;
    className?: string;
    border?: string;
    target?: { x?: number; y?: number; width: number; height: number };
    style?: BoxStyle;
    relativeSize?: boolean;
    relativeStyle?: boolean;
    html?: boolean;
  } & AllEvents;
  paragraph: BaseElement & {
    interactive?: boolean;
    id?: string;
    color?: string;
    textAlign?: string;
    lineHeight?: number;
    backgroundColor?: string;
    target?: { x: number; y: number; width: number; height: number };
    children?: string;
    paddingX?: number;
    paddingY?: number;
    fontSize?: number;
    fontFamily?: string;
  } & AllEvents;
}

declare global {
  namespace JSX {
    interface IntrinsicElements extends AtlasIntrinsicElements {}
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements extends AtlasIntrinsicElements {}
  }
}
