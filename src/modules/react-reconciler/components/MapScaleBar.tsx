import React, { useContext, useId, useLayoutEffect, useRef } from 'react';
import { formatMapDistance, type MapCamera } from '../../maps/map-camera';
import { MapProjectionContext } from '../hooks/use-map-projection';
import { OverlayContentContext } from './AtlasContext';

export type MapScaleBarProps = {
  camera?: MapCamera;
  maxWidth?: number;
  className?: string;
  style?: React.CSSProperties;
};

/** Use inside MapObject, or pass a map camera when rendering as ordinary HTML. */
export function MapScaleBar(props: MapScaleBarProps) {
  const context = useContext(MapProjectionContext);
  const camera = props.camera ?? context?.camera;
  const publish = useContext(OverlayContentContext);
  const id = useId();
  useLayoutEffect(() => {
    if (publish && camera) publish(id, <Scale {...props} camera={camera} />);
  }, [publish, id, camera, props]);
  useLayoutEffect(() => () => publish?.(id), [publish, id]);
  return !publish && !context && camera ? <Scale {...props} camera={camera} /> : null;
}

function Scale({ camera, maxWidth = 100, className, style }: MapScaleBarProps & { camera: MapCamera }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!;
    function draw() {
      const scale = camera.scaleBar(maxWidth);
      node.hidden = !scale;
      if (!scale) return;
      node.style.width = scale.width + 'px';
      const label = formatMapDistance(scale.metres);
      if (node.textContent !== label) node.textContent = label;
    }
    draw();
    return camera.subscribe(draw);
  }, [camera, maxWidth]);
  return (
    <div
      ref={ref}
      className={className}
      data-atlas-map-scale=""
      style={{
        position: 'absolute',
        bottom: 10,
        left: 10,
        pointerEvents: 'none',
        boxSizing: 'border-box',
        border: '2px solid currentColor',
        borderTop: 'none',
        background: 'rgba(255,255,255,.8)',
        color: '#222',
        font: '11px/1.5 system-ui,sans-serif',
        textAlign: 'center',
        whiteSpace: 'nowrap',
        ...style,
      }}
    />
  );
}
