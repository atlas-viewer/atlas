import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { createPath, type AtlasPath, type PathPoint } from '../../../paths';
import type { Runtime } from '../../../renderer/runtime';
import { useWorldOverlay } from './use-world-overlay';

export type PathProps = ({ path: AtlasPath; points?: never } | { points: readonly PathPoint[]; path?: never }) & {
  stroke?: string;
  /** Width and dash lengths are in CSS pixels, independent of zoom. */
  strokeWidth?: number;
  dash?: readonly number[];
  /** Fraction of the distance to draw, from 0 to 1. */
  progress?: number;
  className?: string;
};

/** Draw a polyline in Atlas world coordinates, above any renderer. */
export function Path(props: PathProps) {
  useWorldOverlay<PathProps>(PathView, props);
  return null;
}

function PathView({
  runtime,
  path,
  points,
  stroke = 'currentColor',
  strokeWidth = 2,
  dash,
  progress = 1,
  className,
}: PathProps & { runtime: Runtime }) {
  const line = useRef<SVGPolylineElement>(null);
  const geometry = useMemo(() => path ?? createPath(points), [path, points]);
  const coords = useMemo(
    () =>
      geometry
        .pointsTo(progress)
        .map((p) => p.x + ',' + p.y)
        .join(' '),
    [geometry, progress]
  );
  useLayoutEffect(() => {
    function draw() {
      // A wide basis avoids losing precision when a deep zoom puts the origin far offscreen.
      const span = 65536;
      const origin = runtime.worldToViewer(0, 0, 0, 0);
      const x = runtime.worldToViewer(span, 0, 0, 0);
      const y = runtime.worldToViewer(0, span, 0, 0);
      const matrix = [
        (x.x - origin.x) / span,
        (x.y - origin.y) / span,
        (y.x - origin.x) / span,
        (y.y - origin.y) / span,
        origin.x,
        origin.y,
      ];
      line.current!.setAttribute('transform', 'matrix(' + matrix.join(' ') + ')');
    }
    draw();
    return runtime.addViewportChangeListener(draw);
  }, [runtime]);
  return (
    <svg
      className={className ?? 'atlas-path'}
      aria-hidden="true"
      width="100%"
      height="100%"
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}
    >
      <polyline
        ref={line}
        points={coords}
        fill="none"
        stroke={progress <= 0 ? 'none' : stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dash?.join(' ')}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
