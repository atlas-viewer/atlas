# Atlas v4 readiness and migration from v3

23 December 2026 · Compared with npm 3.4.0 and checked against 3.3.6 for Manifest Editor.

**Ready for wider canary testing.** The packaging failures and the compatibility regressions from the independent review have targeted fixes. Stable still needs coordinated application releases and real input testing.

## Install and upgrade

React-free installations need no additional packages. React applications must explicitly install the reconciler, even if npm previously supplied it via Atlas 3.4. The React and React DOM versions should match.

| Existing application | Install |
| --- | --- |
| React 18.2.0 | `npm install react-reconciler@0.29.0` |
| React 18.3.1 | `npm install react-reconciler@0.29.2` |
| React 19.2 and later within 19.x | `npm install react-reconciler@~0.33.0` |

Keep using the root entry when you need its renderer presets. For 2D scenes, import from `@atlas-viewer/atlas/canvas` to save about 29 KiB gzipped. The image viewer needs no external IIIF helpers. Legacy Presentation functions still use a global Vault. Their thumbnail implementation now ships as a lazy chunk.

Run `pnpm build` and `pnpm check:packed` to test isolated installs. The [packed checks](../scripts/check-packed.mjs) cover missing optional peers, browser bundling, exact React minimums, strict declarations and mounting with real reconciler versions. The normalized Presentation types and mitt types referenced by polygon-editor 1.0.0 are now installed by Atlas.

## What changes for a v3 user?

I compared runtime names in the published CommonJS builds and TypeScript exports in the ESM declarations. All five existing code entry points remain. The root goes from 157 to 187 runtime names. The only missing runtime name is `pdfScrollZoneController` on root, `/react` and `/standalone`. Its config type is also gone. No names disappeared from `/canvas` or `/allmaps`. The 3.3.6 runtime comparison found the same removal across its four entries. Name compatibility does not guarantee prop or behaviour compatibility.

| Existing use | Migration or check |
| --- | --- |
| `interactionMode="popmotion"` on Atlas or presets | Still accepted for compatibility. You may omit it. Keep the ordinary `controllerConfig`. |
| PDF scroll-zone controller or `interactionMode="pdf-scroll-zone"` | Removed intentionally. Page selection and scroll escape need application policy. A scroll-bound tour covers scripted navigation only. |
| React 17, 19.0 or 19.1 | Outside the declared ranges. Use React and React DOM 18.3.1 with reconciler 0.29.2, or 19.2+ within 19.x with 0.33.0. React-free viewers still work. |
| Existing `Atlas`, `AtlasAuto`, `atlas()`, runtime and world calls | Keep them. Camera handles, new entry points and controlled editors are incremental migrations. Update mocks that implement the entire expanded `AtlasViewer` interface. |
| App-level keyboard controls | Focused interactive viewers now handle arrows, +/−, Home and 0 in explore mode. Set `keyboard={false}` or `keyboard: false` if the host owns those keys. |
| `enableNavigator`, `navigatorOptions`, `homePaddingPx`, `unstable_webglRenderer` | Still accepted. Prefer `navigator`, `homePadding` and `renderer`. New values take precedence. Existing React viewers default to Canvas and continuous scheduling. The new `/core` factory defaults to demand scheduling. |
| Standalone `viewport` and custom annotation painting | An explicit viewport sets Home. Use `initialView` for an opening shot with a separate Home. Box and polygon painting are enabled by default in the standalone factory. Disable them in `rendererOptions` if a separate overlay paints the same marks. |
| Low-level transition handling | A bare `stopTransition()` retains the destination for manual `resumeTransition()` and settles the interrupted move. Use `{ preserveResume: false }` to discard it. Zero-duration region fits apply synchronously. Padded and rotated views can retain fractional coordinates. |
| Static embeds | `renderPreset="static-preset"` remains passive. New `renderer="dom"` embeds are interactive by default. A preset’s explicit interactive setting takes precedence. DOM skips unsupported masks and meshes and reports a recoverable `dom` image error once per resource. Use Canvas for those warps. |
| World membership | `removeChild` tries identity before a nonempty id. Reparenting and viewer removal use identity. |
| Incomplete IIIF data | JSX skips malformed tile levels and tries fixed sizes. The public planner and asynchronous loader retain strict validation. |
| Readiness callbacks | Changing `resourceTransitionKey` and `readyResetKey` together starts one readiness cycle. Track request identity separately from camera completion. |
| `ImageService id width height` | Still valid. Dimensions can now be discovered. Crop is a typed rectangle. Children now render and positioning is applied on the outer object. Check rotated, cropped and offset overlays, especially if compensating for old placement. |
| `useResizeWorldItem` and `DrawBox` | Legacy mouse and touch bindings remain. Directions are typed, and the handler needs a real HTML currentTarget in sketch mode. Prefer `{...getHandleProps('south-east')}` instead of duplicate bindings. DrawBox uses pointer capture, cancels on Escape and skips empty drags. |
| Manual transition tuple reads | Use `createCamera(runtime)`, then `camera.destination() ?? camera.read().viewport`. Public Strand typing is more precise. Avoid reading or casting internal buffers. |

