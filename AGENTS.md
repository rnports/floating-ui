# @rnports/floating-ui

- Use English for repository documentation. Use the installed `codebase-memory` skill for structural codebase exploration.
- Before changing positioning, observation, React APIs, or platform entry points, check the upstream implementation, applicable tests, and platform boundaries at the release commit for the locked npm version. Prefer reusing Core, portable utilities, and the official web entry point. Follow upstream algorithms, branches, and lifecycles when integrating React Native capabilities. In `@see` links for ported methods, use the release commit SHA and relevant line numbers. For React Native-specific methods, explain the upstream call path and why the adaptation is needed. [Porting guide](./packages/floating-ui/src/UPSTREAM.md)
- When changing positioning, observation, or public APIs, check callers, remove superseded logic that has no callers, and document and regression-test the platform differences that remain. Verify comparable behavior against the locked npm artifacts and use the acceptance matrix for affected platforms. For every change, run at least lint and type checking for the library and example. Record what you verified and what you could not verify. [Testing and acceptance](./TESTING.md)
- Use only `iPhone 18 Pro (floating-ui)` and `Medium_Phone_floating-ui` for simulator and emulator verification. Look up each device by name, confirm its UDID or serial number, and target it explicitly. Pause device verification if the dedicated device is unavailable. [Native modules](./TESTING.md#native-modules)

## Expo documentation and demo app

- Use `docs/` for the website and to verify the demos on iOS, Android, and web. Before changing Expo, EAS, or React Native APIs, confirm the Expo major version in `docs/package.json`. Read `https://docs.expo.dev/versions/v<major>.0.0/` for that version first, then use `https://docs.expo.dev/llms.txt` to find the relevant documentation.
- Put Expo Router routes in `docs/src/app/` and keep non-route code outside that directory. To add an Expo dependency, run `npx expo install <package>` from `docs/`.
- Change native behavior in `packages/floating-ui/` and the Expo app configuration. The configuration generates `docs/ios/` and `docs/android/`. Verify native changes by rebuilding the example for the dedicated simulator or emulator, or by using an EAS development build.
