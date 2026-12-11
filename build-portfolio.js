import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderRoad, validateRoadContent } from './road-page.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.join(root, 'dist');
const sources = new Map([
  // The privacy and not-found pages, and what they share.
  ['privacy.html', 'privacy.html'],
  ['404.html', '404.html'],
  ['styles.css', 'styles.css'],
  ['theme-toggle.js', 'theme-toggle.js'],
  ['favicon.ico', 'favicon.ico'],
  ['favicon.svg', 'favicon.svg'],
  ['apple-touch-icon.png', 'apple-touch-icon.png'],
  ['social-en.png', 'social-en.png'],
  ['social-de.png', 'social-de.png'],
  ['robots.txt', 'robots.txt'],
  ['sitemap.xml', 'sitemap.xml'],

  ['road.css', 'road.css'],
  ['road-products.css', 'road-products.css'],
  ['road.js', 'road.js'],
  ['anton-latin.woff2', 'anton-latin.woff2'],
  ['inter-latin.woff2', 'inter-latin.woff2'],
  ['font-licenses.txt', 'font-licenses.txt'],
  ['changelens-compare.png', 'changelens-compare.png'],
  ['changelens-report.png', 'changelens-report.png'],
  ['changelens-finding.png', 'changelens-finding.png'],
  ['screenshotai-answer.png', 'screenshotai-answer.png'],
  ['screenshotai-review.png', 'screenshotai-review.png'],
  ['housesignal-home.png', 'housesignal-home.png'],
  ['housesignal-history.png', 'housesignal-history.png'],
  ['housesignal-laundry.png', 'housesignal-laundry.png'],
]);
// The home page, "My road to Product Engineer", is one template rendered once per language; the
// first language is the default and is served at /, each other one from its own directory.
const roadTemplate = 'road-template.html';
const roadPages = new Map([
  ['index.html', 'road-content.en.json'],
  ['de/index.html', 'road-content.de.json'],
]);
// A directory is linked to with a trailing slash and served from its index.html.
const pageUrl = output => '/' + output.replace(/index\.html$/, '');
const indexed = pathname => (pathname === '' || pathname.endsWith('/') ? pathname + 'index.html' : pathname);

// Read every required input before touching the last successful build. Missing,
// unreadable or invalid source files must leave both output locations unchanged.
function readInput(source) {
  try {
    const sourcePath = path.join(root, source);
    if (!fs.statSync(sourcePath).isFile()) throw new Error('not a file');
    return fs.readFileSync(sourcePath);
  } catch (error) {
    throw new Error(`Required portfolio input ${source} could not be read.`, { cause: error });
  }
}
const inputs = new Map();
for (const [output, source] of sources) inputs.set(output, readInput(source));

const languages = new Map();
{
  const template = readInput(roadTemplate).toString('utf8');
  const contents = new Map();
  for (const [output, source] of roadPages) {
    const json = readInput(source).toString('utf8');
    let content;
    try {
      content = JSON.parse(json);
    } catch (error) {
      throw new Error(`${source} is not valid JSON.`, { cause: error });
    }
    validateRoadContent(content, source);
    if (content.url !== pageUrl(output)) throw new Error(`${source} must set url to ${pageUrl(output)}.`);
    contents.set(output, content);
  }
  // Switching language keeps the reader on the same stop, so every language needs the same stops.
  const [first, ...rest] = [...contents.values()].map(({ stops }) => stops.map(({ id }) => id).join(' '));
  if (rest.some(ids => ids !== first)) {
    throw new Error('The road content files must list the same stop ids in the same order.');
  }
  const built = [...contents.values()].map(({ lang, url }) => ({ lang, url }));
  for (const [output, content] of contents) {
    inputs.set(output, Buffer.from(renderRoad(template, content, built)));
    sources.set(output, roadTemplate);
    languages.set(output, content.lang);
  }
}

