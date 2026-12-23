# Shipping Atlas v4

See the [product follow-up](atlas-product-review.md) for the revised release priorities and proposed consumer pilots.

Consumer review · 12 December 2026 · Atlas `feature/v4-test` working tree based on `4ae2092`

**Implementation update.** The review below records the original findings. The [integration guide](v4-integration.md) covers the resize compatibility fix, camera snapshots, coordinate conversion, polygons and fallback crops added since the review. The packed candidate now runs with React 18 and 19, and its framework-free entry points load without React.

Repeating the staged compiler comparison removed the 11 new resize diagnostics in each affected project. Vault went from 101 baseline diagnostics to 77, the editor stayed at 37 and Theseus stayed at 57. No new diagnostics appeared. Vault main used the dependencies available in the local checkout, including a mismatched polygon editor. These comparisons establish a regression baseline only. Browser checks against correctly pinned hosts remain a release gate.

**Recommendation — prepare a canary, hold the stable release.** The viewer is useful enough to put in front of downstream maintainers now. The strongest reason for a major release is that those maintainers can stop managing camera transitions, pixel conversions and renderer lifetimes. The three integrations still have to do all three. There is also a confirmed resize-handler incompatibility in two integrations.

A good v4 outcome is that a team can build a deep-zoom viewer without seeing a Runtime, and a team implementing an editor can extend that same viewer without depending on private fields. Judge the release by the code we can delete from a migrated consumer and by the behaviour we preserve.

## 1. What the applications actually need

| Workflow | Existing v4 leverage | Remaining work | Owner |
| --- | --- | --- | --- |
| Open a canvas, restore a view, respect visitor input | `initialView`, `readyResetKey`, `onReady`, camera promises | Associate loading, first fit and cancellation with the same scene | Atlas, with the app providing the scene key |
| Pan, zoom and restore across tools | `camera.read()`, `subscribe`, `useCameraState`, `stop()` | Distinguish the view on screen from an in-flight destination, expose orientation and user intervention | Atlas |
| Report the visible part of a canvas | `toWorld`, `toScreen`, `sceneBounds`, `fit(node)` | Object-local transforms and clipped visible area | Atlas geometry, Vault resource IDs |
| Resize an annotation, page or painting | `AnnotationEditor`, `useResizeWorldItem`, `HTMLPortal` | One tested pointer lifecycle with replaceable handles and constraints | Atlas interaction, app commits |
| Polygon tools, comments, annotation requests | Shared camera and input | Gesture ownership, screen units and cancel reasons | Atlas supplies primitives. Vault and the polygon editor own tools and data |
| Labels, popups and side panels | `HtmlAnchor`, `AnnotationPopup`, `HomeInset` | Let third-party positioning code consume projected bounds | Atlas geometry, app UI |
| Navigate a sequence or story | `ImageLayout`, `camera.tour`, scroll binding, preload utilities | Progress at chapter boundaries and abortable viewer-level prefetch | Atlas motion and loading, Vault sequence semantics |
| Compare two IIIF canvases | `Comparison`, `ComparisonDivider`, `compareImages` | Group registration, overlap and crop in a common frame | Atlas geometry, Theseus source selection |
| Open georeferenced images | `/maps`, `/map`, `/allmaps` | Reuse validated control points and masks without requiring a map viewer | Atlas |
| Manifest navigation, authentication, editorial state | Existing consumer services | Keep control of source selection, credentials, undo, persistence and UI | Applications and Vault |

The most useful test for moving code is whether Atlas alone knows the answer. It knows the exact frame, scale, clip chain and active gesture. It cannot decide which canvas is next, how to author an annotation or when an edit should become a saved document change.

## 2. Findings by consumer

Source references below are relative to the named checkout. Vault links use the reviewed main commit because the local working branch differs.

### Theseus Viewer — the test for a long-lived viewer

