/** Framework-independent Atlas API. Import React components from /react. */
export * from './standalone';
export * from './objects/geometry';
export * from './objects/text';
export * from './modules/overlay-renderer/overlay-renderer';
export * from './modules/static-renderer/static-renderer';
export * from './modules/webgl-renderer/webgl-renderer';

import { OverlayRenderer } from './modules/overlay-renderer/overlay-renderer';
import { atlas, type AtlasOptions } from './atlas';
import { ImageResourceStore } from './modules/shared/image-resource-store';
import type { CanvasRendererOptions } from './modules/canvas-renderer/canvas-renderer';
import type { WorldObject } from './world-objects/world-object';

export type ViewerOptions = Omit<AtlasOptions, 'overlayRenderer'> & {
  /** @deprecated Use rendererOptions and its imageResourceStore option. */
  canvas?: CanvasRendererOptions & {
    imageLoading?: CanvasRendererOptions['imageLoading'] & { resourceStore?: ImageResourceStore };
  };
  /** @deprecated Use runtimeOptions. */
  runtime?: AtlasOptions['runtimeOptions'];
};

/** Mount a v4-style viewer using the standalone Atlas runtime. */
export function createViewer(host: HTMLElement, options: ViewerOptions = {}) {
  const root = host.ownerDocument.createElement('div');
  root.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;';
  if (options.width !== undefined) root.style.width = `${options.width}px`;
  if (options.height !== undefined) root.style.height = `${options.height}px`;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', options.label || 'Image viewer');
  const overlay = host.ownerDocument.createElement('div');
  overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
  const canvas = { ...options.canvas, ...options.rendererOptions };
  const suppliedStore =
    options.rendererOptions?.imageResourceStore ??
    options.canvas?.imageLoading?.resourceStore ??
    options.canvas?.imageResourceStore;
  const store =
    suppliedStore ?? new ImageResourceStore({ maxConcurrentRequests: canvas.imageLoading?.maxConcurrentRequests });
  try {
    host.appendChild(root);
    const viewer = atlas(root, {
      ...options,
      background: options.background ?? '#fff',
      preserveScaleOnResize: options.preserveScaleOnResize ?? true,
      runtimeOptions: { frameMode: 'demand', ...options.runtime, ...options.runtimeOptions },
      overlayRenderer: new OverlayRenderer(overlay, { box: false, text: true }),
      rendererOptions: {
        box: true,
        polygon: true,
        ...canvas,
        imageResourceStore: store,
      },
    });
    root.appendChild(overlay);
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      viewer.destroy();
      viewer.canvas.width = viewer.canvas.height = 0;
      if (!suppliedStore) store.dispose();
      root.remove();
    };
    return {
      ...viewer,
      destroy: dispose,
      element: root,
      append(node: WorldObject) {
        if (disposed) throw new Error('Viewer is disposed');
        viewer.world.appendChild(node);
        return node;
      },
      resize(width?: number, height?: number) {
        if (disposed) return;
        viewer.resize(width, height);
        if (options.width !== undefined && width !== undefined) root.style.width = width + 'px';
        if (options.height !== undefined && height !== undefined) root.style.height = height + 'px';
      },
      goHome() {
        if (disposed) return;
        if (viewer.world.needsRecalculate) {
          viewer.world.recalculateWorldSize();
          viewer.world.flushSubscriptions();
        }
        viewer.camera.home();
      },
      dispose,
    };
  } catch (error) {
    if (!suppliedStore) store.dispose();
    root.remove();
    throw error;
  }
}

export type ManagedViewer = ReturnType<typeof createViewer>;
/** @deprecated Use ManagedViewer for createViewer hosts, or AtlasViewer from /standalone for the shared interface. */
export type AtlasViewer = ManagedViewer;
