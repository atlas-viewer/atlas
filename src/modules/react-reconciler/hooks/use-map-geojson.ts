import { useMemo } from 'react';
import type { MapGeoJSONInput } from '../../maps/types';
import { projectMapGeoJSON, type ProjectedMapGeoJSONItem } from '../../maps/project-geojson';
import { useMapProjection } from './use-map-projection';
export * from '../../maps/project-geojson';

export type MapGeoJSONProjector = {
  project: (input: MapGeoJSONInput | null | undefined) => ProjectedMapGeoJSONItem[];
};

export function useMapGeoJSON(): MapGeoJSONProjector {
  const projection = useMapProjection();

  return useMemo(
    () => ({
      project: (input: MapGeoJSONInput | null | undefined) => projectMapGeoJSON(input, projection),
    }),
    [projection]
  );
}
