import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceNames = ['privacy.html', '404.html', 'styles.css', 'theme-toggle.js', 'favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'social-en.png', 'social-de.png', 'robots.txt', 'sitemap.xml', 'road.css', 'road-products.css', 'road.js', 'anton-latin.woff2', 'inter-latin.woff2', 'font-licenses.txt', 'changelens-compare.png', 'changelens-report.png', 'changelens-finding.png', 'screenshotai-answer.png', 'screenshotai-review.png', 'housesignal-home.png', 'housesignal-history.png', 'housesignal-laundry.png'];
// Each source is copied under its own name. The home page is rendered instead: one template and
// one content file per language, the default language at the root and each other in a directory.
const roadSources = ['road-template.html', 'road-content.en.json', 'road-content.de.json'];
const roadOutputs = ['index.html', 'de/index.html'];
const outputNames = [...sourceNames, ...roadOutputs];
// Every file below a directory, as paths with forward slashes.
const files = (directory) => fs.readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
  .sort();
// Shared markup the pages pull in with <!-- include: partials/name.html -->.
const partialNames = ['partials/head.html', 'partials/analytics.html', 'partials/theme-toggle.html', 'partials/site-bar.html'];
const snapshot = new Map([...sourceNames, ...roadSources, ...partialNames, 'build-portfolio.js', 'road-page.js', 'package.json']
  .map((name) => [name, fs.readFileSync(path.join(root, name))]));

function fixture(t, withOutputs = true) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-build-test-'));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('portfolio-build-test-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(directory, 'partials'));
  for (const [name, bytes] of snapshot) fs.writeFileSync(path.join(directory, name), bytes);
  if (withOutputs) {
    fs.mkdirSync(path.join(directory, 'dist', 'de'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'index.html'), 'previous root output');
    for (const name of outputNames) fs.writeFileSync(path.join(directory, 'dist', name), `previous ${name}`);
  }
  return directory;
}

function build(directory) {
  return spawnSync(process.execPath, ['build-portfolio.js'], { cwd: directory, encoding: 'utf8' });
}

function previousOutputsAreUntouched(directory) {
  assert.equal(fs.readFileSync(path.join(directory, 'index.html'), 'utf8'), 'previous root output');
  assert.deepEqual(files(path.join(directory, 'dist')), [...outputNames].sort());
  for (const name of outputNames) {
    assert.equal(fs.readFileSync(path.join(directory, 'dist', name), 'utf8'), `previous ${name}`);
  }
}

for (const missing of [...sourceNames, ...roadSources, ...partialNames]) {
  test(`missing ${missing} leaves the previous build untouched`, (t) => {
    const directory = fixture(t);
    fs.unlinkSync(path.join(directory, missing));
    const result = build(directory);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`Required portfolio input ${missing.replaceAll('.', '\\.')}`));
    previousOutputsAreUntouched(directory);
  });
}

test('a non-file input is rejected before writing', (t) => {
  const directory = fixture(t);
  fs.unlinkSync(path.join(directory, 'favicon.svg'));
  fs.mkdirSync(path.join(directory, 'favicon.svg'));
  assert.notEqual(build(directory).status, 0);
  previousOutputsAreUntouched(directory);
});

test('an invalid fresh build does not create outputs', (t) => {
  const directory = fixture(t, false);
  fs.unlinkSync(path.join(directory, 'privacy.html'));
  assert.notEqual(build(directory).status, 0);
  assert.equal(fs.existsSync(path.join(directory, 'dist')), false);
  assert.equal(fs.existsSync(path.join(directory, 'index.html')), false);
});

const invalidPages = [
  ['road-template.html', 'missing doctype', (html) => html.replace(/<!doctype html>/i, ''), /complete HTML document/],
  ['road-template.html', 'missing language', (html) => html.replace('lang="{{lang}}"', ''), /document language/],
  ['road-template.html', 'missing stylesheet', (html) => html.replace('href="/road.css"', 'href="/other.css"'), /reference road.css/],
  ['privacy.html', 'missing stylesheet', (html) => html.replace('href="styles.css"', 'href="other.css"'), /reference styles.css/],
  ['privacy.html', 'duplicate ID', (html) => html.replace('</body>', '<div id="main"></div></body>'), /duplicate element IDs/],
  ['privacy.html', 'missing fragment', (html) => html.replace('href="#main"', 'href="#not-a-section"'), /missing section/],
  ['404.html', 'missing body close', (html) => html.replace('</body>', ''), /opening and closing body/],
  ['privacy.html', 'duplicate html close', (html) => `${html}</html>`, /opening and closing html/],
  ['privacy.html', 'unshipped local link', (html) => html.replace('href="/#product-engineer"', 'href="/missing.html"'), /unshipped local file/],
  ['privacy.html', 'broken cross-page fragment', (html) => html.replace('href="/#product-engineer"', 'href="/de/#missing"'), /missing section/],
  ['road-template.html', 'unshipped script', (html) => html.replace('src="/road.js"', 'src="/missing.js"'), /unshipped local file/],
  ['privacy.html', 'include outside partials/', (html) => html.replace('partials/head.html', '../build-portfolio.js'), /not an HTML file in partials/],
  ['404.html', 'include sharing its line', (html) => html.replace('<!-- include: partials/analytics.html -->', '<p><!-- include: partials/analytics.html --></p>'), /not alone on its line/],
];

