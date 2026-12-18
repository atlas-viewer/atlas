import React, { forwardRef, useCallback, useContext, useId, useLayoutEffect, useMemo, useState } from 'react';
import type { ImageComparisonOptions } from '../../../comparison';
import { WarpedImage } from '../../../spacial-content/warped-image';
import type { WorldObject } from '../../../world-objects/world-object';
import type { AtlasContainer } from '../../../world-objects/container';
import type { ComparisonController, ComparisonOptions, DividerOptions } from '../../comparison/comparison';
import { registeredImageProps, resolveComparisonImage, type ComparisonSource } from '../../comparison/registered-image';
import { ComparisonHostInstance } from '../comparison-host';
import { useComparison } from '../hooks/use-comparison';
import { useImageResource } from '../hooks/use-image-resource';
import { registerAtlasElement } from '../reconciler';
import { DividerContext } from './ComparisonDividerContext';

registerAtlasElement('comparison', (props, runtime) => new ComparisonHostInstance(runtime, props));
registerAtlasElement('warped-image', (props) => new WarpedImage(props));

function AutoDivider({ label }: { label: string }) {
  const comparison = useComparison();
  const publish = useContext(DividerContext);
  const id = useId();
  useLayoutEffect(() => {
    if (!comparison || !publish) return;
    publish(id, { comparison, 'aria-label': label });
    return () => publish(id);
  }, [publish, id, comparison, label]);
  return null;
}

export type ComparisonProps = ComparisonOptions & DividerOptions;
/** Declare comparison targets and optionally mount a slider in the viewer's DOM. */
export const Comparison = forwardRef<ComparisonController, ComparisonProps>(
  ({ divider, dividerLabel, ...props }, ref) => (
    <>
      <comparison {...props} ref={ref} />
      {divider && <AutoDivider label={dividerLabel ?? 'Compare images'} />}
    </>
  )
);
Comparison.displayName = 'Comparison';

export type ImageComparisonProps = ImageComparisonOptions & { onError?: (error: Error) => void };

function useSource(source: ComparisonSource, onError: ImageComparisonProps['onError']) {
  const url = typeof source === 'string' ? source : undefined;
  const request = useCallback((signal: AbortSignal) => resolveComparisonImage(url!, { signal }), [url]);
  const loaded = useImageResource(url === undefined ? undefined : request, onError);
  return typeof source === 'string' ? loaded : source;
}

/** Compare two scans inside Atlas, with the first scan defining the frame. */
export const ImageComparison = forwardRef<ComparisonController, ImageComparisonProps>(function ImageComparison(
  { first, second, registration, alignment, divider = true, onError, ...options },
  ref
) {
  const frame = useSource(first, onError);
  const scan = useSource(second, onError);
  const [left, setLeft] = useState<WorldObject | null>(null);
  const [right, setRight] = useState<AtlasContainer | null>(null);
  const props = useMemo(
    () => frame && scan && registeredImageProps({ ...scan, frame, registration, alignment }),
    [frame, scan, registration, alignment]
  );
  if (!frame || !scan || !props) return null;
  const size = { width: frame.width, height: frame.height };
  return (
    <>
      <world-object ref={setLeft} id={frame.id ?? frame.src} {...size}>
        <world-image uri={frame.src} target={size} display={size} />
      </world-object>
      <container ref={setRight} id={scan.id ?? scan.src} {...size} clip>
        <warped-image key={JSON.stringify([scan.src, scan.width, scan.height])} {...props} />
      </container>
      {left && right && (
        <Comparison
          {...options}
          ref={ref}
          divider={divider}
          first={{ objects: [left] }}
          second={{ objects: [right] }}
        />
      )}
    </>
  );
});
