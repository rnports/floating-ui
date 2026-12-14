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
