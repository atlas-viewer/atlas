import React, { useLayoutEffect, useRef } from 'react';
import type { CameraTour } from '../../../camera-tour';
import type { PathPoint } from '../../../paths';
import type { Runtime } from '../../../renderer/runtime';
import { useWorldOverlay } from './use-world-overlay';

const anchors = {
  center: '-50%, -50%',
  top: '-50%, 0%',
  bottom: '-50%, -100%',
  left: '0%, -50%',
  right: '-100%, -50%',
};

export type MarkerProps = (
  | { point: PathPoint; tour?: never }
  | { tour: Pick<CameraTour, 'read' | 'subscribe'>; point?: never }
) & {
  children: React.ReactNode;
  /** Edge of the marker to pin to the point. Defaults to the center. */
  anchor?: keyof typeof anchors;
  /** Horizontal and vertical displacement in CSS pixels. */
  offset?: readonly [number, number];
  interactive?: boolean;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
};

/** Pin fixed-size HTML to a world point or follow a camera tour's position. */
export function Marker(props: MarkerProps) {
  useWorldOverlay<MarkerProps>(MarkerView, props);
  return null;
}

function MarkerView({
  runtime,
  point,
  tour,
  anchor = 'center',
  offset = [0, 0],
  onClick,
  interactive = !!onClick,
  className,
  children,
}: MarkerProps & { runtime: Runtime }) {
  const node = useRef<HTMLDivElement>(null);
  const [dx, dy] = offset;
  useLayoutEffect(() => {
    const element = node.current!;
    function draw() {
      const position = tour ? tour.read().position : point;
      element.hidden = !position;
      if (!position) return;
      const { x, y } = runtime.worldToViewer(position.x, position.y, 0, 0);
      element.style.transform = `translate3d(${x + dx}px, ${y + dy}px, 0) translate(${anchors[anchor]})`;
    }
    draw();
    const cameraOff = runtime.addViewportChangeListener(draw);
    const tourOff = tour?.subscribe(draw);
    return () => {
      cameraOff();
      tourOff?.();
    };
  }, [runtime, point, tour, anchor, dx, dy]);
  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <div
        ref={node}
        className={className ?? 'atlas-marker'}
        onClick={onClick}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 'max-content',
          pointerEvents: interactive ? 'auto' : 'none',
        }}
      >
        {children}
      </div>
    </div>
  );
}
