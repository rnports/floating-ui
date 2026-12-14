import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import ts from 'typescript';

const require = createRequire(import.meta.url);
const webFixture = fileURLToPath(new URL('./package-web-types.mts', import.meta.url));
const nativeFixture = fileURLToPath(new URL('./package-native-types.mts', import.meta.url));

function assertTypes(fixture, options) {
  const program = ts.createProgram([fixture], {
    ...options,
    noEmit: true,
    strict: true,
    types: [],
    skipLibCheck: true,
  });
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => process.cwd(),
      getNewLine: () => '\n',
    }),
  );
}

test('the workspace links a publishable library with built entry points', () => {
  const repository = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const manifestPath = require.resolve('@rnports/floating-ui/package.json');
  const manifest = require(manifestPath);

  assert.equal(repository.private, true);
  assert.equal(
    realpathSync(manifestPath),
    realpathSync(new URL('../packages/floating-ui/package.json', import.meta.url)),
  );
  assert.notEqual(manifest.private, true);
  assert.equal(manifest.type, 'module');
  const dist = readdirSync(new URL('./dist/', pathToFileURL(manifestPath))).sort();
  assert.deepEqual(dist, ['index.d.ts', 'index.js', 'index.web.d.ts', 'index.web.js']);
  for (const dependency of [
    '@testing-library/react-native',
    '@types/jest',
    '@types/jsdom',
    'expo',
    'jest',
    'jest-expo',
    'jsdom',
    'oxfmt',
    'oxlint',
    'react-native-reanimated',
    'react-native-web',
  ]) {
    assert.equal(manifest.dependencies?.[dependency], undefined, dependency);
    assert.equal(manifest.devDependencies?.[dependency], undefined, dependency);
  }
});

/** @see https://github.com/floating-ui/floating-ui/blob/12d94738472e922e1b3fa31b02b2b61b9ed77e6a/packages/react-dom/src/index.ts#L1-L20 */
test('Web ESM exposes official React DOM with and without the browser condition', () => {
  for (const conditions of [[], ['react-native', 'browser'], ['browser']]) {
    execFileSync(process.execPath, [
      ...conditions.map((condition) => `--conditions=${condition}`),
      '--input-type=module',
      '-e',
      `
        import assert from 'node:assert/strict';
        import * as actual from '@rnports/floating-ui';
        import * as expected from '@floating-ui/react-dom';
        assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
        assert.equal(actual.useFloating, expected.useFloating);
        assert.match(import.meta.resolve('@rnports/floating-ui'), /\\/dist\\/index\\.web\\.js$/);
      `,
    ]);
  }
});

test('the Web root declarations match React DOM in bundler and Node resolution', () => {
  const configurations = [
    { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler },
    {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      customConditions: ['browser', 'react-native'],
    },
    { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext },
  ];
  for (const config of configurations) assertTypes(webFixture, config);
});

test('the package declares the official Web implementation as an optional peer', () => {
  const manifest = require('@rnports/floating-ui/package.json');
  assert.equal(manifest.dependencies['@floating-ui/react-dom'], undefined);
  assert.equal(manifest.peerDependencies['@floating-ui/react-dom'], '^2.1.9');
  assert.equal(manifest.peerDependenciesMeta['@floating-ui/react-dom'].optional, true);
});

test('react-native selects the ESM-only native runtime and declarations', () => {
  const manifest = require('@rnports/floating-ui/package.json');
  assert.equal(manifest['react-native'], './dist/index.js');

  execFileSync(process.execPath, [
    '--conditions=react-native',
    '--input-type=module',
    '-e',
    `
    import assert from 'node:assert/strict';
    import {createRequire} from 'node:module';
    const require = createRequire(import.meta.url);
    assert.match(import.meta.resolve('@rnports/floating-ui'), /\\/dist\\/index\\.js$/);
    assert.match(require.resolve('@rnports/floating-ui'), /\\/dist\\/index\\.js$/);
  `,
  ]);
  const options = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ['react-native'],
  };
  const resolved = ts.resolveModuleName(
    '@rnports/floating-ui',
    nativeFixture,
    options,
    ts.sys,
    undefined,
    undefined,
    ts.ModuleKind.ESNext,
  ).resolvedModule;
  assert.match(resolved?.resolvedFileName ?? '', /\/dist\/index\.d\.ts$/);
  assertTypes(nativeFixture, options);
});