Reviewed `stephenwf/theseus-workspace/packages/theseus-viewer` at `948388a0`. [The viewer dependency](../../../stephenwf/theseus-workspace/packages/theseus-viewer/package.json#L124) is a PR build at `f6f2c8a` reporting 3.3.6. Theseus Components also pins that build. The viewer uses Vault 4.1.0. Testing against release 3.4 alone would miss the actual upgrade path.

- **The application has written its own camera adapter.** In `src/modules/atlas-viewer/store.ts:443–481` it reads `_lastGoodScale`, inspects `transitionManager.pendingTransition.to` and falls back to the current target. `AtlasViewer.tsx:299–325` repeats the destination calculation. This distinction matters when the reader taps zoom several times during a fit. Replacing every read with `camera.read()` would lose the intended destination. Share one snapshot of the displayed view and expose the pending destination separately. Keep controls that operate in CSS pixels distinct from commands in world units.
- **Opening an image is a race.** `AtlasViewer.tsx:125–156, 495–548` guards the opening region with an image key, a frame callback and a visitor-moved flag. It also keys the viewer by renderer. The new [initial view](../src/viewer-controls.ts#L17) waits for nonzero world dimensions. A previous image, a temporary placeholder or the first child in a spread can satisfy that test early. A late fit must never take control back from the reader. Replace the renderer key with the new renderer prop only after testing the same sequence with a fallback.
- **Prefetch already has the right separation of concerns in outline.** `use-sequence-preload.ts:12–95` probes for an export, owns abort controllers, resolves services and chooses URLs. `AtlasViewer.tsx:581–597` knows when hover or focus signals intent. Keep that knowledge and the credential-aware loader in Theseus. Expose one typed preload operation that uses the mounted viewer's queue, store, cancellation and priority rules. A prefetch must yield to visible tiles.
- **Comparison is a scene operation.** `src/modules/image-comparison/panel.tsx:90–100, 231–317, 475–487` converts picked points, aligns two canvas subtrees, limits the view to overlap and mounts separate Vault contexts. The new [two-image factory](../src/comparison.ts) is useful for the guide. Flattening two compound canvases to JPEGs would discard tiled resolution, layers and application context. Keep the lower-level comparison API first class. Extract registration and overlap calculations so they accept scene groups.
- **Georeferencing is duplicated in the opposite direction.** `src/helpers/georeference-image-overlay.ts:1–46` parses an SVG mask, translates transformation names, calculates extents and builds a transformer. Theseus puts a basemap into image space. Atlas's historic-map demo puts imagery on a map. Share the annotation decoder, validation and transform in both directions. Keep the choice of base layer and projection with Theseus.
- **SVG editing is already an extension use case.** `src/modules/atlas-viewer/components/SVGAnnotationEditor.tsx:53–55` converts client coordinates, then subtracts the canvas origin. That shortcut assumes translation only. A public client-to-local conversion for a named scene object is a higher-value addition than a second polygon editor.

**First migration slice.** Keep the existing store interface. Implement its scale, zoom, pan and fit operations through the public camera. Move renderer selection next. Run the Astro site, embed, headless export and library builds, including the matching Theseus Components dependency. Test A → B → A on a slow connection, visitor pan before first paint, then a renderer change during a comparison.

### IIIF Manifest Editor — the test for precision and ownership

Reviewed `digirati-co-uk/iiif-manifest-editor` on `feature/assistant` at `344a054a` with local changes. `pnpm-workspace.yaml:30–38, 61–66` pins Atlas 3.3.6 and Vault 4.1.0. The catalog and overrides both matter. The references below are in `packages/editors/src/components/CanvasPanelViewer/`.

- **Changing the canvas can move the camera accidentally.** `CanvasPanelViewer.tsx:153–209` compensates when the origin changes, waits for the world to grow, installs an explicit home rectangle and fits once. The editor knows the logical page bounds, which can differ from the paint extent and the handles. Atlas should accept a home target independent of world extent and preserve a chosen local point across a batched geometry edit. Test dragging the top-left edge while zoomed. The artwork under the pointer should stay put.
- **Three resize jobs share one gesture.** `components/ResizeWorldItem.tsx:25–29, 76–204` wraps the Atlas hook. `components/CanvasResizeEdges.tsx:25–31, 85–98` implements its own projection, screen-sized controls, upper-edge avoidance and drag deltas. `components/Annotations.tsx:39–60` uses draw and highlight primitives. Share capture, delta conversion, preview, commit and cancel. Allow different handle renderers, minimums, aspect locks, snapping and permitted bounds. A page resize can change sibling positions and deserves one undo step. A region resize changes a selector. Atlas should never conflate the two commits.
- **The local SVG path is live.** `components/InternalRenderCanvas.tsx:103–105` → `RenderAnnotationEditing.tsx:88–92` → `SVGAnnotationEditor.tsx`. An apparently duplicated `hooks/use-resize-world-item.ts` has no internal import found. The active resize wrapper imports Atlas. Check public deep imports before deleting the local file. Replacing the SVG path with the new rectangle component would lose capabilities.
- **React context is a real integration cost.** `components/AdditionalContextBridge.tsx:1–70` bridges mode, controls, layout, translations and editing state across a custom reconciler. Atlas should document which children run in React DOM and which run in the scene root, and offer an explicit mechanism to bridge selected providers. Vault can supply its own provider list. Keep HTML toolbars and dialogs in the application's DOM tree whenever possible.

**First migration slice.** Port one resize wrapper and one page-edge interaction in the existing workbench. Compare mouse, pen and touch, a scrolled page, Escape, lost capture, Shift, a crossed corner and undo. Verify one commit on release, zero commits on cancellation and no pan while dragging. Then migrate page fitting. Keep manifest mutation, modes and history in the editor.

### React IIIF Vault main — the test for a reusable integration

Reviewed [main at dbb49f2](https://github.com/digirati-co-uk/react-iiif-vault/tree/dbb49f2) from a Git snapshot, verified against the remote branch. Version 4.1.1 declares Atlas `^3.4.0` and develops against 3.4.0. Its peer range excludes Atlas 4. The two applications currently specify Vault 4.1.0, so migrating main alone will not migrate them.

- [CanvasViewer](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/canvas-panel/CanvasViewer.tsx#L72-L166) uses the lean Canvas entry, derives scale from the layout, supplies a preset and passes the runtime to the store. Keep this import working with the other public entries. A second copy of the runtime, registry or React context is a functional bug even if it renders the same image.
- [The store](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/canvas-panel/context/atlas-store.ts#L684-L844) binds layout and frame hooks to read a private scale and implements directional navigation by constructing new regions. Use a camera selector for scale and explicit pan commands with documented units. Preserve the request ID checks, polygon clock flush, target generation, metadata and completion events. The store is serving an authoring protocol as well as viewer state.
- [Canvas visibility](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/hooks/useInternalSetCanvasViewports.ts#L7-L71) polls every two seconds by default, intersects axis-aligned rectangles and writes the same accumulating object to the store inside the loop. A small immediate Vault fix is to publish once after the loop, including an empty result. Atlas should supply a viewport-driven, clipped local visibility query. Vault maps results to canvas IDs and controls how often they are persisted.
- [Popup placement](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/canvas-panel/render/HighlightAnnotation.tsx#L114-L149) includes Floating UI offsets, flipping, shifting, fitting inside large highlights, dismissal and context bridging. Use the Atlas popup for simple labels. Offer a virtual reference with a projected rectangle and update subscription for custom popovers. Avoid adding Floating UI or focus management to the base viewer.
- [Viewport tours](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/hooks/useViewportTour.ts#L69-L180) and [scroll progress](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/hooks/useViewportScroll.ts#L15-L54) duplicate timeline maths and frame scheduling. Atlas can own interpolation, seeking and playback. Preserve Vault's annotation ordering, external progress, looping, entry and exit semantics. Atlas's nearest chapter index changes halfway between stops. That is a different event from entering a narrative segment.
- [Image services](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/canvas-panel/scene/ImageService.tsx#L39-L118) resolve preferred formats, targets, incomplete metadata and authentication. Atlas should consume resolved descriptors, crop, display size and request policy. Leave Presentation 3/4 normalization, choices, time, media synchronization, authentication prompts and cache identity with Vault.

**First migration slice.** Start here because both applications consume Vault. Retain its external store API. Replace its private scale read, viewport polling and resize bindings behind that API. Make an opt-in build available against both supported Atlas versions before changing peer ranges.

## 3. What blocks a stable release

### A. Resize is a real source and runtime break

[Atlas's hook](../src/modules/react-reconciler/hooks/use-resize-world-item.ts#L25-L34) still returns a function named `mouseEvent`. It now requires a pointer ID and calls `setPointerCapture`. [Atlas's own handles](../src/modules/react-reconciler/components/ResizeWorldItem.tsx#L53-L72) use pointer events. [Vault's handles](https://github.com/digirati-co-uk/react-iiif-vault/blob/dbb49f2/src/canvas-panel/components/ResizeWorldItem.tsx#L73-L201) and the editor wrapper still use mouse and touch handlers. A mouse event cannot supply the required pointer ID, and a touch event does not satisfy the primary-button check. Loosening the TypeScript signature would mask this defect.

In scratch compiler hosts, changing the following bindings on the move surface and eight directional handles eliminated all eleven newly introduced diagnostics in each consumer.

```diff
- onMouseDown={translate}
- onTouchStart={translate}
+ onPointerDown={translate}
```

For a published major, expose a handle-props getter so consumers can spread the required handlers and touch-action style. Document pointer capture, cancellation on tool changes and disposal. Support a temporary compatibility adapter if a single Vault release must support both versions. Do not bind both event families to the same gesture. Before a stable release, run real drags on touch hardware and a mouse in both hosts. The compiler test cannot prove that dragging works.

### B. Camera ownership is incomplete

The new [camera](../src/viewport-camera.ts) is the best part of this API pass. Finish it before adding more controls.

1. Specify that `read()` means the presented frame. Provide an optional destination snapshot for queued commands and a way to observe interaction start and end. Include flip alongside rotation. Make sure the public camera can represent restored orientation.
2. Keep `zoom` home-relative. Rename or precisely document `zoomPercent` as world scale × 100. For example, if home fits at 0.2 CSS pixels per world unit, the same view has zoom 1 and zoomPercent 20. Neither value describes native image pixels inside a scaled, cropped scene without the image transform.
3. Distinguish creation, geometry available, first meaningful pixels, settled visible tiles and failure. Give each event a scene identity. Consumers need to cancel a pending fit or preload when the scene changes, even if the same host and runtime survive.
4. Define what happens on a resize during a transition and after measured insets change. Preserve a zoomed reader's local anchor. Only automatically refit when at home. Test a delayed layout change and an interrupted fit with reduced motion enabled.

Illustrative API below. These names are proposals, not available exports.

```ts
const current = camera.read();
const intended = camera.destination() ?? current;
const local = viewer.geometry.clientToLocal(page, event.clientX, event.clientY);
const visible = viewer.geometry.visibleRegion(page);
```

Return a polygon plus bounds for a rotated or clipped visible region, and an explicit empty result when fully hidden. Restrict the first implementation to affine scene nodes. A nonlinear map warp can have several valid inverse solutions and needs its own contract.

### C. Decide which public surface developers should learn

The [package](../package.json) now has fourteen code entries. That can be useful for bundlers. It should still take one decision to start a project.

| Intent | Teach first | Policy for v4 |
| --- | --- | --- |
| JavaScript viewer | `atlas` from `/standalone` | One viewer lifecycle and one camera |
| React 2D and IIIF | `AtlasAuto` from `/canvas` | Same controls and units, React manages teardown |
| React with engine switching and extended scene elements | Root package | Register extensions explicitly, test for side effects after bundling |
| Build and transform scenes | `/scene` | No mounting required |
| Optional geographic, comparison, editing and diagnostic features | Feature imports | Keep feature-specific code out of the common viewer |
| Low-level authoring integrations | Documented runtime extension interfaces | Preserve existing escape hatches through migration |

Specific decisions before tagging a release candidate:

- [`createViewer`](../src/core.ts) wraps `atlas`, adds an overlay, owns a store when needed and exposes `append`, `goHome`, `dispose` and its own `AtlasViewer` type. The [standalone viewer](../src/atlas.ts) uses a different options layout and has `destroy` and `camera.home`. Document which policies differ. Keep one canonical handle and make the wrapper a compatibility factory or an explicit preset. Avoid a third vocabulary in renderer viewers.
- Keep `/map` for a mounted map and `/maps` for utilities if existing consumers rely on those paths. Explain the distinction alongside `/allmaps`. Show when to use `/react` for a host-owned DOM shell versus `/canvas` for the normal viewer. Mark every entry stable, advanced or experimental.
- Keep runtime and scene classes available to integrators. Publish a supported extension surface for drawing, subscriptions, coordinate conversion and resource ownership. Mark internal state such as `_lastGoodScale`, strand offsets, `__host` and pending transition fields private to the implementation. Deprecate an escape hatch only when a consumer can perform the same task through the replacement.
- Scope v4 to the TypeScript package that actually builds from [these entry points](../tsdown.config.ts). Keep the clean-object experiment, native implementations and research prototypes out of the semver promise. Use the experiments to inform implementations behind tested contracts.

### D. React peer declarations and package identity

The package accepts React 17+ while [AtlasAuto](../src/modules/react-reconciler/components/AtlasAuto.tsx#L18) uses `useId` and [the camera hook](../src/modules/react-reconciler/hooks/use-camera.ts#L82) uses `useSyncExternalStore`. The declared lower bound is untenable without shims. A permissive reconciler range also fails to identify working React/reconciler pairs.

Start with the React 19 and reconciler 0.33 pairing used by the target ecosystem. Retain React 18 only if its matching reconciler passes the same fixtures. Test production and StrictMode development builds. Test a clean install of the packed library without React, React DOM or a reconciler for JavaScript users. A copied distribution that loads without React proves the module graph, while a fresh install also checks peer resolution and automatic peer installation. Evaluate optional peer metadata for the React-only dependencies, with explicit installation instructions for React users.

Exercise a single tree where an application imports the root, Vault imports Canvas and an extension imports a feature module. Check that contexts, constructors and the element registry have one identity. Repeat under pnpm with real peer resolution, and verify ESM and CommonJS. Remove the Theseus `src/atlas-jsx.d.ts` augmentation in a test fixture to prove that [the package declarations](../src/modules/react-reconciler/types.ts#L177-L188) supply the intrinsic elements consumers require.

### E. Image parity and failure semantics

[ImageService](../src/modules/react-reconciler/components/ImageService.tsx#L37-L66) takes the legacy loader when given a sized URL without a timeout or fallback. Adding a timeout selects another discovery path. The plain-image branch passes placement and output dimensions to AtlasImage without passing crop coordinates. An off-centre crop could therefore show the complete fallback image squeezed into the requested rectangle. This is a source finding to reproduce, separate from the compiler-confirmed resize break.

Require one test matrix for service URL, preloaded Image API 2/3 metadata, tile failure, plain preview, credentialed loading, abort and retry. Verify identical page geometry across React and JavaScript and a corner crop with visible landmarks. A lower-resolution fallback needs its own pixel transform. Failure reporting should distinguish discovery, transport, decoding, GPU upload and user cancellation. A failed service request should not trigger a persistent renderer downgrade.

## 4. Performance and size

Prioritise viewer lifetime over isolated constructor benchmarks. The most likely avoidable work in these consumers is per-frame state publication, full remounts, duplicate service requests and rebuilding scenes during a drag. These are hypotheses until profiled in the hosts.

| Scenario to record | Measures and release criterion |
| --- | --- |
| Static image at rest, with popup and navigator | Frame callbacks, store writes and background requests. Demand mode returns to sleep once work settles |
| Slow A → B → A sequence with hover preloads | URLs, concurrent requests, cancelled work, first useful pixels. Visible requests win and old results never replace the active scene |
| 10,000 regions and one active edit | Input-to-paint p50/p95, missed frames, scene writes and React commits. Only the active region previews during a drag |
| Deep IIIF fling with an inset and overlay | Frame-time distribution at 60 and 120 Hz, main-thread stalls, decoded bytes and tiles. Compare against the pinned Theseus build on the same device |
| Repeated renderer swaps, context loss and unmounts | Camera drift, live listeners, canvases, resource ownership and retained memory after settling. No accumulating viewer-owned resources |
| Two-page spread, rotated and clipped | Round-trip local coordinates, visible areas and popup error. Compare picking to painted pixels, including a reflected view |

Use local fixtures for repeatable release checks and a separate live-provider smoke run. Record device, browser, DPR, cold/warm cache and workload. Set numeric budgets from pinned baselines before interpreting results. One frame is about 16.7 ms at 60 Hz and 8.3 ms at 120 Hz, including the browser's own work.

[Existing gzip measurements](bundle-size.md) put the refreshed standalone viewer at 67.2 KiB and React Canvas at 86.9 KiB. The full React entry costs 116.2 KiB. Some older root bundles lost their preset registrations, so the like-for-like full preset comparison is 112.8 → 116.2 KiB over the last API pass. Track named imports and a real bundled Vault viewer. One root import anywhere in an application may undo the savings of choosing Canvas elsewhere. Keep browser-only demo dependencies and generated example downloads out of the published library.

## 5. Compatibility experiment

I compared direct Atlas imports using temporary TypeScript path mappings against staged declarations, leaving consumer files and installed packages untouched. I used the consumer's dependencies for both sides of each comparison. The candidate was the local Atlas build, still labelled 3.4.0. The old Vault baseline was a fresh build of Atlas commit `4ae2092`. The other baselines came from installed distributions. These are diagnostic counts, not counts of product bugs.

| Consumer and baseline | Baseline | Candidate | Candidate after scratch resize migration | What changed |
| --- | ---: | ---: | ---: | --- |
| Theseus Viewer · PR build `f6f2c8a` | 57 | 57 | — | Identical output, including pre-existing generated iOS code errors |
| Manifest Editor · `packages/editors` · 3.3.6 | 37 | 48 | 37 | All eleven new failures were resize bindings |
| Vault main · 3.4.0 | 101 | 88 | 77 | 24 previous diagnostics disappeared, including JSX element errors. Eleven resize errors appeared |

**Why the deltas matter.** A lower total error count in Vault concealed a breaking change. Compare file, position and code as well as totals. The scratch port removed duplicate touch bindings and switched mouse handlers to pointer handlers in memory. It introduced no new sampled diagnostics against either baseline.

**Limits.** Theseus used the project's native TypeScript compiler, existing generated files and an extended config preserving its source alias. The editor and Vault used TypeScript 5.9.3, their project configs and skipped declaration checks. Vault source came from a clean main snapshot using dependencies installed for the other checkout, including mismatched polygon-editor types. I did not reinstall the three workspaces, type-check every editor package, or run each host in a browser. Staging declarations cannot establish bundler deduplication, peer compatibility, input correctness or performance. Treat this as a way to prioritise release work. Require clean packed-package fixtures before claiming compatibility.

## 6. Release plan

### Canary · prove the upgrade path

1. **Freeze the proposed public surface.** Produce an export and declaration diff from 3.4 and the Theseus PR build. Publish the supported imports, major changes and migration recipes. Identify defaults for input, frame scheduling, motion, padding and zoom. Avoid renaming working APIs during the pilot.
2. **Fix the resize contract first.** Provide the pointer migration and a working example with custom handles. Decide whether to support older consumers through a compatibility wrapper. Port Vault and the editor in separate candidate branches. Check real mouse and touch before marking this done.
3. **Build a genuine prerelease artifact.** Give the package a unique `4.0.0-alpha.N` identity. Use the same packed artifact for all hosts. Verify entry resolution, CSS/DOM overlays, JSX types, shared contexts and a React-free install. Use a prerelease channel. Keep 3.x available to existing users.
4. **Pilot Vault, then the editor and Theseus.** Use the correct dependency pins in each host. Verify that there is one effective Atlas instance in a viewer. Test Vault 4.1.0 consumers independently from Vault main. Widen Vault's peer range only after a dual-version fixture passes, or release a separate compatible adapter.

### Release candidate · close the integration gaps

5. **Stabilise three extension points.** Camera snapshots with destination and interaction semantics, a scene-scoped initial fit that yields to input, and local projection/visible-region geometry. If any must wait, keep and explicitly support the corresponding existing low-level path for v4. Do not force callers to reach into private fields.
6. **Prove image and renderer parity.** Include a cropped IIIF fallback, auth retry, presented-view preservation on renderer switch, a clipped popup, a two-page spread and a compound comparison. Reuse a deterministic fixture per behaviour in the guide and the browser suite. Include one keyboard-only pass and reduced-motion settings.
7. **Make the release checks repeatable.** The current [workflow](../.github/workflows/build-test.yml) already builds, checks standalone and React graphs, runs unit tests and builds the guide. Add `check:examples`, package lint, named-import size checks, the supported React matrix and installed consumer fixtures. Exercise the actual tarball in a browser. Save traces and screenshots for regressions.

### Stable · explicit go/no-go

Ship when each of the following is true.

- A clean consumer fixture for each integration builds and has no unexplained new errors. The published peer ranges match the tested versions.
- A release owner can reproduce the resize, delayed navigation, rotated picking, comparison and renderer recovery scenarios with the packed candidate.
- Idle, deep-zoom, memory and named-import measurements are recorded alongside the previous build. Any regression has an owner and an explicit decision.
- The guide names a recommended entry for each use case. The migration guide covers old handler bindings, zoom units, readiness, renderer defaults, context sharing and disposal.
- Each host can revert its dependency changes independently. No saved selector, manifest or alignment format depends on v4 internals.

**Defer to 4.x.** A full polygon authoring suite, a shared application store, a general manifest or timeline player, another renderer rewrite, and complete parity with every Floating UI placement rule would expand the release without resolving the observed blockers. Useful follow-ups include a virtual popup reference, advanced tour callbacks, composite comparison helpers and service-independent Allmaps decoding.

**The first pull request I would open** would contain one consumer-shaped resize fixture, typed handle props, cancellation tests and a short migration example. It would address a failure reproduced in two applications and establish how all subsequent v4 work should be measured.
