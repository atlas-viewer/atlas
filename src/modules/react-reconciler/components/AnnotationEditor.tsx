import { useState, useSyncExternalStore } from 'react';
import {
  attachAnnotationEditor,
  createAnnotationController,
  type AnnotationController,
  type AnnotationEditorOptions,
} from '../../../annotations';
import { useAtlas } from '../hooks/use-atlas';
import { useIsomorphicLayoutEffect } from '../utility/react';

/** Create controls outside the scene, then pass them to AnnotationEditor inside Atlas. */
export function useAnnotationEditor(options: AnnotationEditorOptions = {}) {
  const [controller] = useState(() => createAnnotationController(options));
  useIsomorphicLayoutEffect(() => controller.update(options), [controller, options]);
  useSyncExternalStore(controller.subscribe, controller.getRevision, controller.getRevision);
  return {
    ...controller,
    controller,
    ...controller.stateFor(options),
  } as const;
}

export type AnnotationEditorProps = AnnotationEditorOptions & {
  editor?: AnnotationController | ReturnType<typeof useAnnotationEditor>;
};

/** Render editable world-space rectangles without changing the scene's extent. */
export function AnnotationEditor({ editor, ...options }: AnnotationEditorProps) {
  const atlas = useAtlas();
  const [local] = useState(() => createAnnotationController(options));
  const active = editor && 'controller' in editor ? editor.controller : editor ?? local;
  useIsomorphicLayoutEffect(() => {
    if (!editor) local.update(options);
  }, [local, editor, options]);
  useIsomorphicLayoutEffect(() => {
    const surface = atlas?.canvas ?? atlas?.container;
    if (!atlas || !surface) return;
    return atlas.runtime.onDispose(attachAnnotationEditor(atlas.runtime, surface, active));
  }, [atlas, active]);
  return null;
}
