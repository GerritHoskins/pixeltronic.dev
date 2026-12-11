import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = name => fs.readFileSync(path.join(root, name));
const pages = ['dist/index.html', 'dist/de/index.html', 'dist/privacy.html', 'dist/404.html'];
// Every file below a directory, as paths with forward slashes.
const files = (directory) => fs.readdirSync(directory, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
  .sort();

// Pages are assembled from partials, so staleness is judged against a fresh build of the
// current sources in a scratch copy, not against the source files themselves.
test('checked-in generated files match a fresh build of their sources', (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-artifacts-test-'));
  t.after(() => {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('portfolio-artifacts-test-'));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile()) fs.copyFileSync(path.join(root, entry.name), path.join(directory, entry.name));
  }
  fs.cpSync(path.join(root, 'partials'), path.join(directory, 'partials'), { recursive: true });
  fs.rmSync(path.join(directory, 'index.html'), { force: true });
  const result = spawnSync(process.execPath, ['build-portfolio.js'], { cwd: directory, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const built = files(path.join(directory, 'dist'));
  assert.deepEqual(files(path.join(root, 'dist')), built, 'dist/ has missing or leftover files; run npm run build:portfolio');
  for (const name of built) {
    assert.deepEqual(read(`dist/${name}`), fs.readFileSync(path.join(directory, 'dist', name)), `dist/${name} is stale; run npm run build:portfolio`);
  }
  assert.deepEqual(read('index.html'), fs.readFileSync(path.join(directory, 'index.html')), 'index.html is stale; run npm run build:portfolio');
});

// The checks below read the built pages, which the test above ties to the sources.
for (const filename of pages) {
  test(`${filename} has valid inline scripts, unique IDs and working local references`, () => {
    const html = read(filename).toString();
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, 'duplicate ID');
    for (const [, attributes, script] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (attributes.includes('application/ld+json')) JSON.parse(script);
      else if (!attributes.includes('src=')) new vm.Script(script, { filename });
    }
    for (const [, reference] of html.matchAll(/\b(?:href|src|poster)="([^"]+)"/g)) {
      if (reference.startsWith('#')) assert.ok(ids.includes(reference.slice(1)), `missing target ${reference}`);
      else if (!/^(?:[a-z][\w+.-]*:|\/\/)/i.test(reference)) {
        // Every local URL is root-relative or sits on a page at the root; a directory serves its index.html.
        const local = reference.replace(/^\//, '').split(/[?#]/)[0].replace(/(^|\/)$/, '$1index.html');
        assert.ok(fs.statSync(path.join(root, 'dist', local), { throwIfNoEntry: false })?.isFile(), `missing shipped file ${reference}`);
      }
    }
  });
}

for (const filename of pages) {
  test(`${filename} has a CSP that allows each inline script by hash and nothing else inline`, () => {
    const html = read(filename).toString();
    const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)?.[1];
    assert.ok(policy, 'missing CSP meta');
    const directives = new Map(policy.split(';').map(part => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
    const scriptSrc = directives.get('script-src');
    assert.ok(scriptSrc, 'missing script-src');
    assert.ok(!scriptSrc.includes("'unsafe-inline'") && !scriptSrc.includes("'unsafe-eval'"), 'script-src must not allow unsafe inline or eval');
    assert.deepEqual(directives.get('object-src'), ["'none'"]);
    assert.deepEqual(directives.get('base-uri'), ["'none'"]);
    for (const [, attributes, script] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (attributes.includes('src=') || attributes.includes('application/ld+json')) continue;
      const hash = `'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`;
      assert.ok(scriptSrc.includes(hash), `inline script is not allowed by its hash ${hash}; update the CSP`);
    }
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'inline event handlers are blocked by the CSP');
  });
}

// The home page: the same stops in both languages, no placeholder copy, no inline script,
// and a language link on each page that points at the other.
test('the home pages ship without placeholders or inline scripts and point at each other', () => {
  const pages = { en: read('dist/index.html').toString(), de: read('dist/de/index.html').toString() };
  const stops = (html) => [...html.matchAll(/<span class="snap" id="([^"]+)"/g)].map(match => match[1]);
  assert.equal(stops(pages.en).length, 8);
  assert.deepEqual(stops(pages.de), stops(pages.en));
  for (const [language, html] of Object.entries(pages)) {
    const other = language === 'en' ? 'de' : 'en';
    assert.match(html, new RegExp(`<html lang="${language}">`));
    assert.doesNotMatch(html, /\[[^\]<>"]*\]/, 'bracketed placeholder in the shipped page');
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)(?! type="application\/ld\+json">)/i, 'inline script');
    for (const [code, url] of [['en', '/'], ['de', '/de/'], ['x-default', '/']]) assert.ok(html.includes(`<link rel="alternate" hreflang="${code}" href="https://pixeltronic.dev${url}">`), `missing ${code} alternate`);
    assert.ok(html.includes(`<link rel="canonical" href="https://pixeltronic.dev${language === 'de' ? '/de/' : '/'}">`), 'wrong canonical address');
    assert.ok(html.includes(`<a class="button language" href="${other === 'de' ? '/de/' : '/'}" hreflang="${other}"`), 'wrong language link');
    assert.doesNotMatch(html, /noindex/, 'the home page must be indexable');
    assert.ok(read('dist/sitemap.xml').toString().includes(`<loc>https://pixeltronic.dev${language === 'de' ? '/de/' : '/'}</loc>`), 'missing from the sitemap');
    assert.doesNotMatch(html, /tel:|\+49/, 'no phone number appears on the page');
  }
});

// What search results and link previews show.
test('the home pages name their author and ship their own link preview', () => {
  for (const [language, url] of [['en', '/'], ['de', '/de/']]) {
    const html = read(`dist${url}index.html`).toString();
    const meta = property => html.match(new RegExp(`<meta property="${property}" content="([^"]+)">`))?.[1];
    assert.match(html, /<title>[^<]*Gerrit Hoskins[^<]*<\/title>/);
    assert.match(html, /<meta name="description" content="[^"]*Gerrit Hoskins/);
    assert.equal(meta('og:url'), `https://pixeltronic.dev${url}`);
    assert.equal(meta('og:image'), `https://pixeltronic.dev/social-${language}.png`);
    // Width and height sit at bytes 16 and 20 of a PNG.
    const image = read(`dist/social-${language}.png`);
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)].map(String), [meta('og:image:width'), meta('og:image:height')]);
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
    const person = graph.find(node => node['@type'] === 'Person');
    assert.equal(person.name, 'Gerrit Hoskins');
    for (const profile of person.sameAs) assert.ok(html.includes(`href="${profile}"`), `${profile} is not linked on the page`);
    assert.equal(person.sameAs.length, 2);
    assert.equal(graph.find(node => node['@type'] === 'ProfilePage').mainEntity['@id'], person['@id']);
    assert.doesNotMatch(JSON.stringify(graph), /@pixeltronic|mailto:/, 'the email address stays out of the structured data');
  }
});
