# Atlas refresh review

11 December 2026 · TypeScript library, React bindings and experimental runtime

**Build on 3.4.0.** Bring over the v4 lifecycle, resource ownership and composition work in separate changes. Keep one production scene model. The most immediately useful optimization is in scene construction, and the highest correctness risk is the relationship between live objects, their typed-array views and their paint order.

## Scope and evidence

I reviewed the working checkout (`feature/diffs`, `f6f2c8a` plus local changes), the local `origin/main` snapshot (`4ae2092`, 3.4.0), and `feature/version-4` (`fe35e1a`). Main and v4 have 76 and 10 unique commits respectively. V4 references below refer to that branch. The newer Swift reference was Theseus `ios/v1.1` at `a9db082b`, under `packages/theseus-viewer/ios/Packages/AtlasViewer`. I read its implementation for design ideas only.

- Vitest passed 714 tests with 8 skips on each of the checkout and main. V4 passed 328 with no skips. The suites have different coverage. The current skips are in the experimental generic-object and container tests.
- Both snapshots built with tsdown. V4's Node 18 pin failed on the build tool's `node:util.styleText` import. A fresh install and build under Node 26 succeeded. Align the pin and CI on a tested supported runtime.
- Plain `tsc --noEmit` on the checkout and main reported 71 diagnostics each. Main had 38 in tests, 11 in stories, 2 in clean-objects and 20 in modules. Examples include the unresolved `src/standalone` import in [CompositeRenderer](../src/modules/composite-renderer/composite-renderer.ts#L9) and incompatible navigator frame signatures. V4's production typecheck passed with a narrower scope. Adopt separate production, test and example checks, covering every published entry, plus packed ESM and CJS consumers without React.
- I used temporary copies for the builds, extra failure probes and prototype. I did not run browser, device or GPU benchmarks. V4's checked-in Chromium observations are useful historical data. Its 10,000 boxes are batched inside one container, a different workload from 10,000 independent world children.

## Reproduced defects

| Priority | Reproduction and impact | Recommended change |
| --- | --- | --- |
| High · main | Create a [World](../src/world.ts#L347) with capacity 2 and insert a third object. Set the first object's left edge to 42. The world's corresponding coordinate stays 0. With default capacity the first split occurs at 101. Culling and world bounds can disagree with the object. | Rebind live views on growth as v4 does. Cover translation, culling, hit tests and bounds across two growths and a removal. Retain Float64. |
| High · both | Append one unnamed object. Call [removeChild](../src/world.ts#L223) with a different unnamed object. The live object disappears because the fallback matches the empty ID. A stale cleanup can also delete a replacement with a reused ID. | Use identity for removal. Offer explicit ID lookup with documented uniqueness rules. Test repeat removal and late cleanup. |
| High · main | Append A and B, then [insert C before B](../src/world.ts#L251). Order becomes C,A,B. Reinserting an existing child can also duplicate a slot. Nested [WorldObject.insertBefore](../src/world-objects/world-object.ts#L256) ignores existing children. | Port v4's move semantics at both levels. Locate the anchor in paint order after detaching the moving child. Exercise keyed React reorders, hit priority and sparse slots. |
| Medium · main | Register two [layout subscribers](../src/world.ts#L503). Call the first disposer twice. The second disappears because splice receives -1. | Copy v4's guard or use independent subscription handles. Apply the same idempotence contract to viewer cleanup. |
| High · v4 | In the demand-runtime fixture, start a 500 ms linear transition from x=0 to 10 after sleep. Invoke the next callback at last frame + 2,000 ms. The camera ends at **40**. The scheduler includes idle time and the easing input reaches 4. | Anchor elapsed time to animation start, retain main's progress clamp and test the first frame after sleep, tab suspension and interruption. Clamping alone still skips a newly started animation. See v4 `src/renderer/runtime.ts:1304` and `src/modules/transition-manager/transition-manager.ts:58`. |
| High · v4 | Create a one-unit-wide WorldObject at x=2²⁷. Main reports width 1. V4 reports 0 because both edges round to the same Float32 value. | Keep [main's CPU precision](../src/utility/precise-dna.ts#L6) through transforms and hit tests. Convert camera-relative coordinates at GPU upload. Replace the Float32 type assertion with an accurate shared buffer type. |
| Medium · experimental | Render once, increment target coordinates 1 and 3 in place, render again with no pending flag. Only one frame finishes. [lastTarget aliases target](../src/clean-objects/runtime/render.ts#L64), so the dirty check compares the array with itself. | Copy the prior target or use a revision number. Preserve this as a test if retaining the prototype. |

## Performance opportunities in order

### 1. Grow scratch storage by capacity

[World.appendWorldObject](../src/world.ts#L357) allocates a fresh visibility array on every append in both versions. In main, 10,000 insertions request 5 × 8 × (1 + … + 10,000) = **2,000,200,000 bytes** of cumulative scratch storage. Only 400,000 bytes of live coordinates are needed at the end. Cumulative allocation is different from peak memory.

I changed only the scratch allocation in a temporary main build to the following.

```ts
if (this.filteredPointsBuffer.length < this.points.length) {
  this.filteredPointsBuffer = dna(this.points.length);
}
```

Three alternating Node 24.24 runs timed only the append loop. Main took 264, 218 and 360 ms. The prototype took 9, 6 and 17 ms. These are small-sample local timings, not a frame-rate prediction. Reproduce with each built standalone entry using the following loop.

```js
const world = new World()
const objects = Array.from({ length: 10_000 }, (_, i) =>
  new WorldObject({ id: String(i), width: 5, height: 5, layers: [] })
)
const start = performance.now()
for (const object of objects) world.appendChild(object)
console.log(performance.now() - start)
```

Ship this with the live-view fix. Then address [addLayers](../src/world-objects/world-object.ts#L639), where adding children individually repeats membership scans, concatenation and scratch allocation. Provide bulk insertion with normal ownership rules. V4's batch coalesces bounds work but still performs a linear child lookup per append. Both worlds retain holes indefinitely. Benchmark 50,000 replacements with 100 live children and verify cost follows live size. Reuse slots only after detaching the removed object's array view and invalidating stale handles.

**Prototype validation remains open.** Three full runs with the change had 1, 3 and 6 failures in different combinations of warped image, zone wrapper and GeoJSON React tests. The first two affected files passed all 38 tests together on a focused rerun. The [zone wrapper](../src/__tests__/modules/react-reconciler/zone-wrapper.test.ts#L53) and [warped image](../src/__tests__/spacial-content/warped-image.test.tsx#L551) helpers use fixed timer delays to wait for React. Replace these with commit or effect signals, then run matched baseline and candidate trials. The results do not establish whether the optimization caused those failures. No prototype change is included in the library.

### 2. Stop idle work safely

[Runtime.render](../src/renderer/runtime.ts#L1458) schedules another animation callback even while idle. The ordinary early return also occurs after subscriptions, frame hooks and pending checks. Multiple mounted viewers multiply this work. Port demand scheduling for managed viewers with explicit wakeups for input, resize, tile completion, fades, transitions and React commits. Keep continuous mode for custom frame hooks and callers mutating buffers directly. Handle rejected [scheduled updates](../src/renderer/runtime.ts#L1672), suppress late completion after disposal and avoid retrying permanent failures every frame.

Keep main's [transition completion assignment](../src/modules/transition-manager/transition-manager.ts#L295). V4's applyTransition accepts defaults.callback but never assigns it to pendingTransition. The callbacks that clear lastZoomTo, lastGoToRegion and isConstraining can therefore be lost. Test completion and interruption followed by a resize.

Measure callbacks separately from paints. Require zero of both after settling with no continuous hooks, one queued callback for many invalidations, and correct motion after sleep.

### 3. Put a budget on WebGL and unify request ownership

Main's [Canvas cache](../src/modules/canvas-renderer/tile-canvas-cache.ts) already protects visible tiles and trims to a soft 64 MiB budget. Both normal renderer request pools disable secondary image retention. Preserve these wins. [WebGL image hosts](../src/modules/webgl-renderer/webgl-renderer.ts#L541) retain textures by tile until host disposal or reset. A long pan across one mounted pyramid can keep accumulating GPU resources.

Port v4's active-texture protection, eviction and explicit terminal cleanup first. Test pan away and back, context loss and repeated mounts. Count resident bytes, peak active bytes, reloads and deleted textures. V4's defaults allow 128 MiB decoded plus 256 MiB per backend before active exceptions. Tune the combined budget by workload. Share in-flight work across navigator and renderers with compatible request options. Keep decoded retention configurable and distinguish a borrowed store from one owned by the viewer.

V4's `image-resource-store.ts:220` sorts the queue on every pump, even when all slots are busy. Start by skipping work when saturated. Theseus Swift's `ImageRequestPool.swift:235` separates visible and speculative work, caps prefetch and compares priority plus distance bands before rebuilding. Test rapid direction changes and starvation before introducing a more complex queue.

### 4. Reuse selection and geometry

[World](../src/world.ts#L525) scans for visibility and rotated objects for paint and scheduled work. Active zones also use repeated array membership checks. Cache rotated bounds and zone membership on mutation. Share broad-phase candidates by scene revision and viewport while keeping distinct rules for hits, fades, comparisons and scheduling. Preserve the existing specialized box selection path. Benchmark dense and sparse scenes before adopting a spatial index.

V4's `src/world-objects/container.ts:257–379` gives painting, hits and updates a common transform traversal. Keep that design. It rebuilds transformed clip polygons per paint, visits children outside a partially intersecting clip and repeats traversal for updates. Cache clip geometry per ancestor per frame, narrow the local selection region by the clip and reject off-screen subtrees. Use exact polygon checks for rotated hits. Swift's `RenderFrame.swift:58` groups paints and requests. A similar internal frame record would let Atlas inspect selected work without forcing each renderer to rediscover it.

## Public API and package size

1. Keep [atlas(), atlas.image() and atlas.iiif()](../src/atlas.ts) as the imperative front door. V4 adds createViewer with different defaults, element ownership, resize behavior and disposal names. Implement one internal mount path for imperative and React hosts. Keep destroy() idempotent, with dispose() as an alias if needed. Preserve caller-owned canvases, cancellation before mount and explicit control over ResizeObserver.
2. Add typed viewer methods for camera reads, fit, coordinate conversion, subscription, invalidation and batched scene edits. Route them through the existing runtime. Keep raw runtime and world access for advanced callers. Document screen CSS pixels, backing pixels, world units and child-local units on each boundary. Give imperative patches and full React prop replacement distinct semantics, as v4 containers do.
3. Preserve the root, /standalone, /canvas, /react and /allmaps paths. V4's export map drops three of those, and its /core lacks the current atlas factory, comparison helpers and newer map APIs. Introduce narrower paths only where consumer bundles demonstrate value. Make React peers optional for standalone installations and test compatible reconciler pairs. Declare a single owner for registering each intrinsic and smoke-test optimized bundles with direct JSX and wrapper components.
4. Treat readiness, visible-tile completion and preload completion as distinct events. Include a scene generation so a prior page cannot report success after replacement. Expose structured errors with stage, retryability and resource identity, while keeping expected cancellations quiet.

I bundled single named exports from the built ESM files using esbuild 0.25.11 with minification, gzip and React, React DOM, scheduler, reconciler and IIIF helpers external. These are incremental library bytes in that configuration.

| Entry and symbol | Gzip bytes |
| --- | ---: |
| Main standalone · atlas | 53,680 |
| Main root · atlas | 53,891 |
| Main root · Atlas | 76,519 |
| Main canvas · Atlas | 76,509 |
| Main root · World | 36,928 |
| V4 core · World | 19,256 |
| V4 core · createViewer | 55,173 |

For this consumer the React canvas path saves 10 bytes. The larger opportunity is understanding why importing World retains so much. Compare the dependency graphs while holding precision, comparison and rotation support constant. V4 lacks features, so the size difference cannot be attributed to architectural improvements alone. Add CI fixtures for a minimal IIIF viewer, React annotations and maps. Check runtime behavior alongside bytes so tree shaking cannot silently remove registrations.

## Structure and experimental code

- Keep the trait experiment as a source of pure helpers and contract tests. Its roughly 4,460 TypeScript lines include a parallel renderer, reconciler and host model. That is maintenance cost. It does not imply those lines ship to consumers. Move [sparse-grid range selection](../src/spacial-content/tiled-image.ts#L19) and [event prop types](../src/modules/react-reconciler/types.ts#L3) into shared production modules before isolating the rest behind an experimental build.
- In [experimental containers](../src/clean-objects/traits/container.ts#L30), appending to a zone reassigns child points despite the ownership comment. The parent can then observe stale bounds. Insertion uses storage position as draw position, and unordered iteration bypasses the order array. [Scheduled updates](../src/clean-objects/traits/scheduled-updates.ts#L17) filter parent points while indexing by child. Test two siblings with opposite visibility, reordered children and membership of multiple zones before reusing these algorithms.
- Extract by responsibility. The checkout's Canvas renderer is 2,215 lines, runtime 1,715, WebGL renderer 1,468 and React Atlas 1,299. Start with shared request priority, cancellation, tile reveal and readiness. Leave texture upload and drawing backend-specific. Move camera math and scheduling out of React lifecycle code as touched. Avoid a parallel replacement hierarchy.
- Adopt v4's local transforms, inherited clipping, opacity and shared hit geometry in an opt-in container. Preserve current comparisons, rotated culling, maps, navigation and precise coordinates. V4 can switch a composed WebGL scene to Canvas to preserve draw order. Report that fallback in diagnostics and measure the real mixed scene before investing in native GPU clipping.

## Suggested sequence

| Change | Evidence required to move on |
| --- | --- |
| 1. Repair world storage, identity, ordering and unsubscribe behavior. Reuse scratch buffers. | Regression tests above, keyed React moves, full suite and separate append, bulk-layer and churn timings. |
| 2. Establish release checks and baselines. | Strict published entries, packed consumers, deterministic React commits, browser fixtures for rotation, comparison, navigation and high zoom. |
| 3. Port demand scheduling and backend budgets independently. | Idle callbacks, first animation after sleep, pan reversal, request cancellations, texture plateau and repeated disposal. |
| 4. Introduce local containers and a shared frame record. | Same hit and pixel results across nesting, clipping, masks, rotation, comparison and fallback. Track p95 input-to-paint and missed frames at 60 and 120 Hz. |
| 5. Consolidate public entry points and isolate experiments. | Existing import fixtures pass, standalone installs without React, and measured bundle changes justify new paths. |

Use the same local tiles, viewport, device scale, camera trace and warm/cold policy for each candidate. Test one large pyramid, a long document with a small visible window, 10,000 annotations on one page, 10,000 top-level objects and a mixed overlay/map scene separately. Record construction, steady-state selection, drawing, request churn and memory independently. This makes it possible to identify which change actually improved the user experience.
