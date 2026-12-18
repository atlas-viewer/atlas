import React, { useLayoutEffect, useRef } from 'react';
import type { AtlasCamera, AtlasViewer } from '../../src/standalone';

export const cup = { x: 1870, y: 1040, width: 355, height: 315 };

export function AnnotationNote({ camera }: { camera: AtlasCamera }) {
  return (
    <div className="annotation-note">
      <strong>The cup of hemlock</strong>
      <p>Socrates reaches for the cup without looking at it.</p>
      <button
        onClick={() =>
          camera.fit(
            { x: 1370, y: 725, width: 1360, height: 935 },
            { padding: 28, transition: { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 950 } }
          )
        }
      >
        Look closer <span aria-hidden="true">↗</span>
      </button>
    </div>
  );
}

export function Caption({ viewer }: { viewer: AtlasViewer }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => viewer.observeInset(ref.current!, { side: 'bottom' }), [viewer]);
  return (
    <details className="caption" ref={ref} open>
      <summary>Turner’s Venice</summary>
      <p>
        Follow the gondolas across the foreground. Behind them, a line of pale buildings separates the water from the
        sky.
      </p>
    </details>
  );
}
