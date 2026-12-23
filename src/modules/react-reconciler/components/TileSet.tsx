import { planTileSetLevels } from '../../iiif/image-levels';
import React, { ReactNode, useMemo } from 'react';
import { GetTile } from '../../iiif/shared';
import { CompositeResourceProps } from '../../../spacial-content';

export const TileSet: React.FC<{
  tiles: GetTile;
  x?: number;
  y?: number;
  width: number;
  height: number;
  rotation?: number;
  crop?: any;
  children?: ReactNode;
  enableThumbnail?: boolean;
  enableSizes?: boolean;
  onClick?: (e: any) => void;
  renderOptions?: CompositeResourceProps;
}> = (props) => {
  const scale = props.width / (props.crop?.width || props.tiles.width);
  const { tiles, sizes, base, version3, fallback } = useMemo(
    () => planTileSetLevels(props.tiles.imageService, { includeSizes: props.enableSizes }),
    [props.tiles.imageService, props.enableSizes]
  );
  const dimensions = { width: props.tiles.width, height: props.tiles.height };
  return (
    <world-object
      rotation={props.rotation}
      key={props.tiles.imageService.id}
      scale={scale}
      height={props.crop?.height || props.tiles.height}
      width={props.crop?.width || props.tiles.width}
      x={props.x}
      y={props.y}
      onClick={props.onClick}
    >
      <composite-image
        key={props.tiles.imageService.id}
        id={props.tiles.imageService.id}
        width={props.crop?.width || props.tiles.width}
        height={props.crop?.height || props.tiles.height}
        crop={props.crop}
        renderOptions={props.renderOptions}
      >
        {props.enableThumbnail && props.tiles.thumbnail ? (
          <world-image
            priority
            uri={props.tiles.thumbnail.id}
            target={{ width: props.tiles.width, height: props.tiles.height }}
            display={{ width: props.tiles.thumbnail.width, height: props.tiles.thumbnail.height }}
            crop={props.crop}
          />
        ) : null}
        {sizes.map(({ display, uri }) => (
          <world-image key={uri} uri={uri} target={dimensions} display={display} crop={props.crop} />
        ))}
        {fallback && <world-image uri={fallback} target={dimensions} display={dimensions} crop={props.crop} />}
        {tiles.map(({ tile, factor }) => (
          <tiled-image
            key={`${base}-tile-${factor}-${tile.width}x${tile.height || tile.width}`}
            uri={base}
            display={dimensions}
            tile={tile}
            scaleFactor={factor}
            crop={props.crop}
            version3={version3}
          />
        ))}
      </composite-image>
    </world-object>
  );
};
