# Atlas refresh

Run `pnpm storybook` and open the URL printed by Vite. The [guide](../stories/guide/main.tsx) opens on a front page with links to eighteen examples (`/#examples`) and documentation (`/#docs`). In Examples, press **/** to search by feature or artist. **View code** opens JSX and JavaScript tabs. Expand the named sections to inspect data such as registration landmarks. **Copy code** includes the full example even when sections are collapsed. For JavaScript, provide a mounted element with the ID `viewer` and a definite height. Each React example needs a sized parent. The [image credits](../stories/guide/art/README.md) include the original collection records.

The guide uses the existing Vite build. Open `/lab.html` for the full StoryLite catalogue, including maps, WebGL and the renderer diagnostics. The guide uses local images alongside live IIIF services from Harvard and Digital Commonwealth and street tiles from OpenStreetMap. The copied examples use public URLs so they work outside this repository.

Use **Run example** to execute the selected tab in a separate frame. **Download HTML** includes the executable bundle, the original code and any Met scans. IIIF tiles and street maps still use their providers. Run `pnpm check:examples` after building to type-check both languages against package exports.

## Choosing an entry point

Use `/standalone` for a Canvas viewer, `/canvas` for React with Canvas, or the root export for React with all renderers. These paths are relative to `@atlas-viewer/atlas`. The following optional modules work without React.

| Import | Use |
| --- | --- |
| `/scene` | Create images, world objects and containers before mounting |
| `/comparison` | Call `compareImages(host, { first, second, registration })` for aligned scans |
| `/annotations` | Attach `createAnnotationEditor(viewer, { items, onChange })` to a viewer |
| `/map` | Mount a geographic viewer with `createMap` or attach a layer with `addMap` |
| `/renderers` | Switch engines with `createRendererViewer` and `viewer.setRenderer()` |
| `/diagnostics` | Inspect requests and caches with `getDiagnostics(viewer.runtime)` |

See [bundle measurements](bundle-size.md) for the cost of the different imports.

For a custom scene, import `createViewer` from `@atlas-viewer/atlas/core`. Call `createViewer(host)` on a sized element. The viewer mounts its own Canvas and HTML overlay, renders on demand and preserves the camera scale on resize. Use `viewer.append(object)`, `viewer.remove(object)` and `viewer.goHome()` to manage the scene. Call `viewer.dispose()` on unmount. If you passed a shared store in `canvas.imageResourceStore`, you retain ownership.

The React-free `/iiif` entry includes Image API helpers and preloading. Its Presentation helpers load `@iiif/helpers` on first use and expect a global `IIIF_VAULT` instance or `IIIFVault.Vault` constructor. Pass normalized resources from that vault. Import map projections, tile sources and warp utilities from `/maps`.

## Camera and rendering

```js
import { atlas } from '@atlas-viewer/atlas/standalone';

const viewer = await atlas.image(element, imageUrl, {
  frameMode: 'demand',
});
const unsubscribe = viewer.camera.subscribe(({ viewport }) => {
  console.log(viewport);
});
viewer.camera.fit({ x: 100, y: 100, width: 300, height: 200 }, { padding: 24 });

// On unmount
function dispose() {
  unsubscribe();
  viewer.destroy();
}
```

- `read()` returns a snapshot. `toWorld(point)` and `toScreen(point)` convert between world coordinates and viewer-relative CSS pixels.
- `zoomBy(2)` doubles magnification. `rotateBy(15)` turns clockwise by 15 degrees. Both accept an optional origin in world coordinates. `home()` fits the scene and preserves rotation.
- Button controls can animate with `camera.zoomBy(1.4, { duration: 320 })` and `camera.home({ duration: 600 })`. Omit the duration for immediate movement. Guided regions use a one-second sine ease by default. Pass `motion: {}` to animate the other moves by default or `motion: false` to skip animation. Moves respect reduced motion. Await a command for true on completion or false on interruption.
- The guide sets `maxOverZoom` to 5 to allow inspection beyond native resolution. The library default remains 1.
- `camera.panBy(dx, dy)` uses CSS pixels. With focus on the standalone canvas, the arrow keys pan, **+** and **−** zoom, and **Home** or **0** returns to the fitted view. Set `keyboard: false` to supply your own bindings.
- `atlas()` uses continuous scheduling by default. Demand mode sleeps between updates. Call `viewer.invalidate()` after direct buffer writes or changes outside Atlas. Custom renderers can implement `setInvalidate` to wake a sleeping runtime after asynchronous work.
- Use `viewer.batch(fn)` to group synchronous scene edits and `page.addLayers(layers)` for many annotations. Mutate membership through the methods on the world and its objects. Storage slots may be reused. Keep the object reference instead of its numeric slot or a view into the world’s buffer.

## Camera tours

**Scroll through regions** connects details of Hokusai’s print in a single reversible movement. Stops are equally spaced by default. A chapter can supply a region, title, duration to travel there and hold time in milliseconds. The camera interpolates the centre and logarithmic zoom between them. A `'home'` stop uses the current home position. Stops use the live home padding unless you supply a tour-wide `padding` in CSS pixels.

```js
const tour = viewer.camera.tour([
  'home',
  { x: 822, y: 235, width: 1540, height: 985 },
  { x: 2080, y: 1455, width: 860, height: 545 },
  'home',
]);
tour.seek(1 / 3); // The crest
```

Call `tour.bindScroll(element, { smoothing: 65 })` to follow a scroll container, or drive `seek()` with progress from 0 to 1. After changing a caption’s size, call `camera.setHomePadding(insets)` and `tour.seek(tour.progress)` to refit the current view. For timed playback, call `tour.play({ duration: 12000 })`. Times are milliseconds. Calling `pause()` preserves progress for the next play. Playing again at the end restarts the tour. The promise resolves to `true` on completion and `false` on interruption, including a seek.

**GeoJSON routes** uses the same controls. Pass a GeoJSON LineString in longitude, latitude order to a map camera created with the same projection as the map layer.

```js
const route = map.route(line, { spanMetres: 2100 });
await route.play({ approach: 1100, duration: 14500 });
```

The camera approaches the first position, then follows straight segments at constant speed in projected coordinates. `spanMetres` sets the approximate horizontal extent. The route works without a visible layer. Render the geometry separately to show the line, or hide it at any point during playback.

## Overlay positioning

The **Home padding** example measures a collapsible HTML caption. `homePaddingPx` accepts a fixed number or individual sides in CSS pixels. For a changing panel, update the inset without moving a zoomed-in reader. The padded view also sets the minimum zoom for an automatically fitted scene. Users can pan the image under the overlay and bring the bottom edge back above it.

```ts
const detach = viewer.observeInset(caption, { side: 'bottom', gap: 18 });
const popup = viewer.popup({ element: note, region, placement: 'right' });
popup.update(editedRegion);
viewer.destroy(); // Also detaches the inset and the popup.
```

In React, place `HomeInset`, `AnnotationPopup` and `HtmlAnchor` inside Atlas. For a label at a point use `viewer.anchor(element, { point })`. The lower-level `createPopup` remains available for independently managed DOM elements.

## Maps and geographic navigation

```js
import { createMap } from '@atlas-viewer/atlas/map';

const map = createMap(element, { bounds, scaleBar: true });
const lines = map.addGeoJSON(routes);
lines.setVisible(false);
await map.camera.route(routes.features[0].geometry, { spanMetres: 2100 }).play();
map.destroy();
```

Standalone GeoJSON defaults to screen-sized markers and strokes. In React, use `<MapObject cameraRef={ref}>` to obtain a camera that follows the object’s placement. For in-memory Allmaps annotations, provide matching IIIF metadata in `services` to avoid service discovery.

Open **Maps → Historic overlay** to fade the Winthrop steamboat sheet over Boston Harbor. The [example](../stories/guide/MapScene.tsx) combines a tiled IIIF scan with Allmaps control points and a mask. If the scan fails to load, the guide uses a local preview. The street layer requires a network connection.

**GeoJSON routes** shows how to keep markers and strokes legible with `markerSizeUnit="screen"` and `strokeWidthUnit="screen"`. Both React props default to world units. Open lines accept clicks within four CSS pixels of a segment. A landing can overlap a line, so the marker handler calls `event.stopPropagation()` before moving the camera.

Use the same frame and bounds as an origin-aligned, unscaled `MapObject`. For other placements, supply a projection that includes the transform into world space.

```ts
import { createFittedMapProjection, createMapCamera } from '@atlas-viewer/atlas/maps';

const { projection } = createFittedMapProjection(frame);
const map = createMapCamera(viewer.camera, projection);
const point = map.toScreen({ lng: -70.972, lat: 42.371 });
const location = map.toLngLat(point);
map.fitBounds(
  { west: -70.981, south: 42.366, east: -70.963, north: 42.376 },
  { padding: 24, transition: { duration: 950 } }
);
```

`map.center()` returns longitude and latitude. `map.scaleBar(96)` returns a distance in `metres` and a `width` of at most 96 CSS pixels, or `null` for a degenerate view. Recalculate it on camera changes. It estimates ground distance at the centre using a spherical Earth. Bounds must have positive projected area and cannot cross the antimeridian.

For large maps, `MapTileLayer` builds detailed levels around the viewport. It reuses loaded tiles while they cover the view and reduces `windowMargin` to stay within `maxTilesPerWindow`. A function provider keeps its original callback until you change `tileSourceKey`. Change the key when switching datasets or credentials. Keep attribution visible and follow the provider’s usage policy. The guide disables prefetching for OpenStreetMap.

## Image memory and ownership

Canvas accepts `rendererOptions.maxCanvasCacheBytes` (64 MiB by default). WebGL accepts `maxTextureCacheBytes` (256 MiB by default). These are soft retention limits. Tiles needed for the visible frame can exceed them. The byte counts estimate bitmap storage, excluding driver overhead and browser caches.

Pass the same `ImageResourceStore` as `imageResourceStore` to participating renderers to share matching requests. The default store limit is ten concurrent requests. Decoded image retention is disabled unless you set `maxDecodedImageCacheBytes`. Matching includes request policy, so two URLs with different credentials or loading modes remain separate. Destroy the viewers first, then call `store.dispose()` once. For an inset navigator on a container, pass `{ navigator: true }` to `atlas`, `atlas.image` or `atlas.iiif`. The viewer owns the inset and removes it on teardown. With a dedicated canvas, use `attachHomeNavigator(viewer, canvas)` from the standalone entry. Use a borderless canvas and call the returned cleanup function before destroying the viewer. Drag the frame or select a point to recenter.

## Local containers

Use `AtlasContainer` to nest local transforms. Children can be boxes, single images, tiled images, registered images or other containers. Set `clip: true` with explicit dimensions to crop to the frame. Use `crop` for a local rectangle. Rotation is clockwise around the local origin unless you provide `transformOrigin`. Opacity multiplies down the tree. Use `update` for a partial change and `applyProps` for replacement. See [Nested frames](../stories/guide/scene.ts).

In React, import `AtlasAuto` from the root package and nest `<container>` elements inside it. See [React containers](../stories/guide/ReactScene.tsx) for a print rotating behind a fixed opening. The same file demonstrates **Draw and edit** with controlled regions. To observe frames without keeping a demand runtime awake, use `useFrame(callback, [], { continuous: false })`.

### Comparing renderers

Open **Integration → Rendering engines** (`/#renderers`) to see three details of the same Hokusai print. Zoom into a panel and switch engines. Set the React `renderer` prop or call `viewer.setRenderer()` on a renderer viewer. Both preserve the camera. Use `onRendererChange` to distinguish a failed WebGL startup from temporary Canvas composition.

- **Canvas** draws the image and box layers in scene order.
- **WebGL** draws single images and tiles with inherited transforms, opacity and nested convex clips. Atlas clips the geometry on the CPU and sends textured triangles to WebGL. Repeated placements can share an in-flight download while keeping independent texture and reveal state. Each placement counts toward the texture budget.
- **DOM** uses `renderPreset="static-preset"`. It positions image elements with CSS transforms and intersects clips in image coordinates. Its separate HTML overlay sits above the images.

In the default React WebGL preset, a composed frame with an unsupported layer, such as a box or a source-cropped image, uses the secondary Canvas for the entire paint pass to preserve draw order. Read `CompositeRenderer.usingCompositionFallback` after the frame to detect this. Eligible frames return to WebGL. A bare `WebGLRenderer` has no automatic Canvas fallback.

Arbitrary legacy world objects and composite map resources inside containers remain unsupported. The experimental trait renderer stays separate from the published implementation.

### Aligning two scans

Open **Image comparison** (`/#compare`). Move the divider over the foam, then toggle **Align prints**. With alignment off, the second scan is resized to the first scan’s dimensions. With it on, Atlas fits an affine transform from [12 matching features](../stories/guide/collection.ts) on the two impressions. The control preserves zoom, pan and divider position.

Use `createImageRegistration(points, type)` from `/maps`, `/core` or `/standalone`. Each `source` is an original pixel coordinate. Its `target` is a position in the parent frame. The default affine fit needs at least three non-collinear points. Spread the result into `new WarpedImage({...})` or pass it to `image.setTransform()` to update an existing layer. The [example](../stories/guide/scene.ts) clips the registered scan to the reference frame. The transform changes placement and leaves the source images untouched.

Canvas and its navigator draw the mesh. Pointer hits follow the projected triangles and resource mask. The React WebGL preset uses its Canvas fallback for warped scenes. The static DOM renderer supports unmasked affine tiles only. Use Canvas for nonlinear fits and masks.

**Alignment check.** I matched the bundled Met scans with OpenCV SIFT (7,000 features per image), filtered nearest-neighbour matches at a distance ratio of 0.69 and kept affine RANSAC inliers within 12 pixels. I fitted Atlas to 12 spatially distributed pairs and checked the remaining 1,517 inliers. Median distance in JP1847 pixels went from 25.5 after resizing to 1.8 after registration. This measures agreement on features in this pair of scans. The inlier filter excludes ambiguous matches and does not establish the accuracy of every part of the print.

## Reproducing the measurements

Run `pnpm build` followed by `pnpm benchmark:world`. The script reports samples, medians, p95 and storage counts after three warmups and twelve runs. Pass `--module` with an alternate built entry to compare compatible builds. These are CPU measurements for world operations. They exclude network time, paint and presentation.

The [initial review](refresh-review.md) records the starting point and longer-term work. A shared frame record and browser input-to-paint measurements across refresh rates still need separate validation.
