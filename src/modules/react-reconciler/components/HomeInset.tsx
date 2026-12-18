import React, { createContext, useContext, useId, useLayoutEffect, useRef } from 'react';
import { observeInset, type InsetOptions } from '../../../home-inset';
import type { Runtime } from '../../../renderer/runtime';

export type HomeInsetProps = InsetOptions & React.HTMLAttributes<HTMLDivElement>;
export const HomeInsetContext = createContext<((id: string, props?: HomeInsetProps) => void) | null>(null);

/** Render HTML at a viewer edge and reserve its measured size when fitting the scene. */
export function HomeInset(props: HomeInsetProps) {
  const publish = useContext(HomeInsetContext);
  const id = useId();
  useLayoutEffect(() => publish?.(id, props), [publish, id, props]);
  useLayoutEffect(() => () => publish?.(id), [publish, id]);
  if (!publish) throw new Error('HomeInset must be rendered inside Atlas or AtlasAuto');
  return null;
}

export function HomeInsetView({ runtime, side, gap, style, ...props }: HomeInsetProps & { runtime: Runtime }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => observeInset(runtime, host.current!, { side, gap }), [runtime, side, gap]);
  const edges = side === 'left' || side === 'right' ? { top: 0, bottom: 0 } : { left: 0, right: 0 };
  return (
    <div
      {...props}
      ref={host}
      data-atlas-inset={side}
      style={{ position: 'absolute', ...edges, [side]: 0, ...style }}
    />
  );
}
