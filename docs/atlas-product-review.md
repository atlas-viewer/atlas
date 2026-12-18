# Atlas v4 in the products

12 December 2026 · Follow-up to the [shipping review](atlas-v4-shipping-review.md)

See the [canary implementation and integration checks](../integrations/README.md) for progress since this review.

**Prepare a canary. Hold stable until a reader and an editor can each delete a piece of integration code and keep their behaviour.** I would pause new drawing tools and viewer modes. The biggest remaining cost is coordinating a change across a mounted viewer, an asynchronous resource and a user's action. A prettier polygon toolbar won't fix a lost edit or a late camera jump.

The first two ports I would fund are **follow a search hit in Theseus** and **crop an exhibition image in Manifest Editor**. The first exercises the hardest shared lifecycle. The second tests whether Atlas is simple enough for a task that doesn't need a manifest. Both are small enough to review against the existing implementation.

## What belongs where

| Layer | Owns | Should be able to stop doing |
| --- | --- | --- |
| Atlas | Scene transforms, camera motion, rendering, resource lifetimes, screen-space hit testing and input capture for one viewer | Interpreting the same image service and resetting the same scene in several independent ways |
| Polygon helper | Shape topology, tools, point selection, draft history | Depending on a particular SVG or viewer to identify the active tool |
| React IIIF Vault | Turning a manifest, canvas, painting, choice, selector or timeline into a scene. Resolving access and mapping edits back to IIIF | Choosing tile levels, repeating rotation logic and maintaining a separate pointer bridge per overlay |
| Theseus | Reading order, search, workspace state, collaboration, comparison documents and framing preferences | Rebuilding scene transforms, using visibility changes as a camera clock and measuring each outline in the DOM |
| Manifest Editor | Drafts, constraints, confirmation, undoable document changes and persistence | Constructing a manifest for one image, listening to every canvas in the window and emulating pointer capture with CSS |

These boundaries are a proposal. A useful test for a new Atlas API is whether it still makes sense for two ordinary JPEGs in two independent viewers. IIIF Image API support earns an optional entry because tile selection is a rendering concern. An annotation request, a manifest sequence and a collaborative edit all need application state. Keep those outside the viewer. Where Theseus and the editor share IIIF conversions, try a pure function in the existing IIIF layer before creating another package or requiring a React provider.

## 1. Follow a search result, then let the reader take over

**Today.** Theseus `core/workspace/viewer-module.tsx:258–315` selects a canvas, converts percentages before dimensions are guaranteed, waits up to three seconds for placement, uses the width ratio for both axes and dispatches a world-space move. A missing dimension can collapse a percentage to zero. Dispatch, timeout and cancellation all resolve without telling the caller which happened. The ratio works for uniform unrotated placements. It cannot describe a rotated child, and the popup has to be accounted for separately.

Atlas already has [point conversion and clipped visibility](../src/core/scene-geometry.ts), [whole-object fitting](../src/core/scene-bounds.ts) and [camera interruption and destination](../src/viewport-camera.ts). Complete the path between these pieces.

1. Theseus owns one cancellable navigation request. Select the page, await valid dimensions and the current mounted node, resolve percentages once and supply clearance in CSS pixels. Return a distinct result for a missing target, timeout or superseded request.
2. Extend the existing fit target to accept a node and local rectangle. Transform its corners through the same clip chain as whole-node fit. Return an explicit empty result for fully clipped content. Keep one path for limits, padding, motion and reduced motion. Preserve the existing camera completion contract.
3. Stop pending restore or search work on manual input, even **before** a fit starts. Stopping the current animation alone cannot cancel a future callback. Keep the reader's current framing if the image becomes sharper later.

