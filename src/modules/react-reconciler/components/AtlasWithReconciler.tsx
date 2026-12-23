import React, { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { RectReadOnly } from '../../../utility/use-measure';
import type { ViewerMode } from '../../../renderer/runtime';
import { ModeContext } from '../hooks/use-mode';
import type { Preset } from '../presets/_types';
import { ReactAtlas } from '../reconciler';
import { useIsomorphicLayoutEffect } from '../utility/react';
import { AtlasContext, BoundsContext, OverlayContentContext } from './AtlasContext';
import { type OverlayProps, PopupContext, PopupView } from './AnnotationPopup';
import { DividerContext } from './ComparisonDividerContext';
import { ComparisonDivider, type ComparisonDividerProps } from './ComparisonDivider';
import { HomeInsetContext, type HomeInsetProps, HomeInsetView } from './HomeInset';

function useOverlayEntries<T>() {
  const [entries, setEntries] = useState(() => new Map<string, T>());
  const publish = useCallback((id: string, props?: T) => {
    setEntries((previous) => {
      const next = new Map(previous);
      if (props) next.set(id, props);
      else next.delete(id);
      return next;
    });
  }, []);
  return [entries, publish] as const;
}

type AtlasWithReconcilerProps = {
  onCreated?: (ctx: Preset) => void | Promise<void>;
  initializeViewport?: (ctx: Preset) => void;
  setIsReady: (value: boolean) => void;
  /** @deprecated Popmotion is the default controller. */
  interactionMode?: 'popmotion';
  mode?: ViewerMode;
  bounds: RectReadOnly;
  preset: Preset | null;
  children?: ReactNode;
};

export const AtlasWithReconciler: React.FC<AtlasWithReconcilerProps> = React.memo(
  ({ children, setIsReady, onCreated, initializeViewport, bounds, preset, mode = 'explore' }) => {
    const [overlays, publishOverlay] = useOverlayEntries<React.ReactElement>();
    const [popups, publish] = useOverlayEntries<OverlayProps>();
    const [dividers, publishDivider] = useOverlayEntries<ComparisonDividerProps>();
    const [insets, publishInset] = useOverlayEntries<HomeInsetProps>();
    const initializedPresetsRef = useRef(new WeakSet<Preset>());

    useEffect(() => {
      if (!preset) {
        return;
      }
      if (initializedPresetsRef.current.has(preset)) {
        return;
      }

      initializedPresetsRef.current.add(preset);

      if (initializeViewport) {
        initializeViewport(preset);
      } else {
        preset.runtime.goHome();
      }

      let cancelled = false;
      Promise.resolve(onCreated?.(preset)).then(() => {
        if (!cancelled) {
          setIsReady(true);
        }
      });

      return () => {
        cancelled = true;
      };
    }, [initializeViewport, onCreated, preset, setIsReady]);

    useIsomorphicLayoutEffect(() => {
      if (preset) {
        const runtime = preset.runtime;
        if (mode !== runtime.mode) {
          runtime.mode = mode;
        }

        ReactAtlas.render(
          <React.StrictMode>
            <BoundsContext.Provider value={bounds}>
              <ModeContext.Provider value={mode}>
                <AtlasContext.Provider value={preset}>
                  <HomeInsetContext.Provider value={publishInset}>
                    <DividerContext.Provider value={publishDivider}>
                      <PopupContext.Provider value={publish}>
                        <OverlayContentContext.Provider value={publishOverlay}>
                          {children}
                        </OverlayContentContext.Provider>
                      </PopupContext.Provider>
                    </DividerContext.Provider>
                  </HomeInsetContext.Provider>
                </AtlasContext.Provider>
              </ModeContext.Provider>
            </BoundsContext.Provider>
          </React.StrictMode>,
          runtime
        );
      }
    }, [preset, mode, bounds, children, publish, publishInset, publishDivider, publishOverlay]);

    useIsomorphicLayoutEffect(() => {
      if (preset) {
        const runtime = preset.runtime;

        return () => {
          ReactAtlas.unmountComponentAtNode(runtime);
        };
      }
      return () => {
        // no-op
      };
    }, [preset]);

    if (!preset || (!overlays.size && !popups.size && !insets.size && !dividers.size)) return null;
    return (
      <>
        {Array.from(overlays, ([id, node]) => (
          <React.Fragment key={id}>{node}</React.Fragment>
        ))}
        {Array.from(dividers, ([id, props]) => (
          <ComparisonDivider key={id} {...props} />
        ))}
        {Array.from(insets, ([id, props]) => (
          <HomeInsetView key={id} runtime={preset.runtime} {...props} />
        ))}
        {popups.size > 0 && (
          <div
            className="atlas-popups"
            style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}
          >
            {Array.from(popups, ([id, props]) => (
              <PopupView key={id} runtime={preset.runtime} {...props} />
            ))}
          </div>
        )}
      </>
    );
  }
);
