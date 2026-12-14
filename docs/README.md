# Documentation and interactive demos

The Expo app shares the documentation, navigation, positioning preview, and demo gallery across web, iOS, and Android. The layout uses one column on narrow screens and adds columns on wider screens. Individual demos adapt positioning behavior to each platform.

The documentation is at `/`, the gallery is at `/demos`, and the keyboard demo is at `/keyboard`.

## Run locally

Use Node.js 24 and the pnpm version pinned in the root `package.json`, as in CI. Run the following
commands from the repository root.

```bash
git submodule update --init -- upstream/floating-ui
pnpm install --frozen-lockfile
pnpm --filter @rnports/floating-ui-docs run web
```

`pnpm --filter @rnports/floating-ui-docs run typecheck` builds the library before checking native and web types through the package exports.

## Preview the static site

```bash
pnpm --filter @rnports/floating-ui-docs run preview:web
```

This builds `docs/dist/` with an empty base path and serves it over HTTP. Open the URL printed in the terminal so the browser can load the site's CSS and scripts.

## Build for GitHub Pages

```bash
pnpm --filter @rnports/floating-ui-docs run export:web
node docs/test/static-export.mjs
```

The build exports `index.html`, `demos.html`, and `keyboard.html` to `docs/dist/`. The default base path is `/floating-ui`. If you set `PAGES_BASE_PATH`, pass the same value to the export check. Local previews and deployment builds write to the same directory. GitHub Actions rebuilds and uploads that directory on pushes to `main`.

Before the first deployment, set **Source** to **GitHub Actions** under **Settings → Pages → Build and deployment**. The workflow reads the site's base path from the Pages configuration.
