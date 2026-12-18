/* @refresh skip */
import { createMapCamera, type MapCamera } from '../../maps/map-camera';
import { createCamera } from '../../../viewport-camera';
import { bounds as rectBounds, corners, inverse, mapPoint, identity } from '../../../core/container-geometry';
import { worldMatrix } from '../../../core/scene-bounds';
import { useRuntime } from '../hooks/use-runtime';
import React, { useImperativeHandle, useEffect, useMemo, useRef } from 'react';
import type { supportedEventAttributes } from '../../../events';
import { createFittedMapProjection, validateMapBounds } from '../../maps/projection';
import type { MapBounds } from '../../maps/types';
import { MapProjectionContext } from '../hooks/use-map-projection';

type MapObjectEvents = Partial<Record<(typeof supportedEventAttributes)[number], (e: any) => void>>;

export type MapObjectProps = {
  id?: string;
  cameraRef?: React.Ref<MapCamera>;
  bounds: MapBounds;
  x?: number;
  y?: number;
  width: number;
  height: number;
  preserveAspectRatio?: boolean;
  scale?: number;
  rotation?: number;
  /**
   * Called when the map can not be rendered (e.g. invalid bounds or size). The map renders
   * nothing in that case instead of throwing out of React's render.
   */
  onError?: (error: Error) => void;
  children?: React.ReactNode;
} & MapObjectEvents;

import type { WorldObject } from '../../../world-objects/world-object';

export const MapObject: React.FC<MapObjectProps> = ({
  bounds: boundsProp,
  cameraRef,
  width,
  height,
  preserveAspectRatio = true,
  onError,
  children,
  ...worldObjectProps
}) => {
  // Callers commonly pass inline bounds objects; key everything on the values.
  const { west, south, east, north } = boundsProp;
  const bounds = useMemo<MapBounds>(() => ({ west, south, east, north }), [west, south, east, north]);

  const object = useRef<WorldObject | null>(null);
  const { fitted, error } = useMemo(() => {
    try {
      validateMapBounds(bounds);
      if (![width, height].every((value) => Number.isFinite(value) && value > 0)) {
        throw new Error('Map width and height must be finite and greater than 0');
      }
      return { fitted: createFittedMapProjection({ bounds, width, height, preserveAspectRatio }), error: null };
    } catch (e) {
      return { fitted: null, error: e instanceof Error ? e : new Error(String(e)) };
    }
  }, [bounds, width, height, preserveAspectRatio]);

  useEffect(() => {
    if (error) {
      if (onError) {
        onError(error);
      } else {
        console.error(`[MapObject] ${error.message}`);
      }
    }
  }, [error, onError]);

  const runtime = useRuntime();
  const camera = useMemo(() => {
    if (!runtime || !fitted) return;
    const projection = fitted.projection;
    // Read the committed placement, including ancestor transforms, when the camera is used.
    const matrix = () => (object.current ? worldMatrix(object.current) : identity);
    return createMapCamera(createCamera(runtime), {
      ...projection,
      lngLatToWorld(lng, lat) {
        const local = projection.lngLatToWorld(lng, lat);
        const [x, y] = mapPoint(matrix(), local.x, local.y);
        return { x, y };
      },
      worldToLngLat(x, y) {
        return projection.worldToLngLat(...mapPoint(inverse(matrix()), x, y));
      },
      lngLatBoundsToWorldRect(input) {
        return rectBounds(corners(projection.lngLatBoundsToWorldRect(input), matrix()));
      },
    });
  }, [runtime, fitted, worldObjectProps.x, worldObjectProps.y, worldObjectProps.scale, worldObjectProps.rotation]);
  useImperativeHandle(camera ? cameraRef : undefined, () => camera!, [camera]);
  const contextValue = useMemo(
    () =>
      fitted
        ? {
            bounds,
            camera,
            width,
            height,
            scale: worldObjectProps.scale,
            object,
            mapRect: fitted.mapRect,
            projection: fitted.projection,
          }
        : null,
    [bounds, fitted, height, width, worldObjectProps.scale, camera]
  );

  if (!contextValue) {
    return null;
  }

  return React.createElement(
    MapProjectionContext.Provider,
    { value: contextValue },
    React.createElement('world-object', { width, height, ...worldObjectProps, ref: object }, children)
  );
};