for (const [name, issue, mutate, message] of invalidPages) {
  test(`${issue} in ${name} leaves previous outputs untouched`, (t) => {
    const directory = fixture(t);
    fs.writeFileSync(path.join(directory, name), mutate(snapshot.get(name).toString('utf8')));
    const result = build(directory);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
    previousOutputsAreUntouched(directory);
  });
}

test('a partial that includes itself is rejected before writing', (t) => {
  const directory = fixture(t);
  fs.appendFileSync(path.join(directory, 'partials/site-bar.html'), '<!-- include: partials/site-bar.html -->\n');
  const result = build(directory);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /in a loop/);
  previousOutputsAreUntouched(directory);
});

test('build copies assets byte-for-byte, expands every include and is repeatable', (t) => {
  const directory = fixture(t);
  const text = (name) => snapshot.get(name).toString('utf8').trimEnd();
  for (let run = 0; run < 2; run += 1) {
    const result = build(directory);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(files(path.join(directory, 'dist')), [...outputNames].sort());
    assert.deepEqual(fs.readFileSync(path.join(directory, 'index.html')), fs.readFileSync(path.join(directory, 'dist', 'index.html')));
    for (const name of sourceNames) {
      const built = fs.readFileSync(path.join(directory, 'dist', name));
      if (!name.endsWith('.html')) { assert.deepEqual(built, snapshot.get(name)); continue; }
      const html = built.toString('utf8');
      assert.doesNotMatch(html, /<!--\s*include:/, `${name} still has an include`);
      // These pages share the head and analytics; the nested toggle arrives through the bar.
      for (const line of [...text('partials/head.html').split(/\r?\n/), ...text('partials/analytics.html').split(/\r?\n/)]) {
        assert.ok(html.includes(line), `${name} lacks ${line}`);
      }
    }
    // The home page has its own head, and shares only the analytics tags.
    for (const [page, language] of [['index.html', 'en'], ['de/index.html', 'de']]) {
      const html = fs.readFileSync(path.join(directory, 'dist', page), 'utf8');
      assert.doesNotMatch(html, /<!--\s*include:|\{\{/, `${page} still has an include or a placeholder`);
      assert.match(html, new RegExp(`<html lang="${language}">`));
      for (const line of text('partials/analytics.html').split(/\r?\n/)) assert.ok(html.includes(line), `${page} lacks ${line}`);
    }
    const privacy = fs.readFileSync(path.join(directory, 'dist', 'privacy.html'), 'utf8');
    assert.ok(privacy.includes(text('partials/theme-toggle.html').split(/\r?\n/)[0]), 'privacy.html lacks the theme toggle');
  }
});

const invalidRoadContent = [
  ['a bracketed placeholder', 'road-content.en.json', (json) => json.replace('released through the stores.', 'Crash-free sessions reached [Y]%.'), /bracketed placeholder: \[Y\]/],
  ['a stop missing from one language', 'road-content.de.json', (json) => json.replace('"id": "bitburst"', '"id": "bitburst-de"'), /same stop ids in the same order/],
  ['a repeated stop id', 'road-content.en.json', (json) => json.replace('"id": "bitburst"', '"id": "foundations"'), /repeats the stop id foundations/],
  ['invalid JSON', 'road-content.de.json', (json) => json.slice(0, -3), /road-content\.de\.json is not valid JSON/],
  ['an unknown template placeholder', 'road-template.html', (html) => html.replace('{{title}}', '{{headline}}'), /unknown placeholder: headline/],
];

for (const [issue, name, mutate, message] of invalidRoadContent) {
  test(`${issue} in ${name} leaves previous outputs untouched`, (t) => {
    const directory = fixture(t);
    fs.writeFileSync(path.join(directory, name), mutate(snapshot.get(name).toString('utf8')));
    const result = build(directory);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
    previousOutputsAreUntouched(directory);
  });
}

test('valid single-quoted links, root links, queries and cross-page fragments are accepted', (t) => {
  const directory = fixture(t);
  const html = snapshot.get('privacy.html').toString('utf8')
    .replace('</body>', '<a href="/de/?from=privacy#bitburst">German</a><a href=\'/\'>Home</a></body>');
  fs.writeFileSync(path.join(directory, 'privacy.html'), html);
  const result = build(directory);
  assert.equal(result.status, 0, result.stderr);
});

test('comments and script strings do not create fake IDs or local references', (t) => {
  const directory = fixture(t);
  const html = snapshot.get('privacy.html').toString('utf8').replace('</body>', `
    <!-- <div id="main"><a href="missing.html">Example</a></div> -->
    <script>const example = '<div id="main"><a href="missing.html">Example</a></div>';</script>
    </body>`);
  fs.writeFileSync(path.join(directory, 'privacy.html'), html);
  const result = build(directory);
  assert.equal(result.status, 0, result.stderr);
});
