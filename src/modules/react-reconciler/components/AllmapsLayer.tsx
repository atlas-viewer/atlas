import React from 'react';
import type { LoadedAllmaps } from '../../../allmaps';
import { MapWarpedImage, type MapWarpedImageProps } from './MapWarpedImage';

export type AllmapsLayerProps = Pick<MapWarpedImageProps, 'opacity' | 'resolution' | 'renderOptions' | 'onError'> & {
  data?: LoadedAllmaps;
};

/** Draw georeferenced sheets in the surrounding MapObject's projection. */
export function AllmapsLayer({ data, ...props }: AllmapsLayerProps) {
  return (
    <>
      {data?.maps.map(({ id, service, transformer, mask }, index) => (
        <MapWarpedImage
          {...props}
          key={id + '-' + index}
          id={id}
          service={service}
          transformer={transformer}
          resourceMask={mask.length ? mask : undefined}
        />
      ))}
    </>
  );
}