**A concrete lifecycle defect.** Theseus `modules/atlas-viewer/AtlasViewer.tsx:536–540` keys the viewer by renderer and passes the image key to both reset props. [Atlas React](../src/modules/react-reconciler/Atlas.tsx#L541) resets readiness in a layout effect, then updates the resource key in a passive effect. [Runtime](../src/renderer/runtime.ts#L494) resets readiness on that change too. In a built-runtime probe with a stub renderer, setting key A, calling the ready reset and setting key B advanced cycle 0 to 2 and called the renderer reset twice. This establishes duplicate invalidation. The number of visible callbacks depends on frame timing. Manifest Editor `CanvasPanelViewer.tsx:423–435` instead remounts by canvas ID, which can hide reuse bugs.

Make a scene change one operation. Coalesce matching legacy updates, keep an explicit same-resource retry, and associate events with a monotonically increasing generation so an old A cannot satisfy a later A. Distinguish **geometry available**, **content presented** and **motion finished**. They can happen in different orders. Use existing node registration, renderer readiness and camera promises where possible. Document what each renderer can actually guarantee. A static renderer's immediate readiness cannot certify detailed image coverage.

**Proof.** Delay A, choose B, return to A, then drag before the delayed placement arrives. Expect one invalidation per change, no stale fit and no jump after input. Repeat with a rotated, clipped child and a sidebar. Reuse Theseus's `performance/atlas` quadrant capture for incomplete switch frames. Record time to first usable image separately, since the capture measures coverage.

## 2. Crop a picture without creating a document

Manifest Editor's registered exhibition preset uses `presets/exhibition-preset/src/right-panels/ExhibitionImageCropEditor.tsx:337–503`. It creates a temporary Vault, clears the inherited Atlas store and wraps a JPEG in a synthetic manifest to request a box through CanvasPanel. That is a strong usability signal for Atlas.

Build the same panel with one image, a controlled draft rectangle and the existing resize handles. Keep a single source-pixel rectangle as the saved value. Convert to the displayed orientation at the boundary. Leave the original editor's conversion and save transaction in place. Check whether the existing [resize hook](v4-integration.md) is enough before adding a controlled selection component. If two ports still repeat the draft lifecycle, expose begin, preview, commit and cancel independently of toolbar UI.

**Proof.** Drag to an edge at 90° and 270°, cancel, reopen, save, reopen again. Compare the actual source region with the existing `image-crop.test.ts` cases. Cancel must leave the document and undo stack unchanged. Saving once must produce one undo step. The parent viewer must retain its camera and selection. Delete the temporary manifest and provider only after parity.

## 3. Make editing safe with two viewers open

The polygon demo now covers drawing, insertion, selection and custom tools. [Owned and borrowed helpers](polygon-editor-migration.md) are both necessary. An application that already owns its SVG, helper, timeline and undo stack should only need an input binding.

* **Scope.** Manifest Editor `CanvasComposition.tsx:356–394` captures a press on any HTML canvas through a window listener. It can interpret coordinates from another viewer as a background confirmation. Release and cancellation share cleanup. Confirm this risk with a two-viewer test. Bind to the viewer root and registered portals, track the winning pointer ID and release it on cancel, lost capture, blur and unmount. Route keyboard input to the focused editor and leave text fields alone.
* **Policy.** [Polygon input](../src/modules/polygon-editor/input.ts) currently uses overlay presence to choose some pointer behaviour, including temporary pen use for insertion. Make the hit decision explicit and testable independently of the renderer. A handle wins over an edge, the actual shape wins over its bounding box, and empty space can pan. Let the host decide whether an outside press deselects, confirms or does nothing. Borrowed helpers must retain their own shortcuts and tool semantics.
* **Persistence.** Editor `useAnnotationEditor.ts:31–44` requests a closed shape for an SVG selector. `AnnotationTargetEditor.ts:80–101` writes polygon or polyline points by joining coordinate arrays. Audit open lines and curves through the parser and serializer before claiming round-trip support. A point list cannot encode arbitrary path commands. Preserve unsupported originals until explicitly converted. Put these fixtures in the IIIF/editor layer.
* **Accessibility.** Give keyboard users a way to select, move, undo and cancel without dragging. Test focus return after closing the tool menu, Escape in an embedded text field and explicit zoom controls when one-finger gestures draw. Expose tool state and commands to the host so an accessible toolbar can share them.

Start by sharing capture and cancellation between one resize handle and one polygon binding. Keep the different hit rules. Avoid a global tool manager. Test an active edit in A while pressing B, a release over a sidebar, a cancelled touch and unmount during a drag. No unrelated edit may finish and no helper may acquire a second clock.

## 4. Ensure the same service renders consistently

There are two independent choices to simplify.

* **Fetch metadata.** The [standalone helper](../src/modules/iiif/standalone.ts) calls the upstream singleton. The [manifest path](../src/modules/iiif/get-tiles.ts) uses the [Atlas loader](../src/modules/iiif/image-service-loader.ts). The [resource API](../src/modules/iiif/image-resource.ts) has its own loading and cancellation path. Document which requests can be shared, who owns an abort and how an authenticated caller supplies a request. Test that cancelling one consumer leaves the other alive and a failed request can be retried.
* **Choose pixels.** Vault main `src/canvas-panel/render/TileSet.tsx:42–158` synthesises tiles for suitable level-2 services. [Atlas JSX](../src/modules/react-reconciler/components/TileSet.tsx#L31) computes unused scale factors and returns an empty tile list when metadata omits tiles. The resource API uses advertised sizes or a single request. An empty tile list can still leave a thumbnail or size layer visible. It does not establish a blank viewer.

Extract a pure image-level planner behind existing APIs. Feed it validated service capabilities and an explicit fallback preference. Return candidate levels and request geometry. Vault resolves access and supplies the image source, Atlas chooses levels and manages decoded pixels. Preserve host-specific previews and opacity. Remove the dead scale-factor loop. Run identical fixtures through JS, JSX and Vault for tiled v2/v3, sizes only, no declared tiles, cropped rotation, denied access and retry. Compare requested regions and rendered coverage. Isolate caches across access contexts.

## 5. Other opportunities, in order of cost

| Journey | Smallest useful change | Verify before generalising |
| --- | --- | --- |
| Read continuously | Replace the visibility-based camera trigger in Theseus `hooks/use-scroll-reading.ts` with camera subscription and use the destination for repeated page presses. Keep direction, overlap and end tolerance in `helpers/scroll-reading.ts`. | Repeated presses during motion, reverse reading, sidebar resize. No new Atlas API required. |
| Return to a saved pane | In Theseus `site/layout/use-layout-viewer-source.ts`, map all four viewport corners into an anchor node's coordinates. Preserve margins and neighbouring pages. Use clipped `visibleRegion` only for questions about visible content. | Reopen a spread in a different aspect ratio. Specify how to preserve scale or contain the old view. Keep anchor, Home and live-room policy in Theseus. |
| Highlight a transcription | Theseus `modules/atlas-viewer/components/RegionMarks.tsx` uses portals, SVG, style observation and layout reads per mark. Try scene boxes with screen-relative outlines. Fix [Canvas integer parsing](../src/modules/canvas-renderer/canvas-renderer.ts#L1366) first so 1.5 and 2.5 px remain distinct. Keep editable or focusable labels in HTML. | Compare layout time, frame time and DOM count at 10, 100 and 1,000 marks. Check hit pass-through and zoomed screenshots. No speedup measured yet. |
| Align two scans | Atlas [registered images](../src/modules/comparison/registered-image.ts) already preserve image identity. Theseus `modules/image-comparison/overlap.ts` intersects independently transformed footprints. Reuse those tests to evaluate a pure convex intersection helper on scene footprints. | Rotated disjoint images with overlapping bounding boxes, touching edges, and a saved alignment. Keep the alignment editor and document model in Theseus. |
| Play timed content | Vault `src/canvas-panel/scene/ComplexTimeline.tsx` keeps media mounted and `src/canvas-panel/render/ComplexTimeline.tsx` connects portal elements to its clock. Preserve media identity across renderer changes or document a stable external host. | Seek during a swap, check one audible stream and one clock, then unmount. Keep playback in Vault. Its separate scene-panel runtime is outside this migration. |

## 6. Reduce the decisions a new developer has to make

The current build exposes 16 executable package entries and 217 distinct runtime export names across them. The namespaces overlap. Export counts measure API surface only. The more important problem is that [createViewer](../src/core.ts) wraps [atlas](../src/atlas.ts) with different option names, host ownership and defaults. Both expose a type called `AtlasViewer`. Renderer switching introduces another factory.

* Teach one JavaScript path (`atlas` from `/standalone`) and one React path (`AtlasAuto` from the root). Show the lighter Canvas path alongside bundle guidance. Give both paths the same examples for scene changes, fitting, cancellation and teardown.
* Define the small common viewer interface from the methods the two ports actually need. Align option names and document who owns supplied stores, nodes, listeners and DOM. Keep explicit renderer construction advanced. Preserve compatibility adapters through the ports and reconcile differing defaults deliberately.
* Keep optional polygon, React, map and manifest dependencies behind their import boundaries. Measure a minimal image, a tiled reader and an editor separately using [bundle fixtures](bundle-size.md). Do not optimise for the size of the export list.
* Turn the two ports into reproducible examples with an intentionally delayed source and an edit that can be cancelled and reopened. Show JS and JSX against the same fixture. Keep the polished tools demo as the discovery surface.

## Release decision

| Order | Exit condition |
| --- | --- |
| 1. Candidate | Give the packed build a v4 prerelease version. Run type, examples, packed-consumer and optional-peer checks in the [release workflow](../.github/workflows/release.yml) alongside build, tests and lint. Publish the tested artifact. Resolve the stale `web` and `build-umd` references to missing files. |
| 2. Reader and crop pilots | Pin the same tarball in isolated host fixtures. Land the single scene reset and local fit tests. Demonstrate the two deletions from sections 1 and 2. Record switch coverage, latency and behaviour on interruption against each product's own baseline. |
| 3. Stable | Pass two-viewer isolation, selector round trips for supported tools, service fallback parity and a Vault media swap. Document unsupported cases, verify React 18/19 and a React-free install, and publish a migration table of old calls, replacements and changed defaults. |
| 4. After stable | Prioritise dense marks, comparison geometry and further shorthand by measured cost and actual repeated consumer code. Defer new packages and renderer rewrites. |

**Evidence and limits.** This review covers the Atlas working tree based on `4ae2092`, Theseus `948388a0` (paths relative to `packages/theseus-viewer/src`), React IIIF Vault main `dbb49f2` and Manifest Editor `34c06c44` (cited files unchanged at main `f3e3a991`). Theseus references an Atlas preview at `f6f2c8a`. The editor pins Atlas 3.3.6 and Vault 4.1.0. Vault main declares Atlas ^3.4.0. These are different baselines. This pass used source inspection, built export inspection and the runtime reset probe. The product journeys above are proposed acceptance tests. Prior compiler comparisons are recorded in the [original review](atlas-v4-shipping-review.md) and do not establish browser parity.
