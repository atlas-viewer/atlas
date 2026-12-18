import { Dial } from './Controls';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AtlasAuto } from '../../src/modules/react-reconciler/components/AtlasAuto';
import { MapAttribution } from '../../src/modules/react-reconciler/components/MapAttribution';
import { MapObject } from '../../src/modules/react-reconciler/components/MapObject';
import { MapTileLayer } from '../../src/modules/react-reconciler/components/MapTileLayer';
import { MapWarpedImage } from '../../src/modules/react-reconciler/components/MapWarpedImage';
import { MapGeoJSON } from '../../src/modules/react-reconciler/components/MapGeoJSON';
import { MapScaleBar } from '../../src/modules/react-reconciler/components/MapScaleBar';
import { Marker } from '../../src/modules/react-reconciler/components/Marker';
import { useTourState } from '../../src/modules/react-reconciler/components/ScrollTour';
import type { MapCamera } from '../../src/modules/maps';
import type { Preset } from '../../src/modules/react-reconciler/presets/_types';
import { chart, controlPoints, mask, frame, landings, sailings, stops } from './harbor';
import sheet from './art/winthrop.jpg';

const options = { frameMode: 'demand' as const, maxOverZoom: 2 };
const tileOptions = { prefetchRadius: 0, renderSmallestFallback: false };
const preview = { uri: sheet, width: chart.width, height: chart.height, pixelWidth: 1600, pixelHeight: 1183 };

export default function MapScene({
  historic,
  controls,
  onCreated,
}: {
  historic: boolean;
  controls: HTMLElement;
  onCreated: (preset: Preset) => void;
}) {
  const [opacity, setOpacity] = useState(90);
  const [showRoutes, setShowRoutes] = useState(true);
  const [lowRes, setLowRes] = useState(false);
  const [missingTiles, setMissingTiles] = useState(false);
  const [map, setMap] = useState<MapCamera | null>(null);
  const route = useMemo(
    () => (!historic && map ? map.route(sailings.features[0].geometry, { spanMetres: 2100 }) : undefined),
    [historic, map]
  );
  useEffect(() => () => route?.pause(), [route]);
  const status = useTourState(route, ({ playing, progress }) =>
    playing ? 'playing' : progress > 0 && progress < 1 ? 'paused' : 'idle'
  );
  const toggleRoute = () => {
    if (status === 'playing') route?.pause();
    else void route?.play({ duration: 14500, approach: 1100 });
  };
  const visit = useCallback(
    (name: unknown) => {
      const stop = stops.find((stop) => stop.name === name);
      if (!stop || !map) return;
      map.focus(stop, { spanMetres: 1700, duration: 950 });
    },
    [map]
  );
  return (
    <>
      <AtlasAuto
        width="100%"
        height="100%"
        background="#e9eeeb"
        homeCover
        runtimeOptions={options}
        onCreated={onCreated}
        onImageError={(event) => {
          if (event.willRetry) return;
          if (event.imageUrl?.startsWith(chart.id)) setLowRes(true);
          else if (event.imageUrl?.includes('tile.openstreetmap.org')) setMissingTiles(true);
        }}
        htmlChildren={
          <>
            <MapAttribution />
            {(lowRes || missingTiles) && (
              <div className="map-notice" role="status">
                {missingTiles ? 'Some street tiles are unavailable' : 'Showing a lower resolution sheet'}
              </div>
            )}
          </>
        }
      >
        <world>
          <MapObject {...frame} id="harbor" cameraRef={setMap}>
            <MapScaleBar maxWidth={96} />
            <MapTileLayer minZoom={10} maxZoom={18} renderOptions={tileOptions} />
            {historic ? (
              <MapWarpedImage
                {...(lowRes ? preview : { service: chart })}
                controlPoints={controlPoints}
                resourceMask={mask}
                opacity={opacity / 100}
              />
            ) : (
              <>
                {showRoutes && (
                  <MapGeoJSON
                    data={sailings}
                    strokeWidthUnit="screen"
                    lineStyle={{ borderColor: '#a33820', borderWidth: '4', borderStyle: 'solid' }}
                    onFeatureClick={(feature, event) => {
                      event.stopPropagation();
                      visit(feature?.id);
                    }}
                  />
                )}
                <MapGeoJSON
                  data={landings}
                  markerSize={15}
                  markerSizeUnit="screen"
                  markerStyle={{ backgroundColor: '#a33820', border: '2px solid white' }}
                  onFeatureClick={(feature, event) => {
                    event.stopPropagation();
                    visit(feature?.id);
                  }}
                />
              </>
            )}
          </MapObject>
          {route && status !== 'idle' && (
            <Marker tour={route}>
              <div className="route-pin" aria-hidden="true" />
            </Marker>
          )}
        </world>
      </AtlasAuto>
      {createPortal(
        historic ? (
          <Dial label="Historic sheet" min={0} max={100} value={opacity} unit="%" onChange={setOpacity} />
        ) : (
          <div className="route-tools">
            <button className="play" disabled={!route} onClick={toggleRoute}>
              <span aria-hidden="true">{status === 'playing' ? 'Ⅱ' : '▶'}</span>
              {status === 'playing' ? 'Pause' : status === 'paused' ? 'Resume' : 'Play route'}
            </button>
            <label className="alignment">
              <input type="checkbox" checked={showRoutes} onChange={(e) => setShowRoutes(e.currentTarget.checked)} />
              Show lines
            </label>
            <div className="choices">
              {stops.map((stop) => (
                <button key={stop.name} onClick={() => visit(stop.name)}>
                  {stop.name}
                </button>
              ))}
            </div>
          </div>
        ),
        controls
      )}
    </>
  );
}
