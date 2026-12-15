# @rnports/floating-ui

Anchored positioning for React Native menus, dropdowns, and tooltips. iOS and Android use native measurement and observers with Floating UI Core. Web uses the official `@floating-ui/react-dom` implementation. Your app controls visibility, interactions, and accessibility.

[Floating UI website](https://floating-ui.com/) · [Floating UI source](https://github.com/floating-ui/floating-ui)

## Installation

For iOS and Android, install the library.

```bash
npm install @rnports/floating-ui
```

- React Native autolinks `RNPortsFloatingUIObserver`. Update CocoaPods dependencies for iOS and rebuild the app on both native platforms.
- Expo apps need a development build that includes the native module. Run `npx expo run:ios` or `npx expo run:android` from the app directory, or use EAS Build. [Expo development builds](https://docs.expo.dev/develop/development-builds/introduction/)

For web, also install `@floating-ui/react-dom`. Use matching versions of `react` and `react-dom` in your app.

```bash
npm install @rnports/floating-ui @floating-ui/react-dom
```

Keep importing the positioning APIs from `@rnports/floating-ui` on web.

## Quick start

This example adds a gap of 8 logical pixels with `offset()`, tries the opposite side with `flip()`, and reduces overflow with `shift()`.

```tsx
import { autoUpdate, flip, offset, shift, useFloating } from '@rnports/floating-ui';
import { Text, View } from 'react-native';

export function AnchoredMenu() {
  const { refs, floatingStyles, isPositioned } = useFloating({
    placement: 'bottom-start',
    middleware: [offset(8), flip(), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  });

  return (
    <View>
      <View ref={refs.setReference} collapsable={false}>
        <Text>Menu</Text>
      </View>
      <View
        ref={refs.setFloating}
        collapsable={false}
        style={[floatingStyles, !isPositioned && { opacity: 0 }]}
      >
        <Text>Menu content</Text>
      </View>
    </View>
  );
}
```

- Set `collapsable={false}` on both measured views. Apply `floatingStyles` to the floating view and hide it until `isPositioned` is `true`.
- `whileElementsMounted: autoUpdate` subscribes once both elements mount and cleans up when either unmounts. Omit it for one initial calculation, then call `update()` as needed.
- For a menu, mount the floating view when it opens. Setting `open: false` clears `isPositioned`. Observers can still update coordinates while both views stay mounted.
- The web version uses DOM refs and CSS styles. [Upstream React positioning examples](https://floating-ui.com/docs/usefloating)

## Comparison with `@floating-ui/react-native`

Both packages use Floating UI Core. The table compares built-in behavior with `@floating-ui/react-native@0.10.10`.

| Capability                                                                   | `@rnports/floating-ui`                        | Official `@floating-ui/react-native` |
| ---------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------ |
| Initial positioning on mount                                                 | ✅                                            | ✅                                   |
| Manual repositioning with `update()`                                         | ✅                                            | ✅                                   |
| Tracks scroll from a same-window portal without changing `ScrollView`        | ✅                                            | ❌                                   |
| Built-in `autoUpdate` tracks nested scrolling                                | ✅                                            | ❌                                   |
| Repositions on layout shifts and element or ancestor resizes                 | ✅                                            | ❌                                   |
| Opt-in frame-by-frame tracking of anchor transform animations                | ✅                                            | ❌                                   |
| Accounts for clipping ancestors and usable window area in overflow detection | ✅                                            | ❌                                   |
| Automatic repositioning when the keyboard changes usable window space        | ✅                                            | ❌                                   |
| Exposes `isPositioned`                                                       | ✅                                            | ❌                                   |
| Standalone `computePosition()` adapted for React Native                      | ✅                                            | ❌                                   |
| Official React DOM entry point under the same package name                   | ✅                                            | ❌                                   |
| Works in Expo Go                                                             | ❌<br><sub>Requires a development build</sub> | ✅                                   |

For keyboard avoidance, use `whileElementsMounted: autoUpdate` with the default options and add `flip()` or `shift()`. On iOS this covers a full-width keyboard docked at the bottom. On Android it uses keyboard (IME) insets. [Native geometry](https://github.com/rnports/floating-ui/blob/main/packages/floating-ui/src/UPSTREAM.md#geometry-and-clipping)

The official package supports Expo Go and is a starting point for basic overlays or older React Native projects. This package requires a native rebuild and can update positioning automatically. Device performance and package size have yet to be compared under the same conditions. [Official React Native docs](https://floating-ui.com/docs/react-native) · [Release source](https://github.com/floating-ui/floating-ui/tree/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-native)

### Migrating from the official package

- Replace `scrollProps` with `whileElementsMounted: autoUpdate`, or call `update()` from app events.
- Check layouts that relied on `offsetParent`. The positioning container comes from where the floating view mounts.
- Apply all of `floatingStyles` to the floating host. The official package sets `left` and `top`. This package uses translation.

## API and upstream documentation

| API                               | When to use it                                                                                                                                   | Official documentation                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useFloating`                     | Bind elements in a React component, apply positioning styles, and read positioning state.                                                        | [`useFloating`](https://floating-ui.com/docs/usefloating)                                                                                                                                   |
| `computePosition`                 | Read committed layout and position once outside the hook.                                                                                        | [`computePosition`](https://floating-ui.com/docs/computeposition)                                                                                                                           |
| `autoUpdate`                      | Subscribe to scroll, layout, and size changes. When calling it directly, run the returned cleanup function when positioning is no longer needed. | [`autoUpdate`](https://floating-ui.com/docs/autoupdate)                                                                                                                                     |
| `offset`, `flip`, `shift`         | Set the gap, try a fallback placement, or shift along the boundary.                                                                              | [`offset`](https://floating-ui.com/docs/offset) · [`flip`](https://floating-ui.com/docs/flip) · [`shift`](https://floating-ui.com/docs/shift)                                               |
| `autoPlacement`                   | Choose a placement based on available space.                                                                                                     | [`autoPlacement`](https://floating-ui.com/docs/autoplacement)                                                                                                                               |
| `arrow`, `size`, `hide`, `inline` | Position an arrow, constrain the floating element to available space, determine visibility, or position using multiple reference rects.          | [`arrow`](https://floating-ui.com/docs/arrow) · [`size`](https://floating-ui.com/docs/size) · [`hide`](https://floating-ui.com/docs/hide) · [`inline`](https://floating-ui.com/docs/inline) |

The upstream `@floating-ui/react` package provides interaction hooks and components.

## Native positioning conventions

| Scenario                         | Usage                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scrolling, layout, and animation | `ancestorScroll`, `ancestorResize`, `elementResize`, and `layoutShift` are enabled by default. To track continuous transform animations, call `autoUpdate` from `whileElementsMounted` with `{ animationFrame: true }`.                                                                                                                                                              |
| Same-window portal               | Mount the anchor and floating view in the same native window. A portal in that window can move the floating view out of the original container's clipping hierarchy. Positioning uses `absolute` and translation, and the positioning space supports positive, axis-aligned scaling. Apply rotation, skew, mirroring, or perspective to the floating view's content.                 |
| Boundaries and direction         | The default boundary is the intersection of clipping ancestors and usable window area. Supply a rect or array of rects in window coordinates to `boundary` to replace clipping ancestors, or a window rect to `rootBoundary` to replace the default usable area. `start` and `end` follow the floating host's effective layout direction. You can override it with `platform.isRTL`. |
| Virtual anchors                  | `getBoundingClientRect()` returns a rect in logical pixels in window coordinates. Point `contextElement` at a host view to inherit its clipping and observation scope. `inline()` can use the individual rects from `getClientRects()`. Track position changes that occur entirely in JS with `animationFrame: true` or a manual `update()`.                                         |
| Visibility and size              | `hide()` provides data for visibility decisions. The caller controls visibility. [Native layout commits and remeasurement with `size()`](https://github.com/rnports/floating-ui/blob/main/packages/floating-ui/src/UPSTREAM.md#react-positioning)                                                                                                                                                                                                        |

Set `rootBoundary: 'layoutViewport'` to use the window's safe-area or system-bar bounds before applying the keyboard inset. Clipping ancestors still limit the result. On Android, sized or offset windows follow their own decor bounds if the window manager resizes them. Rebuild the native app after upgrading to use this boundary.

## Compatibility

- The package ships ESM for web and React Native.
- The release checks cover React 18.3.1 with React DOM on web and React 19 with React Native.
- The native installation check uses React Native 0.79. The Expo example uses React Native 0.88 with Fabric. The iOS deployment target is 15.1. The Android minimum SDK is set by the host project.
- Native tooling selects the ESM native entry point through the `react-native` condition. Custom TypeScript configurations can select native declarations with `moduleResolution: "bundler"` and `customConditions: ["react-native"]`.

## Examples and maintenance

The Expo app in `docs/` serves the website on web and runs the demos on iOS and Android. After installing dependencies, run `pnpm --filter @rnports/floating-ui-docs run web` from the repository root. See the [website guide](https://github.com/rnports/floating-ui/blob/main/docs/README.md) for GitHub Pages deployment. The testing guide covers native builds and platform verification. The porting guide maps adaptations to upstream source.

[Testing and acceptance](https://github.com/rnports/floating-ui/blob/main/TESTING.md) · [Porting guide](https://github.com/rnports/floating-ui/blob/main/packages/floating-ui/src/UPSTREAM.md) · [Porting comparison](https://github.com/rnports/floating-ui/blob/main/packages/floating-ui/src/UPSTREAM.md#porting-comparison)

## License

[MIT](./LICENSE)
