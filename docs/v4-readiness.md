# Atlas v4 readiness and migration from v3

17 December 2026 · Published `3.4.0` compared with the local `4.0.0-canary.0` tarball. Secondary check against `3.3.6` for Manifest Editor.

**Decision — continue product pilots. Fix the package before inviting broad canary adoption. Hold stable until Vault and the two applications can install and run the same candidate.** The remaining work is mainly distribution, integration and performance. I would freeze new public APIs now.

## Three reproducible packaging failures

1. **An ordinary React browser bundle can fail without the optional IIIF helpers.** With esbuild 0.25.11, exporting only `AtlasAuto` from the root or `/canvas`, `ImageService` from `/react`, or `loadIIIFImageResource` from `/iiif` fails to resolve `@iiif/helpers/thumbnail`. The dynamic [Presentation import](../src/modules/iiif/get-tiles.ts) still leads the bundler to [a static import](../src/modules/iiif/get-vault-helper.ts). Installing `@iiif/helpers@4.0.6` fixed all four probes. The standalone, core and paths probes passed without it. npm installed helpers automatically with v3.4. Prefer separating the Presentation dependency from the default import graph while preserving v3 exports. If compatibility requires a hard dependency for this release, declare it and measure the cost.
2. **Strict TypeScript consumers still need an undeclared dependency.** The generated Canvas declaration references `@iiif/presentation-3-normalized`, currently a dev dependency. TypeScript 5.9.3 reported TS2307 even with helpers installed. Installing the normalized types fixed the declaration check. This issue existed in 3.4.0 too. Ship the types as a dependency or remove the reference from the public declarations.
3. **React 18.2 cannot install the advertised pair.** npm rejects exact React and React DOM 18.2.0 with reconciler 0.29.2, whose peer requires React ^18.3.1. Atlas advertises ^18.2.0 but excludes reconciler 0.29.0, which accepts 18.2. Either test and support that older pair or set the floor to 18.3.1. The existing test installs the latest 18.x.

### Reproduce outside the workspace

Pack with `npm pack --ignore-scripts` after building. In an empty directory with an npm project, set `TGZ` to the absolute tarball path and run each check independently.

```sh
npm install "$TGZ" react@19 react-dom@19 react-reconciler@0.33.0 @types/react@19 @types/react-dom@19
echo 'export { AtlasAuto } from "@atlas-viewer/atlas/canvas"' > entry.js
npx --yes esbuild@0.25.11 entry.js --bundle --platform=browser --format=esm --outfile=out.js
echo 'import { AtlasAuto, ImageService } from "@atlas-viewer/atlas/canvas"
const view = <AtlasAuto><ImageService id="x" width={500} height={500}/></AtlasAuto>' > app.tsx
npx --yes --package typescript@5.9.3 tsc --noEmit --strict --jsx react-jsx --moduleResolution bundler --module esnext --target es2022 app.tsx
# In another empty npm project
npm install "$TGZ" react@18.2.0 react-dom@18.2.0 react-reconciler@0.29.2
```

Add these to [packed checks](../scripts/check-packed.mjs). The existing Node import smoke test leaves the dynamic chunk unloaded, the bundle benchmark externalises helpers, and the React fixture uses skipLibCheck. Keep the existing 940 tests, 42 example checks, React and React-free consumers, production site build and package lint as complementary checks.

## What changes for a v3 user?

I compared runtime names in the published CommonJS builds and TypeScript exports in the ESM declarations. All five existing code entry points remain. The root goes from 157 to 188 runtime names. The only missing runtime name is `pdfScrollZoneController` on root, `/react` and `/standalone`. Its config type is also gone. No names disappeared from `/canvas` or `/allmaps`. The 3.3.6 runtime comparison found the same removal across its four entries. Name compatibility does not guarantee prop or behaviour compatibility.

