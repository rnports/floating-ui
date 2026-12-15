# Testing and acceptance

Start from a clean checkout with Node.js 24 and the pnpm version pinned in the root `package.json`.
Comparison tests load the installed npm packages. Use the matching upstream release commit for
source and test cases. [Release baseline](./packages/floating-ui/src/UPSTREAM.md#release-baseline)

```bash
git submodule update --init -- upstream/floating-ui
pnpm install --frozen-lockfile
pnpm list -r @floating-ui/core @floating-ui/dom @floating-ui/react-dom @floating-ui/utils --depth 10
```

## Basic checks

Run lint and type checking for the library and example on every change.

```bash
pnpm run lint
pnpm run typecheck
pnpm --filter @rnports/floating-ui-docs run lint
pnpm --filter @rnports/floating-ui-docs run typecheck
```

For changes to positioning, observation, React APIs, or platform entry points, also run the JavaScript tests and upstream comparisons. Use the regression matrix and device checks for affected platforms.

```bash
pnpm test
node --test test/upstream-hook-alignment.test.js
```

## Positioning comparisons and regression matrix

Give React Native and upstream equivalent inputs and compare `x`, `y`, the final `placement`, and `middlewareData`. Record coordinate units and pixel-rounding tolerances in native assertions. Verify native view trees, layout commits, and event timing against each platform's contract.

| Area                          | Verify                                                                                                                                                                                                                                                  | Tests                                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Core and middleware           | All twelve placements, LTR and RTL, different boundaries, and zero-sized inputs. Cover branches and remeasurement for `offset`, `flip`, `shift` / `limitShift`, `autoPlacement`, `size`, `hide`, `inline`, and `arrow`.                                 | `test/upstream-middleware.test.ts`, `test/package-core-alignment.test.ts`, `test/standalone-positioning.test.ts`                               |
| Native geometry               | Round-trip coordinate conversion, ancestor scaling, scrolling, clipping intersections, usable window area, local RTL, and arrow container measurement. Include virtual anchors, custom boundaries, and custom platforms.                                | `test/native-platform.test.ts`, `test/platform-alignment.test.ts`, `test/upstream-clipping.test.ts`, `test/arrow.test.ts`, native module tests |
| Geometry reads                | Equivalent results with no snapshot, partial snapshots, or complete snapshots. Check missing-field reads, cache scope, remeasurement, standalone calls, and invalid hosts.                                                                              | `test/geometry-snapshot.test.ts`, `test/native-observer.test.ts`, native module tests                                                          |
| Automatic updates             | Synchronous initial update, all five options, real and virtual frame tracking, deduplication, isolation, and cleanup. Cover delayed mount, detachment and reattachment, window and clipping changes, and module invalidation.                           | `test/auto-update.test.ts`, `test/upstream-auto-update.test.ts`, `test/native-observer.test.ts`, native module tests                           |
| React lifecycle               | Initial and manual updates use committed layout. Rebinding uses the current host. Closing clears `isPositioned`, and unmounting cleans up. Cover late notifications, async results, same-host remounts, option changes, and `size.apply` remeasurement. | `test/official-native.test.ts`, `test/floating-middleware.test.tsx`, `test/upstream-hook-alignment.test.js`                                   |
| Public types and entry points | Native types cover refs, virtual anchors, rectangular boundaries, custom platforms, and middleware. Web ESM matches React DOM exports and types. The `react-native` condition resolves the native ESM build and declarations.                     | `test/public-types.ts`, `test/exports.test.ts`, `test/package-web-exports.test.js`                                                            |

Run the native module tests on iOS and Android when a row lists them. See [Native modules](#native-modules).

### Upstream test suites

For dependency upgrades or upstream behavior changes, run the applicable suites at the matching release commit in `upstream/floating-ui`. Use that commit's `packageManager` and lockfile. Run the upstream web tests for CSS, iframes, Shadow DOM, the top layer, and browser observers. Verify applicable native scenarios against the preceding matrix.

```bash
cd upstream/floating-ui
pnpm install --frozen-lockfile
pnpm exec turbo build --filter=@floating-ui/react-dom
pnpm --filter @floating-ui/core --filter @floating-ui/utils --filter @floating-ui/dom --filter @floating-ui/react-dom run test
pnpm --filter @floating-ui/core --filter @floating-ui/dom --filter @floating-ui/react-dom run typecheck
pnpm --filter @floating-ui/dom exec playwright install chromium
TEST_ENV=browser pnpm --filter @floating-ui/dom test
```

For browser visual or CSS geometry changes, run `pnpm --filter @floating-ui/dom run playwright` on Linux to check upstream screenshots. Record jsdom, Chromium, and Playwright results separately, including any tests skipped due to environment constraints.

## Native modules

Use only `iPhone 18 Pro (floating-ui)` and `Medium_Phone_floating-ui` for simulator and emulator verification. On iOS, use `xcrun simctl list devices` to look up the UDID by name. On Android, use `adb devices -l` to find the serial and `adb -s "$android_serial" emu avd name` to confirm the AVD name. Set `ios_udid` and `android_serial` to the verified values and pass them explicitly to build, install, and device test commands. If a dedicated device is unavailable, pause verification for that platform and mark it as unverified.

For changes to Swift or the iOS bridge, boot the dedicated simulator and run XCTest with coverage from the repository root.

```bash
packages/floating-ui/ios/test-native.sh "$ios_udid"
```

For changes to Kotlin or the Android bridge, run Robolectric in the generated native example project. Before the first run, execute `npx expo prebuild --platform android` from `docs/`.

```bash
cd docs/android
./gradlew :rnports_floating-ui:testDebugUnitTest
```

The native module tests on both platforms cover geometry, clipping, notifications, and cleanup. The Android suite also verifies view resolution, clipping, and scroll updates inside a single Dialog. After changing native production code or the bridge protocol, rebuild the example development build for the affected platforms from `docs/`. You can also use an EAS development build.

```bash
cd docs
npx expo run:ios --device "$ios_udid"
npx expo run:android --device "$android_serial"
```

## Interaction tests on iOS, Android, and web

Start the documentation site and interactive demos with `pnpm --filter @rnports/floating-ui-docs run web` from the repository root. On iOS and Android, use the example development builds on the dedicated devices. Before opening deep links, confirm that the app has loaded this project's Metro bundle. The Maestro flows cover basic portal and keyboard interactions. Use the table below to check position, gaps, and continuous movement.

```bash
app_id=com.rnports.floatingui.example
maestro --device "$ios_udid" test -e APP_ID="$app_id" test/native-observer.yaml test/native-keyboard.yaml
maestro --device "$android_serial" test -e APP_ID="$app_id" test/native-observer.yaml test/native-keyboard.yaml
```

| Scenario                        | Platforms         | Expected behavior                                                                                                                                                                                                          |
| ------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Placement and Shift             | iOS, Android, web | Switch from `top` to `bottom`. The popover stays aligned. Scroll to the edge. `shift()` keeps the popover in view, and `limitShift()` limits movement. Toggling preserves scroll position.                                 |
| Nested scrolling and transforms | iOS, Android      | Scroll each container separately. The popover follows the anchor, and `flip()` changes placement when space runs out. Check frame tracking with a continuous transform animation.                                          |
| Virtual and Inline              | iOS, Android      | Tap different points in Virtual. The popover follows the latest point and stays on its marker during outer scrolling. In Inline, `top` aligns to the first line and `bottom` to the last during scrolling.                 |
| Virtual pointer                 | Web               | The popover follows the pointer inside the demo area and hides when it leaves.                                                                                                                                             |
| Keyboard and window             | iOS, Android      | Opening the keyboard repositions the popover within the smaller usable area. Dismissing it restores the original position. Also check safe area, system bar, and window size changes.                                      |
| Same-window portal              | iOS, Android      | Switching between local rendering and a portal preserves alignment. Move the anchor while closed. On reopening, the popover uses the new position and keeps following the anchor.                                          |
| Multiple popovers               | iOS, Android      | Verify each popover’s scrolling, placement, and close behavior. Recycle list items, navigate, and background and resume the app. Active popovers resume updates. Unmounted popovers release listeners and frame callbacks. |

## Release acceptance

```bash
pnpm run build
node --conditions=browser --test test/package-web-exports.test.js
pnpm --filter @rnports/floating-ui-docs exec expo export --platform all
node docs/test/static-export.mjs
pnpm run test:package
```

`pnpm run test:package` packs with pnpm and uses npm to install the tarball into isolated native
and web projects. The React Native 0.79 host installs a single copy of React 19.0.0 and shares
it with the native entry. Its dependency tree and native entry exclude React DOM and the Floating
UI DOM packages. The web host installs `@floating-ui/react-dom` alongside React and React DOM
18.3.1. The web entry shares the host's React and React DOM and computes a position using the
official implementation. Its dependency tree excludes React Native.

| Check                               | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Package contents and entry points   | The tarball contains native and web ESM builds and declarations in `dist/`, the iOS and Android production files, and the package podspec, README, and MIT license with both copyright notices. The example exports on all three platforms, and the package entry point tests pass.                                                                                                                                                                                                                                 |
| Integration in standalone host apps | Install the tarball in React Native and web host apps outside this repository. Record the installed versions. On native, verify autolinking, Release builds, app installation, initial positioning, and updates. Check the iOS and Android source maps for `dist/index.js` and zero matches for the DOM positioning packages. On web, install the tarball with `@floating-ui/react-dom` and verify entry points, types, and positioning updates. |
| Versions and devices                | Verify the minimum React, React Native, and operating system versions stated in the README, along with the example's dependency versions. Record coverage separately for iOS, Android, Fabric, Paper, and web. Run Release visual regression tests on one physical device per native platform. Check initial display, nested scrolling, keyboard, safe areas, and portals. Save screenshots or recordings.                                                                                                      |
| Performance and package size        | Keep the host app, device, architecture, and Release configuration fixed. Record P50 and P95 commit latency, dropped JS and UI frames, and bridge sampling counts for single and multiple floating views, scrolling, and frame-by-frame tracking. After repeated mounts and unmounts, listener, subscription, and frame callback counts return to baseline. Record changes in native code, the JS bundle, package size, and Android's `releaseRuntimeClasspath`. Compare regressions under the same conditions. |

Record this library's commit, the upstream commit, installed versions, devices, renderers, commands run, and coverage. Mark each item as passed, failed, or unverified. Full positioning acceptance requires every applicable mandatory check to pass.

### Publish to npm

From the repository root, pack the release and inspect the files and version printed by the
dry run.

```bash
release_dir="$(mktemp -d)"
pnpm --dir packages/floating-ui pack --pack-destination "$release_dir"
npm publish "$release_dir"/rnports-floating-ui-*.tgz --access public --dry-run
```

Use an npm account with publish access to `@rnports`. Publish the same tarball after inspection.

```bash
npm publish "$release_dir"/rnports-floating-ui-*.tgz --access public
```

### 0.1.0 package verification

The December 13, 2026 checks used the release packaging changes on `629c386` and upstream
`12d94738472e922e1b3fa31b02b2b61b9ed77e6a`.

- Passed lint and type checking for the library and example, 759 Jest tests, the built entry point
  and upstream hook tests, the Expo export on all three platforms, and the web static export check.
- Passed tarball installation with React Native 0.79.0 and React 19.0.0. The dependency tree
  contained no React DOM or Floating UI DOM packages. The standalone web host used React and
  React DOM 18.3.1 and passed type checking, initial positioning, and scroll updates.
- Passed Release builds, autolinking, installation, and the observer and keyboard Maestro flows
  in a standalone Expo 58.0.26 host with React Native 0.88.1, React 19.3.0, and Fabric. The tests
  ran on iPhone 18 Pro (floating-ui) with iOS 27.2 and Medium_Phone_floating-ui with Android 17.
  The iOS production export source map and Android Release source map resolved the installed
  native entry point and contained no Floating UI DOM sources.
- Unverified items include native runtime behavior on React Native 0.79, Paper, minimum operating
  system versions, physical-device visual regression, and performance baselines.

On December 14, 2026, the pnpm migration on `4cd6807` passed a clean frozen install using Node
24.24.0 and pnpm 9.14.4. The checks covered library and example lint and type checking, all 759
Jest tests, built entry points, upstream hook comparisons, Expo exports on all three platforms,
static site output, and npm installs of the pnpm tarball. Native device builds and the GitHub
Actions runs remain unverified for the migration.

Before making the Web dependency an optional peer, lint and type checking, 759 Jest tests, five
entry point tests, 36 upstream hook comparisons, Expo exports on all three platforms, the static
site check, and standalone tarball installs passed. With npm 11.12.1 and React 19.0.0, a fresh
React Native 0.79.0 host that omitted React DOM resolved a nested React and React DOM 19.3.1
under the library. The same fresh install with `--strict-peer-deps` failed with `ERESOLVE`.
Explicitly installing React DOM 19.0.0 in the host let the native entry and the app share React.

On December 14, 2026, the optional Web peer passed lint and type checking for the library and
example, 759 Jest tests, five package entry point tests, 36 upstream hook comparisons, Expo
exports on all three platforms, and the static site check. Standalone tarball installs with npm
11.12.1 confirmed that React Native 0.79.0 uses one copy of React 19.0.0 and installs no React DOM
packages. The web host supplies `@floating-ui/react-dom` 2.1.9 and shares its React and React DOM
18.3.1 with the library. Native device builds remain unverified for this change.

The December 14, 2026 layout viewport change passed library and example lint and type checks,
765 Jest tests, 36 upstream hook comparisons, five package entry point tests, and the standalone
tarball installation test. The Jest clipping tests compare complete native and DOM 1.8.0 results
for both root boundaries with a smaller visual viewport and a clipping ancestor. The change also
passed 63 Android Robolectric tests and 58 XCTest tests on iPhone 18 Pro (floating-ui) with iOS 27.2.

The Robolectric regressions simulate the decor shrinking with no remaining IME inset. API 29
covers explicit `adjustResize`, `adjustPan`, `adjustNothing`, and an unspecified adjustment mode.
API 30 and 33 cover `adjustResize` with current window metrics. The observer reports the smaller
`viewport` and the original `layoutViewport`. The suite also verifies that a sized Dialog retains
its own boundary and that a layout viewport change triggers an update while the keyboard keeps
the visual viewport fixed.

The rebuilt development apps passed the keyboard and observer Maestro flows with the default
root boundary on iPhone 18 Pro (floating-ui) with iOS 27.2 and Medium_Phone_floating-ui with
Android 17. A separate check on Medium_Phone_floating-ui measured both native rectangles.
Opening the keyboard reduced `viewport` and preserved `layoutViewport`. Dismissing it restored
the original `viewport`. Decor resizing on API 29, 30, and 33 was verified in Robolectric.
System bar and window size transitions with `layoutViewport` remain unverified on device.

The Android follow-up passed 65 Robolectric tests, 765 Jest tests, 36 upstream hook comparisons,
and lint and type checking for the library and example. The API 30 regressions cover hidden
navigation bar space reserved by the host and two floating pairs sharing one window. A global
layout with unchanged geometry makes zero WindowManager inset queries. After the decor resizes,
both pairs receive updated snapshots and share one query. The rebuilt Android example passed the
keyboard and observer Maestro flows on Medium_Phone_floating-ui with Android 17. The system bar
regression uses simulated insets, and Release frame timing remains unmeasured.

The next Android fix passed 67 Robolectric tests, 765 Jest tests, 36 upstream hook comparisons,
and lint and type checking for the library and example. The API 33 Dialog regression verifies
Android's compatibility adjustment and simulates the IME shortening the decor. The API 30 cutout
regression covers a window that can extend into the cutout in `ALWAYS` mode and one that explicitly
fits that inset. Both regressions check the pre-IME layout bounds, while the visual viewport
reflects the shorter decor. The rebuilt example passed the keyboard and observer Maestro flows on
Medium_Phone_floating-ui with Android 17. The Dialog and cutout configurations were verified in
Robolectric and remain unverified on device.

The `SHORT_EDGES` fix passed 69 Robolectric tests, 765 Jest tests, 36 upstream hook comparisons,
and lint and type checking for the library and example. The API 30 regressions use a 24 px top
cutout and simulate the IME shortening the decor by 240 px. The portrait layout viewport includes
the cutout, the landscape layout viewport excludes it, and both respect an explicit request to
fit the cutout inset. The rebuilt Android 17 example passed the keyboard and observer Maestro
flows on Medium_Phone_floating-ui. The cutout configurations were verified in Robolectric.

The Android 13 top cutout fix passed 73 Robolectric tests, 765 Jest tests, 36 upstream hook
comparisons, and lint and type checking for the library and example. The Android 13 regression
uses a 24 px cutout and a 32 px hidden status bar. The layout viewport stays at 568 px as the
visual viewport shrinks to 328 px. Android 12L and 14 regressions preserve their own cutout rules.
A separate Robolectric probe computed the window frames with Android 13's `WindowLayout`.
The rebuilt Android 17 example passed the keyboard flow on Medium_Phone_floating-ui. The observer
flow first failed at the local popover visibility assertion and passed when rerun on its own.
The Android 13 cutout configuration was verified in Robolectric.

The Android 13 correction for windows that set both `FLAG_LAYOUT_IN_SCREEN` and
`FLAG_LAYOUT_INSET_DECOR` passed 74 Robolectric tests, 765 Jest tests, 36 upstream hook
comparisons, and lint and type checking for the library and example. The regression covers a
constrained window with a hidden status bar, a relaxed window before the requested bar appears,
and a visible bar. It also simulates IME pan and a nonzero window metrics origin. A separate
Robolectric test confirmed both cutout decisions against Android 13's `WindowLayout`.
The rebuilt Android 17 example passed the keyboard and observer Maestro flows on
Medium_Phone_floating-ui. The Android 13 window configurations were verified in Robolectric.

The bottom cutout fix passed 76 Robolectric tests, 765 Jest tests, 36 upstream hook comparisons,
and lint and type checking for the library and example. The Android 13 and 14 regressions
preserve a 584 px layout viewport with a 24 px cutout and a 16 px navigation bar while the
visual viewport shrinks to 360 px. The tests also cover a requested bar that is still hidden,
a constrained decor, a first geometry read with the keyboard open, and explicit cutout fitting.
Separate Robolectric probes confirmed the 584 px case against each release's `WindowLayout`.
The rebuilt Android 17 example passed the keyboard and observer Maestro flows on
Medium_Phone_floating-ui. The Android 13 and 14 cutout cases were verified in Robolectric.

The system bar follow-up passed 78 Robolectric tests, 765 Jest tests, 36 upstream hook
comparisons, and lint and type checking for the library and example. On Android 13 and 14,
the bottom cutout regression preserves the 576 px layout viewport when the keyboard forces
the navigation bar to appear. The top cutout regression preserves the 600 px layout viewport
on Android 14 and 15 while the requested status bar is still hidden. Separate Robolectric
probes confirmed both cases against the corresponding versions of `WindowLayout`. The rebuilt
Android 17 example passed the keyboard and observer Maestro flows on Medium_Phone_floating-ui.
The system bar cutout configurations were verified in Robolectric.

The expanded bottom cutout regression covers Android 13–15 with 16, 24, and 32 px
navigation bars against a 24 px cutout. It checks keyboard open and close, requested bars
that are still hidden, bars shown by the IME, explicit cutout fitting, and the first
geometry read with the edge already obscured. Nine additional Robolectric cases compared
the three bar heights against each release's `WindowLayout`. All 79 repository Robolectric
tests, 765 Jest tests, 36 upstream hook comparisons, and library and example lint and
type checks passed. The rebuilt example passed both Maestro flows on Medium_Phone_floating-ui
with Android 17. Verification of the Android 13–15 cutout matrix used Robolectric.

The top and bottom cutout regressions now run together on Android 11–15. Six separate
Robolectric cases used the Android 11, 12, and 12L `DisplayPolicy` to compute the window
frames for a requested status or navigation bar that was still hidden. In those cases
the layout viewport remained 600 px throughout keyboard open and close, and the visual
viewport shrank to 360 px with the keyboard open. All 85 repository Robolectric tests,
765 Jest tests, 36 upstream hook comparisons, and library and example lint and type
checks passed. The rebuilt example passed both Maestro flows on Medium_Phone_floating-ui
with Android 17. Verification of the Android 11–15 cutout matrix used Robolectric.

On the Android 17 Medium_Phone_floating-ui emulator, a temporary example route read both
root boundaries through `useFloating` middleware with `autoUpdate`. Opening the keyboard
reduced the visual viewport height from 866.3 dp to 553.9 dp while the layout viewport
stayed at 866.3 dp. Reducing the window height changed both readings to 713.9 dp. Switching
from gesture navigation to three-button navigation changed both readings to 842.3 dp.
The layout viewport stayed at its new height through keyboard open and close in both
configurations. The readings returned to baseline after restoring the original settings.

On the iOS 27.2 iPhone 18 Pro (floating-ui) simulator, a temporary example route read both
root boundaries through `useFloating` middleware with `autoUpdate`. With the software
keyboard closed, both rectangles were `(0, 62, 402, 778)` pt in portrait and updated to
`(62, 0, 750, 382)` pt after rotating to landscape. Opening the keyboard reduced the visual
viewport height to 483 pt in portrait and 178 pt in landscape. The layout viewport height
remained 778 pt in portrait and 382 pt in landscape. Dismissing the keyboard restored the
visual rectangle in each orientation, and rotating back restored both portrait rectangles.
Landscape support was enabled in the temporary simulator build for this check.
