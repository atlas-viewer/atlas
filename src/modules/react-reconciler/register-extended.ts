import { MapTilePyramid } from '../../spacial-content/map-tile-pyramid';
import { MapTiledImage } from '../../spacial-content/map-tiled-image';
import { WarpedImage } from '../../spacial-content/warped-image';
import { WarpedMapResource } from '../../spacial-content/warped-map-layer';
import { ComparisonHostInstance } from './comparison-host';
import { registerAtlasElement } from './reconciler';

let registered = false;

export function registerExtendedAtlasElements() {
  if (registered) return;
  registered = true;

  registerAtlasElement('comparison', (props, runtime) => new ComparisonHostInstance(runtime, props));
  registerAtlasElement(
    'mapTiledImage',
    (props) =>
      new MapTiledImage({
        id: props.id,
        bounds: props.bounds,
        worldWidth: props.worldWidth,
        worldHeight: props.worldHeight,
        zoom: props.zoom,
        tileSize: props.tileSize,
        scaleFactor: props.scaleFactor,
        tileSource: props.tileSource,
        tileUrlTemplate: props.tileUrlTemplate,
        subdomains: props.subdomains,
        retina: props.retina,
        region: props.region,
        maxTiles: props.maxTiles,
      })
  );
  registerAtlasElement(
    'map-tiled-image',
    (props) =>
      new MapTiledImage({
        id: props.id,
        bounds: props.bounds,
        worldWidth: props.worldWidth,
        worldHeight: props.worldHeight,
        zoom: props.zoom,
        tileSize: props.tileSize,
        scaleFactor: props.scaleFactor,
        tileSource: props.tileSource,
        tileUrlTemplate: props.tileUrlTemplate,
        subdomains: props.subdomains,
        retina: props.retina,
        region: props.region,
        maxTiles: props.maxTiles,
      })
  );
  registerAtlasElement('mapTilePyramid', (props) => new MapTilePyramid(props));
  registerAtlasElement('map-tile-pyramid', (props) => new MapTilePyramid(props));
  registerAtlasElement('warpedImage', (props) => new WarpedImage(props));
  registerAtlasElement('warped-image', (props) => new WarpedImage(props));
  registerAtlasElement('warped-map-layer', (props) => new WarpedMapResource(props));
}

registerExtendedAtlasElements();
