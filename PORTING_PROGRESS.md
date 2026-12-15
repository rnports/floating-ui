# Floating UI Native porting progress

December 14, 2026. The baseline is Floating UI commit `12d94738472e922e1b3fa31b02b2b61b9ed77e6a` with Core and DOM `1.8.0`, React DOM `2.1.9`, and Utils `0.2.12`. Web directly re-exports `@floating-ui/react-dom`. [Porting guide][guide] · [Web entry][web-entry]

**Native calls the same Core algorithms and follows React DOM's positioning lifecycle.** Geometry, observer delivery, and asynchronous result ordering have platform-specific implementations. ✅ marks shared code or agreement for the stated contract or test case. **Behavior differs** identifies a known difference in what callers can observe. Percentages count the named API surface or options.

## Native API and behavior

| Item | Native implementation and reason for any difference | Alignment with upstream and evidence |
| --- | --- | --- |
| Placement and middleware | Calls the installed Core implementation for placement, overflow, middleware order and algorithms, and resets. Reactive factories follow the React DOM wrapper pattern. The Native exceptions are listed below. | ✅ Shared Core implementation. Tests compare coordinates, placement, and middleware data for equivalent inputs. [Positioning source][native-compute] · [Middleware comparisons][middleware-test] |
| Runtime exports | **13/15 (86.7%)** share the React DOM export name. `getOverflowAncestors` and the public DOM `platform` object depend on browser ancestry and geometry. Native observes host ancestry and creates its adapter internally. | Partial API match. [Native exports][native-exports] |
| Positioning strategy | **1/2 (50%)** of upstream strategies. Native uses `absolute` in the floating host's layout space. The `fixed` strategy requires a viewport-relative positioning contract. | Scope difference. [Native types][native-types] · [Geometry guide][geometry] |
| Positioning styles | Rounds by device pixel ratio like React DOM. Native applies numeric `translateX` and `translateY` to preserve the measured layout origin. The browser's `transform: false` option uses layout coordinates directly. | ✅ DPR rounding follows upstream. Style representation and the available options differ. [Hook source][hook] |
| Windows and portals | A common window supplies the coordinate space and clipping root. Same-window portals and two hosts inside one Android Dialog are supported. A cross-window pair would require a mapping between both windows. | Native adaptation and scope. [Geometry guide][geometry] |
| Root boundary modes | **3/4 (75%)** of upstream forms. Native supports `viewport`, `layoutViewport`, and `Rect`. `document` refers to a DOM document extent. | Partial API match. [Native types][native-types] · [DOM clipping comparisons][clipping-test] |
| Visual viewport and keyboard | `viewport` uses iOS safe area and a full-width bottom-docked keyboard, or Android system bar and IME insets. Floating or split iOS keyboard occlusion falls outside the bottom-inset model. | Native adaptation and scope. [Geometry guide][geometry] |
| Layout viewport | `layoutViewport` retains safe-area or system-bar insets and omits the extra keyboard inset. Android's legacy resize handling recovers eligible full-size decor bounds and keeps the bounds of sized dialogs. The option requires a bridge build that returns the new rectangle. | ✅ DOM clipping results match in the reduced-viewport fixtures. Platform evidence is below. [DOM clipping comparisons][clipping-test] · [Viewport assertions][viewport-test] |
| `size.apply` | Core awaits `apply` and rereads dimensions. The Native hook can wait for React layout before that read because the renderer commit can lag behind `apply`. Standalone calls and custom dimension providers own their measurement timing. | ✅ Shared Core remeasurement. Native adds a renderer commit wait. [Size adapter and layout commit][size] |
| `arrow` | Resolves the native arrow host and its layout container for Core. A host can detach while its ref is still populated. A connected host can have zero dimensions. | ✅ Arrow coordinates match in equivalent layout fixtures. Host measurement and detachment are Native adaptations. [Middleware comparisons][middleware-test] · [Arrow assertions][arrow-test] |
| `inline` | Core selects fragments. A native host provides one bounding rectangle, while a virtual reference can supply multiple client rects. | ✅ Shared fragment algorithm. Real host geometry differs. [Geometry guide][geometry] |
| Native packaging | The `react-native` condition selects the native adapter and declarations. Autolinking supplies the observer module, which requires a development or production build. The optional Web peer keeps React DOM out of the Native-only install. | Recorded install and build results. [Package verification][records] |