| Existing use | Migration or check |
| --- | --- |
| `interactionMode="popmotion"` on Atlas or presets | Remove the prop. Keep the ordinary `controllerConfig`. |
| PDF scroll-zone controller or `interactionMode="pdf-scroll-zone"` | Removed intentionally. Page selection and scroll escape need application policy. A scroll-bound tour covers scripted navigation only. |
| React 17, 19.0 or 19.1 | Outside the declared ranges. Use React and React DOM 18.3.1 with reconciler 0.29.2, or 19.2+ within 19.x with 0.33.0. React-free viewers still work. |
| Existing `Atlas`, `AtlasAuto`, `atlas()`, runtime and world calls | Keep them. Camera handles, new entry points and controlled editors are incremental migrations. Update mocks that implement the entire expanded `AtlasViewer` interface. |
| App-level keyboard controls | Focused interactive viewers now handle arrows, +/−, Home and 0 in explore mode. Set `keyboard={false}` or `keyboard: false` if the host owns those keys. |
| `enableNavigator`, `navigatorOptions`, `homePaddingPx`, `unstable_webglRenderer` | Still accepted. Prefer `navigator`, `homePadding` and `renderer`. New values take precedence. Existing React viewers default to Canvas and continuous scheduling. The new `/core` factory defaults to demand scheduling. |
| Standalone `viewport` and custom annotation painting | An explicit viewport sets Home. Use `initialView` for an opening shot with a separate Home. Box and polygon painting are enabled by default in the standalone factory. Disable them in `rendererOptions` if a separate overlay paints the same marks. |
| Low-level transition handling | `stopTransition()` clears resume state. Use `stopTransition({ preserveResume: true })` when planning to resume. Zero-duration region fits apply synchronously. Padded and rotated views can retain fractional coordinates. |
| Readiness callbacks | Changing `resourceTransitionKey` and `readyResetKey` together starts one readiness cycle. Track request identity separately from camera completion. |
| `ImageService id width height` | Still valid. Dimensions can now be discovered. Crop is a typed rectangle. Children now render and positioning is applied on the outer object. Check rotated, cropped and offset overlays, especially if compensating for old placement. |
| `useResizeWorldItem` and `DrawBox` | Legacy mouse and touch bindings remain. Directions are typed, and the handler needs a real HTML currentTarget in sketch mode. Prefer `{...getHandleProps('south-east')}` instead of duplicate bindings. DrawBox uses pointer capture, cancels on Escape and skips empty drags. |
| Manual transition tuple reads | Use `createCamera(runtime)`, then `camera.destination() ?? camera.read().viewport`. Public Strand typing is more precise. Avoid reading or casting internal buffers. |

See the [integration examples](v4-integration.md) and [optional polygon editor migration](polygon-editor-migration.md). Keep IIIF annotation interpretation, authentication, media sequencing, document mutations and undo in Vault or the application.

## Product evidence and stable gates

No named imports disappeared in the three inspected hosts. Fresh in-memory TypeScript comparisons kept each host's existing dependencies and skipped declaration checking. Theseus gained one TS2352 at `packages/theseus-viewer/src/modules/atlas-viewer/store.ts:465` from the tuple cast above. Manifest Editor's editors package and Vault main gained no new sampled diagnostics. All baselines have existing errors. These checks measure deltas only.

The [earlier isolated pilots](../integrations/README.md) exercised reader navigation, rotated crop with undo and image-level planning. They used patched copies. Repeat them on one pinned release artifact before stable.

1. Coordinate Vault's Atlas peer range and application pins. Vault main at dbb49f2 requires ^3.4.0, Vault 4.1.0 requires ^3.3.4, Theseus pins a preview and Manifest Editor pins 3.3.6. Explicitly admit the tested prerelease during pilots. Verify a single Atlas runtime and React context across imports.
2. Theseus should pass rapid page changes, search interruption and sidebar resize without stale navigation, blank frames or remounts. Vault should pass authenticated failure and retry plus media persistence across renderer changes.
3. Manifest Editor should pass two-pane focus, keyboard, pointer cancellation, undo and selector round trips for polygons, open lines and curves. Test the full composition tool with its own listeners. Include Safari and real touch or pen input.
4. Agree on bundle budgets and compare representative host builds. Measure idle work and deep-zoom frame times independently of package size. Verify a clean checkout contains the new sources, fixtures and example assets.

## Bundle cost

Gzipped KiB from the same esbuild 0.25.11 configuration in [the benchmark](../scripts/bundle-size.mjs), restricted to shared imports. React peers, scheduler and IIIF helpers are external. These are individual import costs and cannot be summed.

| Consumer import | npm 3.4.0 | Candidate | Change |
| --- | ---: | ---: | ---: |
| Standalone atlas | 52.0 | 68.1 | +16.1 |
| Canvas AtlasAuto | 74.3 | 87.9 | +13.6 |
| Root AtlasAuto | 74.3 | 117.2 | +42.9 |
| Root AtlasAuto with presets | 101.2 | 117.2 | +16.0 |
| Standalone World | 35.5 | 10.3 | −25.2 |

The root now retains renderer and element registration. Including presets on both sides makes a fairer feature comparison. Canvas-only users can save about 29 KiB by switching to `/canvas`. Profile the methods attached to every viewer before adding more. The benchmark currently attempts v4-only named imports when given a v3 directory. Restrict the comparison to common symbols or teach it to skip missing exports.
