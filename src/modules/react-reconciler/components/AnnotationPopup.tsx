import React, { useContext, useId, useLayoutEffect, useRef } from 'react';
import { createAnchor, createPopup, type AnchorOptions, type AtlasPopup, type AtlasPopupOptions } from '../../../popup';
import { createCamera } from '../../../viewport-camera';
import type { Runtime } from '../../../renderer/runtime';

export type AnnotationPopupProps = Pick<AtlasPopupOptions, 'region' | 'placement' | 'offset' | 'padding'> & {
  children: React.ReactNode;
};
export type HtmlAnchorProps = AnchorOptions & { children: React.ReactNode };
export type OverlayProps = (AnnotationPopupProps & { anchor?: false }) | (HtmlAnchorProps & { anchor: true });

// Hand HTML back to the surrounding React tree to share its context and DOM root.
export const PopupContext = React.createContext<((id: string, props?: OverlayProps) => void) | null>(null);

function useOverlay(props: OverlayProps) {
  const publish = useContext(PopupContext);
  const id = useId();
  useLayoutEffect(() => publish?.(id, props), [publish, id, props]);
  useLayoutEffect(() => () => publish?.(id), [publish, id]);
  if (!publish)
    throw new Error(`${props.anchor ? 'HtmlAnchor' : 'AnnotationPopup'} must be rendered inside Atlas or AtlasAuto`);
}

/** Follow a world-space annotation with interactive HTML inside Atlas or AtlasAuto. */
export function AnnotationPopup(props: AnnotationPopupProps) {
  useOverlay(props);
  return null;
}

/** Pin interactive HTML to a world point or region without automatic popup flipping. */
export function HtmlAnchor(props: HtmlAnchorProps) {
  useOverlay({ ...props, anchor: true });
  return null;
}

export function PopupView(props: OverlayProps & { runtime: Runtime }) {
  const { runtime, placement, padding, offset, children, anchor } = props;
  const { scale, offscreen } = anchor ? props : { scale: undefined, offscreen: undefined };
  const point = anchor ? props.point : undefined;
  const region = point ? { x: point.x, y: point.y, width: 0, height: 0 } : props.region!;
  const host = useRef<HTMLDivElement>(null);
  const popup = useRef<AtlasPopup>();
  useLayoutEffect(() => {
    const element = host.current!;
    const options = {
      camera: createCamera(runtime),
      container: element.parentElement!,
      element,
      region,
      offset,
      padding,
    };
    const instance = anchor
      ? createAnchor({ ...options, placement, scale, offscreen })
      : createPopup({ ...options, placement });
    popup.current = instance;
    return () => {
      instance.destroy();
      popup.current = undefined;
    };
    // Edits to the region keep the existing camera and size subscriptions.
  }, [runtime, placement, offset, padding, anchor, scale, offscreen]);
  useLayoutEffect(() => popup.current?.update(region), [region]);
  useLayoutEffect(() => popup.current?.refresh(), [children]);

  return (
    <div
      ref={host}
      className={anchor ? 'atlas-html-anchor' : 'atlas-annotation-popup'}
      style={{ pointerEvents: 'auto' }}
    >
      {children}
    </div>
  );
}