## Native Platform adapter

The internal adapter implements **11/11 (100%)** of the locked Core `Platform` methods, including all three required methods and eight optional methods. The DOM adapter provides ten methods and relies on Core's default `detectOverflow`. Native exports the `Platform` type and accepts `platform?: Partial<Platform>` in `computePosition` and `useFloating`. [Core interface][core-platform] · [DOM adapter][dom-platform] · [Native adapter][native-platform]

| Method | Upstream contract | Native implementation and reason for any difference | Evidence |
| --- | --- | --- | --- |
| `getElementRects` | Reads anchor bounds in the floating offset parent's space and the floating element's layout dimensions. | Converts host or virtual window rectangles to Native layout coordinates. A Core rect reset refreshes the original pair's snapshot. `inline` can reuse that snapshot with a synthetic reference. | ✅ Tested snapshot paths produce identical placement. [Snapshot assertions][snapshot-test] |
| `getClippingRect` | Intersects the root boundary and applicable clipping rectangles. | Uses Native ancestor clips or caller-supplied window rectangles, including arrays. The geometry model is rectangular, and DOM element boundaries require a browser. See the root boundary modes above. | ✅ Equivalent clipping fixtures match DOM results for both viewport modes. [DOM clipping comparisons][clipping-test] |
| `getDimensions` | Reads layout width and height for placement and middleware remeasurement. | Uses Native layout dimensions, with a live floating read for Core `size` and Fabric offsets or UI-thread measurement for auxiliary hosts. A connected host can have zero dimensions. | ✅ Tested remeasurement and arrow geometry. [Snapshot assertions][snapshot-test] · [Arrow assertions][arrow-test] |
| `convertOffsetParentRelativeRectToViewportRelativeRect` | Converts the floating offset parent's coordinates to viewport coordinates for overflow. | Uses the Native positioning origin and per-axis scale to convert layout rectangles to window coordinates. | ✅ Tested with a custom positioning space and overflow conversion. [Platform assertions][platform-test] |
| `getOffsetParent` | Identifies the positioning container and supplies its geometry to Core. | Uses the floating host's measured positioning space. The arrow resolves its Native layout container and uses the inside of its borders. DOM containing-block ancestry is browser-specific. | Native adaptation tested for custom spaces and arrow containers. [Platform assertions][platform-test] |
| `getScale` | Reports the horizontal and vertical scale of the positioning container. | Reads positive axis-aligned scale from the Native positioning space and defaults to `1` on each axis. Rotation, skew, mirroring, and perspective require a different transform model. | Native adaptation tested for the supported scale model. [Geometry guide][geometry] · [Platform assertions][platform-test] |
| `isElement` | Distinguishes elements from other values for Core clipping and offset-parent branches. | Recognizes the active Native hosts, Native positioning spaces, and recorded arrow offset parents. DOM uses a general element type check. | Native branch behavior is covered by the context-host and custom-space fixtures. [Platform assertions][platform-test] |
| `getDocumentElement` | Supplies the clipping fallback for a virtual reference without a context element. | An internal token represents the floating host's window and gives the virtual reference its viewport without inheriting floating ancestors. A Native `contextElement`, when provided, supplies clipping and observation scope. | Native fallback tested with a context-free virtual reference. [Standalone assertions][standalone-test] |
| `getClientRects` | Supplies fragment bounds to Core `inline`. | Uses fragments from the virtual reference's optional `getClientRects`. A Native host returns an empty fragment list and Core keeps its measured bounding rectangle. | ✅ Shared fragment selection with virtual rects. [Snapshot assertions][snapshot-test] |
| `isRTL` | Supplies the effective direction for start and end alignment. | Reads the floating host's effective Native layout direction. DOM reads computed style. | Native direction input is covered by positioning tests. [Standalone assertions][standalone-test] |
| `detectOverflow` | Supplies the default overflow algorithm and allows a platform override for middleware. | Uses Core's helper by default. Middleware consumes an override, while the exported `detectOverflow` function directly calls Core. | ✅ Shared default algorithm. Override routing has a standalone regression test. [Standalone assertions][standalone-test] |

