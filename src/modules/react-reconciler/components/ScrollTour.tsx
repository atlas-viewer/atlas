import React, { useState, useLayoutEffect, useRef } from 'react';
import { AtlasAuto } from './AtlasAuto';
import { createCamera } from '../../../viewport-camera';
import type { Runtime } from '../../../renderer/runtime';
import type { CameraStop, ScrollOptions } from '../../../camera-tour';
export { useTourState } from '../hooks/use-camera';

export type ScrollTourProps = React.ComponentProps<typeof AtlasAuto> &
  Pick<ScrollOptions, 'smoothing'> & {
    stops: readonly CameraStop[];
    label?: string;
  };

export function ScrollTour({
  stops,
  smoothing = 65,
  label = 'Scroll through regions',
  children,
  onCreated,
  ...props
}: ScrollTourProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [runtime, setRuntime] = useState<Runtime>();
  useLayoutEffect(() => {
    if (!runtime || runtime.isDisposed) return;
    const tour = createCamera(runtime).tour(stops);
    return tour.bindScroll(ref.current!, { smoothing });
  }, [runtime, stops, smoothing]);
  return (
    <div style={{ position: 'relative', width: props.width, height: props.height }}>
      <AtlasAuto
        {...props}
        width="100%"
        height="100%"
        onCreated={(ctx) => {
          setRuntime(ctx.runtime);
          return onCreated?.(ctx);
        }}
      >
        {children}
      </AtlasAuto>
      <div
        ref={ref}
        tabIndex={0}
        aria-label={label}
        style={{ position: 'absolute', inset: 0, overflowY: 'auto', zIndex: 11 }}
      >
        <div style={{ height: Math.max(2, stops.length) * 100 + '%' }} />
      </div>
    </div>
  );
}
