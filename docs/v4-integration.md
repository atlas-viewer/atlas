# Integrating Atlas v4

## Follow a region inside a page

Use a node reference when the page is mounted asynchronously. A stable scene ID also works, as in the Nested frames example. Coordinates are local to the page. Padding is in CSS pixels.

```ts
const moved = await camera.fit(
  { node: page, region: { x: 180, y: 320, width: 420, height: 265 } },
  { padding: 32 }
);
```

Atlas clips the rectangle in the page and its parent frames before fitting. A detached reference, fully clipped region or interrupted move resolves false. An unknown ID or invalid rectangle throws. Use `camera.isMounted(page)` when waiting for a ref to join this viewer. Convert percentage selectors once the source dimensions are available. Cancel pending work on new navigation or user input. Use `camera.stop()` for motion that is already running.

Use `resourceTransitionKey` to identify a change of image. It clears the image fade and starts a readiness cycle. A simultaneous change to `readyResetKey` shares that cycle. Change only the latter to retry the same scene. Readiness is renderer-specific. Use the camera promise for motion completion and the node for placement.

## Choose a viewer

Start with `atlas` from `@atlas-viewer/atlas/standalone` or React's `AtlasAuto` from the root. For a fixed Canvas renderer use `/canvas`. The managed `createViewer` factory from `/core` creates its own wrapper and overlay. It defaults to demand rendering, a white background and preserving scale on resize. Its `ManagedViewer` extends the standalone viewer contract. Both factories accept `runtimeOptions` and `rendererOptions`. The older managed aliases `runtime` and `canvas` remain supported. Canonical options take precedence. A supplied image resource store remains the caller's responsibility.

## Choose IIIF image levels

`planImageLevels(service, { format, includeSizes })` from `/iiif` returns the canonical base, version flag, tile/factor pairs, fixed-size URLs and a fallback URL when neither level type exists. The planner makes no requests. Supply resolved metadata and keep authentication in the host. Fixed sizes are always used for a sizes-only service. Opt in to include them alongside tiles.

## Resize a box with custom controls

In a React scene, use the resize hook inside a world object. Attach its ref to the HTML portal covering the object. The hook accepts drags in `sketch` mode. Position the handles in your own stylesheet.

```tsx
import { HTMLPortal, useResizeWorldItem } from '@atlas-viewer/atlas';

function ResizeHandles({ box, save }) {
  const { portalRef, getHandleProps } = useResizeWorldItem(box, save);
  const { width, height } = box;
  return (
    <HTMLPortal ref={portalRef} relative target={{ x: 0, y: 0, width, height }}>
      <div className="move" {...getHandleProps('translate')} />
      <div className="corner" {...getHandleProps('south-east')} />
    </HTMLPortal>
  );
}
```

Both `ResizeWorldItem` and the first argument to `useResizeWorldItem` accept `constrain(region, direction)`. Return a complete rectangle in the same coordinates. Atlas applies it during preview and on release. Keep the result in draft state until the user confirms the document edit.

Preserve the returned `touchAction` style when adding inline styles. Existing handles using `mouseEvent(direction)` with `onMouseDown` and `onTouchStart` can migrate together. Use one input path per handle to avoid duplicate gestures. Escape or a cancelled pointer discards the drag.

## Follow the camera

Use `camera.read()` for the view being drawn, including the horizontal `flip` flag. During a transition, `camera.destination()` returns a copy of the target rectangle. It returns `undefined` once there is no pending destination. Use the rendered view to place overlays and the destination to answer where navigation is headed.

## Keep annotation coordinates local

A pointer event starts in browser client coordinates. Subtracting a page origin misses scale and rotation when a page is nested in another frame.

```js
import { createSceneGeometry } from '@atlas-viewer/atlas/scene';

const geometry = createSceneGeometry(viewer);

function pointerOnPage(event, page) {
  return geometry.clientToLocal(page, event);
}

function visibleOutline(page) {
  const region = geometry.visibleRegion(page);
  return region?.polygon.map(point => geometry.localToScreen(page, point));
}
```

Pass a live world object or container as `page`. Custom hosts can supply `{ camera, canvas }` in place of the viewer. Screen coordinates are CSS pixels relative to the canvas. Use `screenToLocal` for points already in that space.

`visibleRegion` intersects the viewport with ancestor clips and the page. It returns a local polygon and its bounding rectangle, or `undefined` when there is no visible area. Use the polygon for an accurate rotated outline and the rectangle for coarse filtering. This calculation ignores sibling occlusion and does not invert non-linear map warps.

## Where polygon editing belongs

See the [React and JavaScript migration guide](polygon-editor-migration.md) for the JSX component, a store-owned helper and the rollout sequence for React IIIF Vault, Manifest Editor and Theseus.

Atlas exposes `Geometry` from `@atlas-viewer/atlas/scene` and `<shape>` in React. They support polygon rings, holes and open paths. Picking a filled polygon respects holes. A polygon inside a hole can therefore be selected independently.

Theseus Viewer and React IIIF Vault both use `polygon-editor`. Keep vertices in page coordinates and let that editor manage drawing, snapping and undo. The host application owns annotation IDs, permissions and persistence.

Install `polygon-editor@^1` for editing. To defer the download until the user selects an outline, dynamically import the Atlas entry point in the edit command.

```js
const { createPolygonEditor } = await import('@atlas-viewer/atlas/polygon-editor');

const editor = createPolygonEditor(viewer, {
  target: page,
  shape: { id: 'ridge', open: false, points: [[20, 20], [180, 20], [130, 130]] },
  onChange: shape => saveGeometry(shape),
});
```

Omit `target` for world coordinates. When editing an existing shape, hide its static copy while the SVG editor is active. Drag outside the polygon to pan. Escape cancels a drag. The initial shape and drag previews do not trigger `onChange`.

For a new polygon pass `{ open: true, points: [] }`, tap to add points and call `editor.helper.finishShape()` followed by `editor.refresh()`. The helper owns the order of the vertices. Call `refresh()` after programmatic commands such as `editor.helper.history.undo()` or after moving the target frame. Pointer and camera updates happen automatically, with no continuous editor animation loop.

Call `editor.destroy()` when leaving edit mode. Destroying the viewer also removes the editor. This adapter edits one ring or open path at a time. Holes remain separate rings. The application owns selection across annotations and any multi-ring editing rules.

## Crop a lower-resolution fallback

If a 4000 × 3000 source has a 1000 × 750 preview, pass `fallbackSourceSize={{ width: 4000, height: 3000 }}` to `ImageService` when the original service dimensions are unavailable. Keep `crop` in source pixels. A crop starting at (800, 400) then starts at (200, 100) in the preview. Omit the override when the service already provides the correct dimensions.
