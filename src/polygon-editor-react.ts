import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import { useAtlas } from './modules/react-reconciler/hooks/use-atlas';
import { useIsomorphicLayoutEffect as useLayoutEffect } from './modules/react-reconciler/utility/react';
import { createCamera } from './viewport-camera';
import { attachPolygonInput, type PolygonInputOptions } from './modules/polygon-editor/input';
import { createPolygonEditor, type PolygonEditorOptions, type InputShape } from './polygon-editor';

export type { PolygonHelper, PolygonInputOptions } from './modules/polygon-editor/input';
export type { InputShape, PolygonDrawingTool } from './polygon-editor';

function usePolygonHost() {
  const atlas = useAtlas();
  const runtime = atlas?.runtime;
  const canvas = atlas?.canvas;
  return useMemo(
    () =>
      runtime && canvas
        ? {
            canvas,
            runtime,
            camera: createCamera(runtime),
            onDestroy: (fn: () => void) => runtime.onDispose(fn),
          }
        : undefined,
    [runtime, canvas]
  );
}

export type PolygonEditorInputProps = PolygonInputOptions & {
  /** Suspend input during navigation without replacing the host's helper. */
  enabled?: boolean;
};

/** Borrow the active helper. The host retains its renderer, clock, save callback and undo history. */
export function usePolygonEditorInput({
  helper,
  target,
  element,
  enabled = true,
  cursor,
  keyboard,
  background,
  pointerMode,
}: PolygonEditorInputProps) {
  const host = usePolygonHost();
  const binding = useRef<ReturnType<typeof attachPolygonInput> | null>(null);
  useLayoutEffect(() => {
    if (!enabled || !host) return;
    const input = attachPolygonInput(host, {
      helper,
      cursor,
      keyboard,
      background,
      pointerMode,
      ...(element ? { element } : { target }),
    });
    binding.current = input;
    return () => {
      binding.current = null;
      input.destroy();
    };
  }, [host, enabled, helper, target, element, cursor, keyboard, background, pointerMode]);
  return useCallback(() => binding.current?.refresh(), []);
}

export type PolygonEditorProps = Omit<PolygonEditorOptions, 'shape'> & {
  /** Read once per mount. Use a React key to start a new editing session. */
  initialShape: InputShape;
};
export type PolygonEditorHandle = Omit<ReturnType<typeof createPolygonEditor>, 'destroy'>;

/** Self-contained editing surface. Use usePolygonEditorInput for a store-owned helper. */
export const PolygonEditor = forwardRef<PolygonEditorHandle, PolygonEditorProps>(function PolygonEditor(
  { initialShape, target, onChange },
  ref
) {
  const host = usePolygonHost();
  const latest = useRef({ initialShape, onChange });
  const editor = useRef<ReturnType<typeof createPolygonEditor> | null>(null);
  useLayoutEffect(() => {
    latest.current = { initialShape, onChange };
  });
  useLayoutEffect(() => {
    if (!host) return;
    const instance = createPolygonEditor(host, {
      shape: latest.current.initialShape,
      target,
      onChange: (shape) => latest.current.onChange?.(shape),
    });
    editor.current = instance;
    return () => {
      editor.current = null;
      instance.destroy();
    };
  }, [host, target]);
  useImperativeHandle<PolygonEditorHandle | null, PolygonEditorHandle | null>(
    ref,
    () => {
      if (!editor.current) return null;
      const { destroy, ...controls } = editor.current;
      return controls;
    },
    [host, target]
  );
  return null;
});
