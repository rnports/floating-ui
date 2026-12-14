# Floating UI porting guide

## Release baseline

Use `pnpm-lock.yaml` for behavior comparisons and the release source in `upstream/floating-ui` for implementation and test references. The release tag for each version below points to the submodule commit. [Floating UI release commit](https://github.com/floating-ui/floating-ui/commit/12d94738472e922e1b3fa31b02b2b61b9ed77e6a)

| Upstream package         | Locked version | How this library uses it                                                                                          |
| ------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `@floating-ui/core`      | `1.8.0`        | Runs positioning, overflow detection, and middleware algorithms directly.                                         |
| `@floating-ui/dom`       | `1.8.0`        | Serves as the reference for native geometry and automatic updates. The web entry point uses it through React DOM. |
| `@floating-ui/react-dom` | `2.1.9`        | Serves as the reference for the native hook and reactive middleware. The web build re-exports it directly.         |
| `@floating-ui/utils`     | `0.2.12`       | Provides portable utilities used directly by the library.                                                         |

When upgrading, check each resolved version against its release tag. Use that release commit SHA and line numbers in `@see` links.

- **Reused or ported code** links to the upstream implementation.
- **Platform adaptations** link to the upstream call site or branch and explain how React Native supplies the same behavior.
- **Native-only code** explains its role in the call path, such as resolving host views or dispatching bridge events.

## Porting comparison

| Area                             | Upstream in the pinned release                                                                                                                                                                                                                                                                                                                                       | Native or web implementation                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Positioning algorithm            | Placement, overflow, and middleware. [Core `computePosition`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/computePosition.ts#L20-L107)                                                                                                                                                                | Runs Core with a native `platform`. [Native `computePosition`](./computePosition.ts)                                                                                         |
| Coordinates and measurement      | Offset-parent coordinates. [DOM `getElementRects`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getElementRects.ts#L5-L25)                                                                                                                                                                     | Converts window rects into the floating view's layout coordinates. [Native `getElementRects`](./platform/getElementRects.ts)                                                 |
| Clipping boundaries              | Clipping ancestors and root boundary. [DOM `getClippingRect`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/platform/getClippingRect.ts#L143-L193)                                                                                                                                                       | Uses native clipping ancestors and the usable window area, including safe areas, system bars, and keyboard insets. [Native `getClippingRect`](./platform/getClippingRect.ts) |
| Automatic updates                | Scroll, resize, layout shifts, and frame tracking. [DOM `autoUpdate`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L165-L264)                                                                                                                                                             | Observes native layout and usable window area changes. Frame mode compares virtual anchor rects in JS. [Native `autoUpdate`](./autoUpdate.ts)                                |
| React lifecycle                  | Refs, external elements, and mount lifecycle. [React DOM `useFloating`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L22-L162)                                                                                                                                                     | Handles host attachment, reattachment, and stale positioning results. [Native `useFloating`](./useFloating.ts)                                                               |
| Positioning styles               | DPR rounding and CSS positioning. [React DOM `floatingStyles`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L164-L191)                                                                                                                                                             | Rounds by device pixel ratio and applies `absolute` positioning with `translateX` and `translateY`. [Native `floatingStyles`](./useFloating.ts#L376)                         |
| Reactive middleware and arrows   | Dependency comparison and React refs. [React DOM middleware](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/reactiveMiddleware.ts#L33-L183) · [React DOM `arrow`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/arrow.ts#L25-L54) | Keeps `[options, deps]` and measures arrows through the native platform. [Native middleware](./reactiveMiddleware.ts) · [Native `arrow`](./arrow.ts)                         |
| Remeasurement after `size.apply` | Remeasurement after `apply`. [Core `size`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L129)                                                                                                                                                                                  | Can wait for React layout to commit before Core reads dimensions again. [Native `size`](./reactiveMiddleware.ts#L118)                                                        |
| Web entry point                  | Official DOM and React exports. [React DOM exports](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/index.ts#L1-L20)                                                                                                                                                                                 | Re-exports `@floating-ui/react-dom`. [Web entry point](./index.web.ts)                                                                                                       |

See the [regression matrix](../../../TESTING.md#positioning-comparisons-and-regression-matrix) for acceptance criteria and tests.

## Platform entry points

| Condition    | Runtime and types                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| React Native | The `react-native` condition resolves `dist/index.js` and `dist/index.d.ts`. The ESM build uses Core and the native adapters.             |
| Web          | The `browser` and default conditions resolve `dist/index.web.js` and `dist/index.web.d.ts`. Both re-export the official `@floating-ui/react-dom` package. |

The native build imports Core and utilities directly. Web hosts supply `@floating-ui/react-dom` through the library's optional peer dependency.

The package keeps local copies of upstream `rectsAreEqual` and `deepEqual` so the native build can inline them without the upstream checkout. Update both copies against the pinned release when its version changes. The package `LICENSE` includes both copyright notices and the MIT license text. The package podspec and the production files in `ios/` and `android/` support autolinking. The Expo example resolves local source for development. [Build configuration](../tsdown.config.ts) · [Package manifest](../package.json)

## Geometry and clipping

`computePosition` assembles an overridable Core `platform` for each calculation. On the UI thread, native code resolves host views for the current renderer and reads window rects, dimensions, and clipping geometry separately. The reference host, floating view, and positioning space share one native window. On Android, hosts within the same Dialog use that Dialog's window. [Native positioning entry point](./computePosition.ts) · [Upstream DOM entry point](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/index.ts#L15-L34) · [iOS geometry](../ios/FloatingGeometry.swift) · [Android geometry](../android/src/main/java/com/rnports/floatingui/FloatingGeometry.kt)

| DOM counterpart                            | Native platform contract                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getBoundingClientRect`, `getElementRects` | Native code provides window rects, a layout origin independent of the floating view's positioning translation, and per-axis scale. JS converts a host view or virtual anchor rect from window coordinates to the floating view's layout coordinates. It can convert candidate rects back to window coordinates for overflow detection. The positioning space supports positive, axis-aligned scaling. |
| `getOffsetParent`, `getScale`              | By default, the platform uses the floating view's native positioning space. A custom `getOffsetParent` can return `{ x, y, scaleX?, scaleY? }`, with the origin in window coordinates. For another coordinate model, the caller supplies a matching `getElementRects`, a reverse conversion to viewport coordinates, and scale for overflow detection.                                                |
| `getClippingRect`                          | Intersect the root boundary with native clipping ancestors. Custom boundaries use window rects. A virtual anchor uses the ancestors of `contextElement`, or the window if it has no host.                                                                                                                                                                                                             |
| `getDimensions`, `getClientRects`, `isRTL` | Dimensions come from committed layout. Arrow positioning uses the inner dimensions of its container when available, or falls back to the floating element's dimensions in Core. A native host provides a single bounding rect, while a virtual anchor can provide multiple rects. Layout direction comes from the floating host and can be overridden with `platform.isRTL`.                          |

The default root boundary is the usable part of the window. iOS starts with the safe area and subtracts the area covered by a full-width keyboard docked at the bottom. Android starts with the window dimensions and subtracts system bar and keyboard (IME) insets. With `whileElementsMounted: autoUpdate`, a change in usable area triggers a recalculation. Use `flip()` or `shift()` to adjust placement within that area.

The platform can read base rects, current dimensions, and clipping data separately on demand. The hook uses available fields from event snapshots and fetches missing fields as needed. Within one calculation, it reuses the usable window area and the relevant host's clipping ancestors. It refreshes geometry when Core requests rect remeasurement. `computePosition` can use a custom platform directly when it overrides all geometry and direction methods used by the calculation. [Native platform](./platform.ts) · [Geometry reader](./utils/createGeometryReader.ts)

Native positioning supports rects in a single window and exposes the `absolute` strategy. Cross-window positioning, rotated or perspective positioning spaces, and arbitrary clipping shapes are outside the native scope. The official web entry point handles CSS containing blocks, `fixed`, iframes, Shadow DOM, the top layer, and browser viewport rules.

## Automatic updates

`autoUpdate` subscribes to ancestor scrolling, ancestor resize, element resize, layout shifts, and frame-by-frame tracking according to its options. It calls `update()` synchronously on registration and returns a cleanup callback for the whole group. It can update and observe the anchor host even when `floating` is `null`. Layout shift tracking also observes changes to the floating view's positioning origin and clipping. Frame-by-frame tracking samples rects natively for real anchors and compares rects in JS for virtual anchors. The frame-by-frame mode can still observe floating view resizes. [Native `autoUpdate`](./autoUpdate.ts) · [Upstream DOM `autoUpdate`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/dom/src/autoUpdate.ts#L165-L264)

Native event sources for one call share a subscription ID. iOS coalesces events on the main queue, and Android coalesces them in frame callbacks. Native code can attach a snapshot with the fields needed by the active host pair. JS dispatches each event to its subscription, with delivery and cleanup handled independently across subscriptions. When hosts detach, rebind, or reattach, the observers refresh listeners and sampling baselines. [JS bridge](./nativeObserver.ts) · [iOS observer](../ios/RNPortsFloatingUIObserver.swift) · [Android observer](../android/src/main/java/com/rnports/floatingui/RNPortsFloatingUIObserver.kt)

## React positioning

### Hook lifecycle

`useFloating` follows React DOM for refs, external elements, the mount callback, `update()`, and `isPositioned`. Without a mount callback, it positions once. If the first default read runs before the host attaches to a window, the hook can retry a limited number of times during that mount.

The mount callback and cleanup belong to the current host binding. Detaching the host clears `isPositioned`. The next valid calculation after reattachment positions the view again. The hook drops results from old hosts, disposed subscriptions, and calculations superseded by newer results. [Native `useFloating`](./useFloating.ts) · [Upstream React DOM `useFloating`](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/useFloating.ts#L22-L203)

### Middleware and styles

Reactive middleware includes `[options, deps]` in dependency comparisons. `arrow()` unwraps the host ref and delegates measurement to the platform. `detectOverflow()` reuses Core directly. The native styles use `absolute` and translations rounded by device pixel ratio. [Reactive middleware](./reactiveMiddleware.ts) · [Arrow wrapper](./arrow.ts)

### Remeasurement after `size.apply`

- With the default measurement, the hook arranges a layout commit when `apply` synchronously triggers a normal React update. Set `waitForLayout: false` to skip that step. Core still awaits `apply` and reads dimensions again.
- When a transition or Suspense delays layout, `elementResize` recalculates after the commit. You can also call `update()` in `onLayout`. To wait in the same calculation, return a promise from `apply` that resolves after the intended commit.
- Standalone `computePosition()` reads committed dimensions. With a custom `getDimensions`, the caller controls measurement timing.

[Size adapter](./reactiveMiddleware.ts) · [Layout commit](./utils/useLayoutCommit.ts) · [Upstream remeasurement](https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/core/src/middleware/size.ts#L116-L129)

[Testing and acceptance](../../../TESTING.md) covers upstream comparisons, native regressions, and release criteria.
