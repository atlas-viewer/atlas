# Migrating an annotation editor to Atlas v4

Install `polygon-editor@^1` alongside the Atlas v4 build. The React entry is `@atlas-viewer/atlas/polygon-editor/react`. Import it only in the editor feature. Display-only shapes still use `<shape>` or `Geometry` without an editor dependency.

## Choose who owns the draft

| Existing application | Integration | Lifetime |
| --- | --- | --- |
| New editor with a single active outline | `<PolygonEditor>` | Atlas owns the helper and SVG until the component unmounts |
| React application with a helper and its own renderer | `usePolygonEditorInput` | The application keeps the helper, render clock, history and save callback |
| JavaScript application with a helper | `attachPolygonInput(viewer, options)` from `@atlas-viewer/atlas/polygon-editor` | Call `binding.destroy()` to release input or let the viewer dispose it |

Use one input binding per active canvas. Keep the helper that the toolbar uses. A geometry change updates the draft. The application's Done or Save action decides when an annotation request is complete.

## Start a self-contained session

```tsx
import { PolygonEditor } from '@atlas-viewer/atlas/polygon-editor/react';

<PolygonEditor
  key={request.id}
  initialShape={request.shape}
  onChange={shape => updateDraft(request.id, shape)}
/>
```

Render this inside Atlas or AtlasAuto. Use an empty open shape to start drawing. The initial shape is a seed. Changing the key, target or viewer starts a new session. Passing a fresh object or callback on a parent render preserves the current edit. A ref of type `PolygonEditorHandle` exposes `helper` and `refresh()` for toolbar commands. Call `refresh()` after imperative changes such as `helper.history.undo()`.

## Connect a toolbar

The React ref and JavaScript editor expose the same drawing commands. Call `editor.startShape(tool, id)` to replace the current draft with an empty one. The optional ID is passed to the change callback. Use `pen` for a polygon, `pencil` for freehand, `line` for two endpoints, `box` for a rectangle or `lineBox` for an oriented rectangle. The `triangle`, `hexagon` and `circle` stamps use a drag to define their size.

Call `editor.finishShape()` to finish a drawing. It returns false when there are too few points. `editor.resetShape()` restores the initial geometry. Starting or resetting a shape starts a new undo history. Keep any drafts you want to restore in your own store.

Read `editor.getSnapshot()` for the current tool, open flag, point and selection counts, and undo/redo availability. Subscribe with `editor.subscribe(listener)` and invoke the returned cleanup on teardown. In React, pass the two methods to `useSyncExternalStore(editor.subscribe, editor.getSnapshot)`. A move that leaves those controls unchanged does not notify subscribers.

The built-in pointer inserts a vertex on an edge click or drag. Shift-click cuts a closed outline open. Empty space inside the selection bounds remains available for panning. These defaults apply to the built-in overlay. A borrowed helper keeps its host tool and bounding-box interactions by default. Set `pointerMode="shape"` on the input options to use the same outline hit testing and edge insertion with a custom SVG. The helper returns to the pointer tool after insertion.

## Keep an existing SVG renderer

This component goes inside the Atlas scene. Pass the same helper and SVG children that the store already drives. The hook must run in the Atlas tree, above the HTML portal's separate React root.

```tsx
import { useRef, type ReactNode } from 'react';
import { HTMLPortal } from '@atlas-viewer/atlas/canvas';
import { usePolygonEditorInput, type PolygonHelper } from '@atlas-viewer/atlas/polygon-editor/react';

type SurfaceProps = {
  helper: PolygonHelper;
  editing: boolean;
  width: number;
  height: number;
  children: ReactNode;
};

export function EditingSurface({ helper, editing, width, height, children }: SurfaceProps) {
  const element = useRef<SVGSVGElement>(null);
  usePolygonEditorInput({
    helper,
    enabled: editing,
    element,
    background: 'select',
    keyboard: true,
    cursor: false,
  });

  return (
    <world-object width={width} height={height}>
      <HTMLPortal relative interactive={false}>
        <div style={{ position: 'absolute', inset: 0 }}>
          <svg ref={element} width="100%" height="100%"
            viewBox={`0 0 ${width} ${height}`} tabIndex={-1} aria-label="Drawing canvas">
            {children}
          </svg>
        </div>
      </HTMLPortal>
    </world-object>
  );
}
```

- **Coordinates.** Use `element` for SVG-local coordinates including page translation, zoom and rotation. The hook reads the live screen transform and skips an unavailable or singular matrix. Supply a scene `target` instead when Atlas owns placement and ancestor clipping. Omit both for world coordinates. Keep coordinates fractional and apply any pixel rounding at the serialization boundary.
- **Navigation.** Set `enabled={false}` while exploring, changing pages or waiting for selection. The hook cancels an unfinished gesture and releases capture. The caller's committed draft, history and tool remain available on return. Empty pointer drags pan by default. Choose `background: 'select'` for marquee selection. The hand tool leaves navigation to Atlas.
- **Shortcuts and cursors.** Keyboard routing is opt-in and focus scoped. Give the SVG `tabIndex={-1}`. Keep it off if application shortcuts already drive the helper. Escape cancels an active drag. Use `cursor: false` if a themed renderer sets its own cursor.
- **Rendering.** The hook sends pointer samples, modifiers and double clicks to the helper and flushes input. It never replaces the render callback, starts or stops the host clock, or calls `setShape`. The hook returns a stable refresh function for imperative tool or target changes. Remove duplicate listeners and scale writers. Keep application-level request completion and persistence.

## Rollout order

1. **React IIIF Vault.** In `src/components/annotations/SVGAnnotationEditor.tsx`, reuse `editorElement` and the helper from `useSvgEditor`. Replace the viewer's `usePolygonInput` invocation and manual canvas listeners together. Keep the custom cursor effect, SVG definitions, state subscriptions and request store. Retain Vault's separate input hook for standalone SVG users. Remove the private scale reader for sessions handled by Atlas.
2. **Manifest Editor.** Its live `InternalRenderCanvas` uses Vault's `RenderAnnotationEditing`. Upgrade the pinned Vault and Atlas packages together, including Vault's Atlas peer range. Verify a single Atlas context and one helper in the dependency graph. Keep `use-svg-tools`, `CanvasComposition`, selector conversion and completion callbacks with the host. The similarly named local renderer is not the primary migration point.
3. **Theseus Viewer.** Reuse the helper from `useSvgEditor` and add the SVG ref. Replace world-object mouse handlers and native touch/pen listeners in `SVGAnnotationEditor`. Keep the existing cursor target and store events. Choose either focused keyboard routing or the current app keyboard policy. Preserve the store across sketch/explore and page selection. Remove manual canvas-origin subtraction and the private scale writer for migrated sessions.

Before release, test a translated and rotated page, pointer capture loss, a second touch during a drag, an interrupted box, keyboard shortcuts beside text fields, undo across pan mode and explicit Save versus Cancel. Round-trip fragments, closed polygons, open polylines and Bézier controls through the host serializer. Manifest Editor currently has paths that reopen SVG as closed or join point tuples directly. Atlas input cannot repair a lossy selector conversion. Keep those cases in the downstream acceptance tests.