A partial `platform` override keeps the Native defaults for the remaining methods. An opaque offset parent needs matching rectangle reads and reverse conversion, plus a scale override when its scale differs from `1` and Core needs it. The standalone placement fixture with custom geometry completes with zero Native measurements. [Platform assertions][platform-test] · [Standalone assertions][standalone-test]

## Automatic updates and React lifecycle

Native implements **5/5 (100%)** `autoUpdate` options. iOS can coalesce signals on the main queue, and Android can coalesce signals within a frame for the same subscription group. The count tests below record specific combinations. Update correctness depends on the geometry sampled and the result the hook publishes. [Native observation and delivery][observation] · [Upstream observer][upstream-auto-update]

| Item | Upstream trigger or lifecycle | Native implementation and reason for any difference | Alignment with upstream |
| --- | --- | --- | --- |
| `ancestorScroll` | Overflow ancestor scroll from either element's chain | Watches both host chains. iOS observes `UIScrollView.contentOffset` and Android uses view-tree scroll signals. | ✅ Both chains can trigger updates. Scheduling uses Native observers. |
| `ancestorResize` | Resize events on overflow ancestors | Native layout, window, and inset signals can change ancestor clipping or the usable viewport. The observer compares the affected geometry. | Native triggers and delivery timing. |
| `elementResize` | `ResizeObserver` watches the hosts. The default depends on browser support. | Native enables the option by default, observes committed layout dimensions, and suppresses immediate resize feedback. | ✅ Frame mode retains floating resize observation and skips reference resize observation. Defaults and scheduling differ. [Observer assertions][observer-test] |
| `layoutShift` | `IntersectionObserver` detects reference movement. The default depends on browser support. | Native enables the option by default and compares the reference rectangle, visible clipping, and floating positioning origin. | **Behavior differs.** The positioning origin can trigger an update even when reference bounds stay fixed. [Observer assertions][observer-test] |
| `animationFrame` | `requestAnimationFrame` compares reference rects | `CADisplayLink` and `Choreographer` sample real hosts. Virtual references use JS `requestAnimationFrame`. | ✅ Virtual-rect comparison and callback behavior match in the tested cases. Real-host scheduling is Native. [Frame comparison][frame-test] |
| Mount, update, and cleanup | `useFloating` mounts the updater for the active pair, exposes manual `update()`, and cleans up the subscription. | Native follows that lifecycle. | ✅ Mounted and manual updates follow the upstream contract in the covered cases. [Hook comparisons][upstream-hook-test] · [Hook assertions][hook-test] |
| Native host and window recovery | DOM uses its existing subscriptions for the mounted pair. | Native can retry late attachment and rebind when the view hierarchy changes. Android resume and iOS window visibility can trigger a fresh observation. Detachment invalidates the current positioning. | Native lifecycle, covered by host recovery and grouped delivery fixtures. [Android observer tests][android-test] · [iOS observer tests][ios-test] · [React lifecycle][lifecycle] |
| Concurrent positioning | An older DOM resize calculation can remeasure after a newer result publishes. | Native guards observed updates by host identity and event order so stale bridge work cannot displace newer geometry. | **Behavior differs.** A superseded Native event skips the later rect read in the regression case. [Hook comparisons][upstream-hook-test] · [Hook assertions][hook-test] |

**Trigger coverage.** A change confined to a JS virtual reference needs `animationFrame: true` or a manual `update()` when no host event fires. From the frame-loop source on both platforms, only the bounding rectangle is compared. Fragment changes with identical outer bounds need a separate update. Continuous frame sampling is off by default. [Native observer][auto-update] · [Upstream observer][upstream-auto-update] · [Frame comparison][frame-test]

[Native observation and delivery][observation] · [React lifecycle and measurement timing][lifecycle] · [Hook assertions][hook-test]

## Update and bridge counts

