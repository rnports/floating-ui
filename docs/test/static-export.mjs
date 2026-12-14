import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { JSDOM } from 'jsdom';

const base = process.env.PAGES_BASE_PATH ?? '/floating-ui';
const output = new URL('../dist/', import.meta.url);
const pages = [
  ['index', 'Floating UI for React Native'],
  ['demos', 'Floating UI Demos'],
  ['keyboard', 'Keyboard'],
];

for (const [name, heading] of pages) {
  const html = readFileSync(new URL(`${name}.html`, output), 'utf8');
  const { document } = new JSDOM(html).window;
  assert.equal(document.documentElement.lang, 'en', name);
  assert.equal(document.querySelector('main h1')?.textContent.replace(/\s+/g, ' '), heading, name);
  assert.ok(document.title.endsWith('@rnports/floating-ui'), name);
  const links = [...document.querySelectorAll('header nav a')].map((link) =>
    link.getAttribute('href'),
  );
  assert.deepEqual(links.slice(0, 2), [`${base}/`, `${base}/demos`], name);

  const scripts = document.querySelectorAll('script[src*="/_expo/"]');
  assert.ok(scripts.length > 0, name);
  for (const script of scripts) {
    const src = script.getAttribute('src');
    assert.ok(src.startsWith(`${base}/_expo/`), src);
    assert.ok(existsSync(new URL(src.slice(base.length + 1), output)), src);
  }
}
