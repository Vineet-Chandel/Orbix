import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
test('Orbix typography advertises licensed self-hosted fonts', () => {
  const css = read('./public/fonts/typography.css');
  for (const [, file] of css.matchAll(/url\(\.\/([^)]*\.woff2)\)/g)) {
    const path = new URL('./public/fonts/' + file, import.meta.url);
    assert.ok(existsSync(path), file);
    assert.equal(readFileSync(path).subarray(0,4).toString(), 'wOF2');
  }
  assert.match(css, /U\+20A0-20AB,U\+20AD-20C0/);
  assert.match(css, /U\+0900-097F/);
  for (const name of ['Geist', 'Noto-Sans-Devanagari']) assert.match(read('./public/fonts/' + name + '-LICENSE.txt'), /SIL OPEN FONT LICENSE/i);
});
test('shared semantic tokens and no global remote font dependency', () => {
  const html = read('./index.html'), css = read('./public/fonts/typography.css');
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
  assert.match(html, /rel="preload" href="\/fonts\/geist-latin-wght-normal\.woff2"/);
  for (const role of ['brand','display','heading','body','ui','editorial','mono']) assert.match(css, new RegExp('--font-' + role + ':'));
  assert.doesNotMatch(read('./src/index.css'), /MyCustomFont3|fontspring-demo/);
  assert.match(read('./tailwind.config.js'), /var\(--font-ui\)/);
  assert.match(read('./src/index.css'), /font-variant-numeric: tabular-nums/);
});
