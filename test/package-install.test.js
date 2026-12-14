import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function runNpm(args, cwd) {
  return execFileSync('npm', args, { cwd, encoding: 'utf8' });
}

function installHost(directory, dependencies, tarball) {
  mkdirSync(directory);
  writeFileSync(
    join(directory, 'package.json'),
    JSON.stringify({
      private: true,
      dependencies: { ...dependencies, '@rnports/floating-ui': tarball },
    }),
  );
  runNpm(['install', '--no-audit', '--no-fund'], directory);
  runNpm(['ls', '--all'], directory);
}

test('the tarball installs in standalone native and web projects', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'floating-ui-package-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));

  execFileSync('pnpm', ['--dir', 'packages/floating-ui', 'pack', '--pack-destination', directory]);
  const files = readdirSync(directory);
  assert.equal(files.length, 1);
  assert.match(files[0], /\.tgz$/);
  const tarball = join(directory, files[0]);
  const native = join(directory, 'native');
  installHost(native, { react: '19.0.0', 'react-native': '0.79.0' }, tarball);
  const nativeLockfile = JSON.parse(readFileSync(join(native, 'package-lock.json'), 'utf8'));
  const nativePackages = Object.keys(nativeLockfile.packages);
  assert.deepEqual(
    nativePackages.filter((path) => path.endsWith('node_modules/react')),
    ['node_modules/react'],
  );
  assert.deepEqual(
    nativePackages.filter((path) =>
      /node_modules\/(?:@floating-ui\/(?:dom|react-dom)|react-dom)$/.test(path),
    ),
    [],
  );
  execFileSync(
    process.execPath,
    [
      '--conditions=react-native',
      '--input-type=module',
      '-e',
      String.raw`
      import assert from 'node:assert/strict';
      import { readFileSync } from 'node:fs';
      import { createRequire } from 'node:module';
      const entry = import.meta.resolve('@rnports/floating-ui');
      assert.ok(entry.endsWith('/dist/index.js'));
      assert.equal(createRequire(entry)('react'), createRequire(import.meta.url)('react'));
      assert.doesNotMatch(
        readFileSync(new URL(entry), 'utf8'),
        /from ["'](?:@floating-ui\/(?:react-dom|dom)|react-dom)["']/,
      );
    `,
    ],
    { cwd: native },
  );

  const web = join(directory, 'web');
  installHost(
    web,
    { '@floating-ui/react-dom': '2.1.9', react: '18.3.1', 'react-dom': '18.3.1' },
    tarball,
  );
  const webLockfile = JSON.parse(readFileSync(join(web, 'package-lock.json'), 'utf8'));
  assert.ok(
    Object.keys(webLockfile.packages).every((path) => !path.endsWith('node_modules/react-native')),
  );
  execFileSync(
    process.execPath,
    [
      '--conditions=browser',
      '--input-type=module',
      '-e',
      `
      import assert from 'node:assert/strict';
        import { createRequire } from 'node:module';
      import { computePosition, offset, useFloating } from '@rnports/floating-ui';
        import { useFloating as upstreamUseFloating } from '@floating-ui/react-dom';
        assert.equal(useFloating, upstreamUseFloating);
        const appRequire = createRequire(import.meta.url);
        const upstreamRequire = createRequire(import.meta.resolve('@floating-ui/react-dom'));
        assert.equal(upstreamRequire.resolve('react'), appRequire.resolve('react'));
        assert.equal(upstreamRequire.resolve('react-dom'), appRequire.resolve('react-dom'));
      const { x, y } = await computePosition({}, {}, {
        placement: 'bottom-start',
        middleware: [offset(8)],
        platform: {
          isRTL: () => false,
          getElementRects: () => ({
            reference: { x: 20, y: 10, width: 40, height: 20 },
            floating: { x: 0, y: 0, width: 15, height: 10 },
          }),
        },
      });
      assert.deepEqual({ x, y }, { x: 20, y: 38 });
    `,
    ],
    { cwd: web },
  );
});