// Markup shared by several pages lives once in partials/. A page pulls one in with a comment
// alone on its line, <!-- include: partials/name.html -->, and a partial may include another.
// Expansion happens here, before validation, so every check below sees the page as shipped.
const partials = new Map();
function readPartial(name, from) {
  if (!/^partials\/[\w-]+\.html$/.test(name)) {
    throw new Error(`${from} includes ${name}, which is not an HTML file in partials/.`);
  }
  if (!partials.has(name)) {
    try {
      partials.set(name, fs.readFileSync(path.join(root, name), 'utf8').replace(/(?:\r?\n)+$/, ''));
    } catch (error) {
      throw new Error(`Required portfolio input ${name} could not be read.`, { cause: error });
    }
  }
  return partials.get(name);
}
function expandIncludes(html, from, chain = []) {
  const newline = html.includes('\r\n') ? '\r\n' : '\n';
  const expanded = html.replace(/^([ \t]*)<!--\s*include:\s*(\S+)\s*-->[ \t]*(?=\r?$)/gm, (_, indent, name) => {
    if (chain.includes(name)) throw new Error(`${from} includes ${name} in a loop.`);
    return expandIncludes(readPartial(name, from), name, [...chain, name])
      .split(/\r?\n/).map(line => (line ? indent + line : line)).join(newline);
  });
  if (/<!--\s*include:/.test(expanded)) {
    throw new Error(`${from} has an include that is not alone on its line.`);
  }
  return expanded;
}
for (const [output, bytes] of inputs) {
  if (output.endsWith('.html')) {
    inputs.set(output, Buffer.from(expandIncludes(bytes.toString('utf8'), sources.get(output))));
  }
}

function attributes(tag) {
  return new Map([...tag.matchAll(/\s([\w:-]+)\s*=\s*(["'])(.*?)\2/gs)]
    .map(([, name, , value]) => [name.toLowerCase(), value]));
}

const documents = new Map();
for (const [output, bytes] of inputs) {
  if (!output.endsWith('.html')) continue;
  const source = sources.get(output);
  const html = bytes.toString('utf8');
  // These are structural guards for the authored static pages, not an HTML parser.
  // Ignore comments and script/style contents so examples cannot create fake IDs.
  const markup = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<(?:script|style)\b[^>]*>)[\s\S]*?(<\/(?:script|style)>)/gi, '$1$2');
  if (!/^<!doctype html>/i.test(markup.trimStart())) {
    throw new Error(`${source} must be a complete HTML document.`);
  }
  for (const element of ['html', 'head', 'body']) {
    if ((markup.match(new RegExp(`<${element}\\b[^>]*>`, 'gi')) || []).length !== 1
      || (markup.match(new RegExp(`</${element}>`, 'gi')) || []).length !== 1) {
      throw new Error(`${source} must contain exactly one opening and closing ${element} tag.`);
    }
  }
  const htmlTag = markup.match(/<html\b[^>]*>/i)[0];
  const language = languages.get(output) ?? 'en';
  if (attributes(htmlTag).get('lang') !== language) {
    throw new Error(`${source} must declare its document language as ${language}.`);
  }
  const tags = [...markup.matchAll(/<[a-z][^>]*>/gi)].map(([tag]) => ({ tag, attrs: attributes(tag) }));
  // The road page has its own look and stylesheet; every other page shares styles.css.
  const stylesheet = roadPages.has(output) ? 'road.css' : 'styles.css';
  if (!tags.some(({ tag, attrs }) => /^<link\b/i.test(tag)
    && attrs.get('rel')?.split(/\s+/).includes('stylesheet') && [stylesheet, `/${stylesheet}`].includes(attrs.get('href')))) {
    throw new Error(`${source} must reference ${stylesheet} as a stylesheet.`);
  }
  const ids = tags.filter(({ attrs }) => attrs.has('id')).map(({ attrs }) => attrs.get('id'));
  if (new Set(ids).size !== ids.length) {
    throw new Error(`${source} contains duplicate element IDs.`);
  }
  documents.set(output, { ids: new Set(ids), tags });
}

for (const [output, { tags }] of documents) {
  for (const { attrs } of tags) {
    for (const attribute of ['href', 'src', 'poster']) {
      const reference = attrs.get(attribute);
      if (!reference || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(reference)) continue;
      const url = new URL(reference, `https://portfolio.invalid/${output}`);
      const target = indexed(decodeURIComponent(url.pathname).replace(/^\//, ''));
      if (!inputs.has(target)) {
        throw new Error(`${sources.get(output)} references an unshipped local file: ${reference}`);
      }
      if (url.hash && documents.has(target)
        && !documents.get(target).ids.has(decodeURIComponent(url.hash.slice(1)))) {
        throw new Error(`${sources.get(output)} links to a missing section: ${reference}`);
      }
    }
  }
}

fs.mkdirSync(distPath, { recursive: true });
fs.writeFileSync(path.join(root, 'index.html'), inputs.get('index.html'));
for (const [output, bytes] of inputs) {
  fs.mkdirSync(path.dirname(path.join(distPath, output)), { recursive: true });
  fs.writeFileSync(path.join(distPath, output), bytes);
}

console.log('Portfolio built from validated sources into the workspace and dist/.');