See the [integration examples](v4-integration.md) and [optional polygon editor migration](polygon-editor-migration.md). Keep IIIF annotation interpretation, authentication, media sequencing, document mutations and undo in Vault or the application.

## Product evidence and stable gates

### Drop-in compatibility

The December 2026 comparison used local packages in separate worktrees based on Vault `cb556cd` and Theseus `dff17f9c`. Both started on Atlas 3.4.0. Test this step before adopting new APIs so the upgrade cost stays visible.

| Application | Changes for the drop-in | Result |
| --- | --- | --- |
| Vault | Supply frame options and a scale getter on a test double | 409 tests passed. Reader and polygon screenshots matched the baseline exactly. |
| Theseus | Remove a tuple cast and construct the navigator test double with a canvas | 43 focused tests passed. Both page screenshots and the Hokusai example matched the baseline. |

### Adopting v4

Vault then exposed camera handles, selectors and tours, shared Atlas resize controls and image-level planning, and replaced viewport polling with change listeners. The worktree passed 418 unit tests, 10 offline browser tests, three live IIIF checks and six installed-package tests.

Theseus consumed that Vault package and the same Atlas runtime. It fitted regions against mounted canvas nodes and switched scroll reading and keyboard navigation to camera commands. The reader and workspace selection passed 190 tests. The viewer still reported the same 26 TypeScript errors as the baseline, covering iOS code and absent timeline fixtures. A Chromium page-switch sample showed two complete images across 24 frames with no blank frame or canvas remount. Keyboard reset restored the original canvas pixels.

On the local Hokusai fixture the planner used the advertised 512-pixel tiles. JPEG requests including thumbnails fell from 23 to 8 and payload from 349,653 to 340,170 bytes. Resampling changed within the same image bounds. Total emitted JavaScript across the reader harness grew by 53,307 bytes (0.22%), including lazy chunks. These observations apply to this fixture and build, not to first-load transfer or frame rate.

### Manifest Editor and follow-up checks

A separate Manifest Editor worktree based on `6ba80411` started with Atlas 3.3.6 and Vault 4.1.0. The Atlas-only drop-in passed 308 tests on the original source with the same 40 editor source diagnostics. With the local Vault package and the editor migration, 317 tests passed. The remaining 23 diagnostics also appeared on main. The test harness used source aliases for workspace packages and ran the exhibition tests in their Node environment.

The linked editor needed one compatible IIIF helpers version for the application and Vault. A global override also changed the exhibition player's older parser pairing and broke its imports. Updating the application catalog and using the helpers image-service loader preserved that pairing.

- Theseus now uses the rotated bounds from `runtime.getVisibleWorldBounds()`, matching Vault. Tests cover 45° and 90° rotation, spreads and sidebar resize. The bounds are conservative, so a rotated corner can include invisible content.
- Atlas guards secondary mouse buttons and distinguishes window blur from an input losing focus. Vault pairs key releases with their original editor and keeps the SVG focused after a drag.
- Chromium exercised two Manifest Editor composition panes using Vault's active renderer. A drag released over the other pane stayed with its owner. Enter committed one edit, Escape restored the other and pointer cancellation left the target unchanged. Separate checks covered undo, redo and rotated crop cancellation and confirmation. The harness isolates the components from the Next.js shell and substitutes import and tooltip controls.
- Tests cover editor-generated polygon, polyline and cubic selectors through save, canvas expansion and discard. Arbitrary imported SVG paths and transforms remain outside that guarantee.

The [earlier isolated pilots](../integrations/README.md) target different revisions.

### Before stable

1. Replace local package overrides with published versions. Test installation without overrides and verify a single Atlas runtime and React context. Check callers expecting Theseus navigation to return only `Promise<void>`.
2. Run the complete Manifest Editor shell with its own global shortcuts and import flow. Test Safari, touch and pen on hardware.
3. Exercise rapid page changes, interrupted searches, authenticated tile retry and media persistence across renderer changes. Measure idle work, trackpad behaviour and deep-zoom frame times on hardware.
4. Check a clean checkout includes the package notices, tests and artwork. Run the packed install matrix and agree on entry-point bundle budgets before tagging.

## Bundle cost

Gzipped KiB from the same esbuild 0.25.11 configuration in [the benchmark](../scripts/bundle-size.mjs), restricted to shared imports. React peers, scheduler and IIIF helpers are external. These are individual import costs and cannot be summed.

| Consumer import | npm 3.4.0 | Candidate | Change |
| --- | ---: | ---: | ---: |
| Standalone atlas | 52.0 | 68.2 | +16.2 |
| Canvas AtlasAuto | 74.3 | 88.1 | +13.8 |
| Root AtlasAuto | 74.3 | 117.5 | +43.2 |
| Root AtlasAuto with presets | 101.3 | 117.5 | +16.2 |
| Standalone World | 35.5 | 10.4 | −25.1 |

The root now retains renderer and element registration. Including presets on both sides makes a fairer feature comparison. Canvas-only users can save about 29 KiB by switching to `/canvas`. Profile the methods attached to every viewer before adding more.
