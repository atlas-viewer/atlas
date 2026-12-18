import React, { useContext, useId, useLayoutEffect } from 'react';
import type { Runtime } from '../../../renderer/runtime';
import { useRuntime } from '../hooks/use-runtime';
import { OverlayContentContext } from './AtlasContext';

// The scene reconciler owns the camera, while the outer DOM tree owns SVG and HTML.
export function useWorldOverlay<Props extends object>(
  View: React.ComponentType<Props & { runtime: Runtime }>,
  props: Props
) {
  const runtime = useRuntime();
  const publish = useContext(OverlayContentContext);
  const id = useId();
  useLayoutEffect(() => {
    if (runtime && publish) publish(id, <View {...props} runtime={runtime} />);
  }, [id, publish, runtime, View, props]);
  useLayoutEffect(() => () => publish?.(id), [publish, id]);
  if (!publish || !runtime) throw new Error('World overlays must be rendered inside Atlas or AtlasAuto');
}