| Scenario | Verified count | Evidence |
| --- | --- | --- |
| Register with all five sources disabled | ✅ **1** synchronous `update()` and **0** Native host lookups. | Source and targeted assertion. [Observer assertions][observer-test] |
| Virtual frame after registration | ✅ **0** extra updates for an unchanged rectangle and **1** for the covered rectangle change. | Upstream comparison and Native assertion. [Frame comparison][frame-test] · [Observer assertions][observer-test] |
| Complete geometry snapshot | **0** bridge reads for base rects, clipping, or dimensions in the covered placement. | Targeted assertion. [Snapshot assertions][snapshot-test] |
| Both viewport modes in one calculation | **1** bridge clipping read in the tested fixture. A Core rect reset refreshes the geometry as needed. | Targeted assertions. [Viewport assertions][viewport-test] · [Snapshot assertions][snapshot-test] |
| Android scroll plus layout shift or ancestor plus element resize | **1** delivery for the group in each tested same-frame combination. | Robolectric assertions. [Android observer tests][android-test] |
| iOS viewport and element resize in the same group | **1** update in the tested coalescing cases. | XCTest assertions. [iOS observer tests][ios-test] |

## Native validation

| Area | Recorded result or remaining evidence |
| --- | --- |
| Current regression checks | Library and example lint and type checks, 765 Jest tests, 36 upstream hook comparisons, five entry-point tests, and isolated tarball installation passed. [Package verification][records] |
| `layoutViewport` change | Passed 85 Android Robolectric tests and 58 iOS XCTest tests. The rebuilt iOS and Android apps passed the keyboard and observer Maestro flows. Direct checks of both root boundaries covered keyboard open and close on iOS 27.2 and Android 17, rotation and safe area changes on iOS, and window resizing and navigation mode changes on Android. The Android 11–15 cutout matrix was verified in Robolectric. [Package verification][records] |
| Release runtime and compatibility | Standalone Fabric Release builds, autolinking, and observer and keyboard flows have recorded passes on RN `0.88.1`. RN `0.79` has an install result. Native runtime on RN `0.79`, Paper, and minimum OS versions remains open. [Package verification][records] |
| Device interaction and visual coverage | Dedicated runs for the remaining interaction scenarios and the physical-device Release visual matrix still need recorded results. [Interaction matrix][interaction] · [Release criteria][release] |
| Device performance and package baselines | Fixture counts are above. Release workload measurements remain open for bridge sampling, positioning calculations and commits, P50/P95 latency, dropped frames, resource counts after repeated mounts, and package and Android dependency sizes. [Release criteria][release] |

[android-test]: packages/floating-ui/android/src/test/java/com/rnports/floatingui/RNPortsFloatingUIObserverTest.kt
[arrow-test]: test/arrow.test.ts
[auto-update]: packages/floating-ui/src/autoUpdate.ts
[clipping-test]: test/upstream-clipping.test.ts
[core-platform]: upstream/floating-ui/packages/core/src/types.ts#L25-L58
[dom-platform]: upstream/floating-ui/packages/dom/src/platform.ts#L13-L24
[frame-test]: test/upstream-auto-update.test.ts
[geometry]: packages/floating-ui/src/UPSTREAM.md#geometry-and-clipping
[guide]: packages/floating-ui/src/UPSTREAM.md
[hook]: packages/floating-ui/src/useFloating.ts
[hook-test]: test/official-native.test.ts
[interaction]: TESTING.md#interaction-tests-on-ios-android-and-web
[ios-test]: packages/floating-ui/ios/Tests/ObserverTests.swift
[lifecycle]: packages/floating-ui/src/UPSTREAM.md#react-positioning
[middleware-test]: test/upstream-middleware.test.ts
[native-compute]: packages/floating-ui/src/computePosition.ts
[native-exports]: test/exports.test.ts
[native-platform]: packages/floating-ui/src/platform.ts#L61-L143
[native-types]: packages/floating-ui/src/types.ts
[observation]: packages/floating-ui/src/UPSTREAM.md#automatic-updates
[observer-test]: test/auto-update.test.ts
[platform-test]: test/platform-alignment.test.ts
[records]: TESTING.md#010-package-verification
[release]: TESTING.md#release-acceptance
[size]: packages/floating-ui/src/UPSTREAM.md#remeasurement-after-sizeapply
[snapshot-test]: test/geometry-snapshot.test.ts
[standalone-test]: test/standalone-positioning.test.ts
[upstream-auto-update]: upstream/floating-ui/packages/dom/src/autoUpdate.ts
[upstream-hook-test]: test/upstream-hook-alignment.test.js
[viewport-test]: test/native-platform.test.ts
[web-entry]: packages/floating-ui/src/index.web.ts
