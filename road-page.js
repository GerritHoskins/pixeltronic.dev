// Renders the "road to Product Engineer" page for one language from road-template.html and a
// road-content.<lang>.json file. Stops are data: one entry in `stops` adds a panel, its snap
// marker and its timeline link. Used by build-portfolio.js; nothing here runs in the browser.

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The size of a phone capture, used for a screenshot that states none.
const shotSize = { width: 780, height: 1688 };

function check(condition, name, message) {
  if (!condition) throw new Error(`${name} ${message}`);
}

export function validateRoadContent(content, name) {
  // An example outcome such as "[X]%" is a placeholder, not a fact, and must never ship.
  const placeholder = JSON.stringify(content).match(/\[[^\]"]*\]/);
  check(!placeholder, name, `contains a bracketed placeholder: ${placeholder?.[0]}`);
  for (const key of ['lang', 'url', 'title', 'description', 'jobTitle', 'socialAlt']) {
    check(typeof content[key] === 'string' && content[key], name, `needs a ${key}.`);
  }
  for (const key of ['lang', 'url', 'label']) {
    check(typeof content.switch?.[key] === 'string', name, `needs switch.${key}.`);
  }
  for (const key of ['timeline', 'contact', 'contactShort', 'next', 'proof', 'outcome']) {
    check(typeof content.ui?.[key] === 'string', name, `needs ui.${key}.`);
  }
  check(Array.isArray(content.stops) && content.stops.length >= 2, name, 'needs at least two stops.');
  const ids = new Set();
  for (const stop of content.stops) {
    check(/^[a-z][a-z0-9-]*$/.test(stop.id ?? ''), name, `has a stop without a usable id: ${stop.id}`);
    check(!ids.has(stop.id), name, `repeats the stop id ${stop.id}.`);
    ids.add(stop.id);
    check(/^#[0-9a-f]{6}$/i.test(stop.color ?? ''), name, `stop ${stop.id} needs a six-digit hex color.`);
    for (const key of ['label', 'meta', 'body']) {
      check(typeof stop[key] === 'string' && stop[key], name, `stop ${stop.id} needs a ${key}.`);
    }
    check(stop.heading?.length, name, `stop ${stop.id} needs a heading.`);
  }
  for (const stop of content.stops.filter(({ products }) => products)) {
    for (const key of ['products', 'productsLink', 'productsShort', 'previousProduct', 'nextProduct']) {
      check(typeof content.ui[key] === 'string', name, `needs ui.${key} for the products of stop ${stop.id}.`);
    }
    for (const product of stop.products) {
      check(/^[a-z][a-z0-9-]*$/.test(product.id ?? ''), name, `has a product without a usable id: ${product.id}`);
      check(!ids.has(product.id), name, `repeats the id ${product.id}.`);
      ids.add(product.id);
      check(/^#[0-9a-f]{6}$/i.test(product.color ?? ''), name, `product ${product.id} needs a six-digit hex color.`);
      for (const key of ['meta', 'body']) {
        check(typeof product[key] === 'string' && product[key], name, `product ${product.id} needs a ${key}.`);
      }
      check(product.heading?.length, name, `product ${product.id} needs a heading.`);
    }
  }
  check(content.stops.at(-1).kind === 'goal', name, 'must end on the goal stop that "Get in touch" opens.');
}

// A stop or product may state one `link` or a list of them; each is its own line.
const more = item => [].concat(item.link ?? []).map(({ href, text }) => link(href, text, 'more'));

function link(href, text, className) {
  const external = /^https?:/.test(href) ? ' rel="noopener"' : '';
  return `<a${className ? ` class="${className}"` : ''} href="${escapeHtml(href)}"${external}>${escapeHtml(text)}</a>`;
}

// The .content block of a stop or of one product slide. `tail` is what follows the text: links.
function block(item, tag, ui, tail) {
  const heading = [].concat(item.heading).map(escapeHtml).join('<br>');
  const text = [
    `<p class="meta">${escapeHtml(item.meta)}</p>`,
    `<${tag} id="${item.id}-title">${heading}</${tag}>`,
  ];
  if (item.adds) text.push(`<p class="sticker">+ ${escapeHtml(item.adds)}</p>`);
  // **keyword** in a body marks a highlighted phrase.
  text.push(`<p class="body">${escapeHtml(item.body).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</p>`);
  if (item.outcome) {
    text.push(`<div class="outcome"><p class="chip">${escapeHtml(ui.outcome)}</p><p>${escapeHtml(item.outcome)}</p></div>`);
  }
  if (item.proof) {
    text.push(`<p class="proof"><b>${escapeHtml(ui.proof)} </b>${link(item.proof.href, item.proof.text)} - ${escapeHtml(item.proof.note)}</p>`);
  }
  text.push(...tail);
  if (item.contacts) {
    text.push(`<h3>${escapeHtml(item.contactHeading)}</h3>`, '<ul class="contacts">',
      ...item.contacts.map(({ label, href, text: value }) =>
        `  <li><span>${escapeHtml(label)}</span>${link(href, value)}</li>`),
      '</ul>');
  }
  if (item.legal) text.push(`<p class="legal">${link(item.legal.href, item.legal.text)}</p>`);
  // The size lets the browser reserve the image's box; phone captures are the default.
  const shots = item.shots?.map(({ src, alt, width = shotSize.width, height = shotSize.height }) =>
    `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" width="${width}" height="${height}" decoding="async">`);
  if (!shots) return ['<div class="content">', ...text.map(line => `  ${line}`), '</div>'];
  const wide = item.shots.some(({ width = shotSize.width, height = shotSize.height }) => width > height);
  return ['<div class="content">', '  <div class="text">', ...text.map(line => `    ${line}`), '  </div>',
    `  <div class="shots${wide ? ' wide' : ''}">`, ...shots.map(line => `    ${line}`), '  </div>', '</div>'];
}

// A stop with `products` shows them side by side: the stop itself is the first slide, and a
// sideways swipe, the pager links or the big chevrons reveal the others.
function slides(stop, ui) {
  const items = [stop, ...stop.products];
  const name = item => item.name ?? [].concat(item.heading).join(' ');
  const lines = [`<div class="slides" role="group" aria-label="${escapeHtml(ui.products)}">`];
  items.forEach((item, at) => {
    const previous = items[at - 1];
    const next = items[at + 1];
    const tail = more(item);
    tail.push('<p class="pager">',
      previous ? `  <a href="#product-${previous.id}" aria-label="${escapeHtml(`${ui.previousProduct}: ${name(previous)}`)}">← ${escapeHtml(name(previous))}</a>` : '',
      `  <span>${at + 1} / ${items.length}</span>`,
      next ? `  <a href="#product-${next.id}" aria-label="${escapeHtml(`${ui.nextProduct}: ${name(next)}`)}">${escapeHtml(name(next))} →</a>` : '',
      '</p>');
    // Big chevrons in the type of the numerals: forward, or back one on the last slide. On a
    // slide in the middle road.js turns them to keep going the way the reader came. Decoration
    // that road.js makes clickable; the pager links do the same job.
    const target = next ?? previous;
    const ways = previous && next ? ` data-back="product-${previous.id}" data-on="product-${next.id}"` : '';
    lines.push(
      `  <div class="slide${item.shots ? ' with-shots' : ''}" id="product-${item.id}" style="--bg: ${item.color}">`,
      `    <span class="arrow${next ? '' : ' back'}" aria-hidden="true" data-go="product-${target.id}"${ways}>${`<span>${next ? '&gt;' : '&lt;'}</span>`.repeat(3)}</span>`,
      ...block(item, 'h2', ui, tail.filter(Boolean)).map(line => `    ${line}`),
      '  </div>');
  });
  lines.push('</div>');
  return lines;
}

function panel(stop, index, content) {
  const { ui, stops } = content;
  const next = stops[index + 1];
  const tail = [];
  if (stop.link) tail.push(...more(stop));
  else if (next && stop.kind !== 'goal') tail.push(link(`#${next.id}`, stop.next ?? ui.next, 'next'));
  const classes = ['panel', stop.kind, stop.shots && !stop.products && 'with-shots', stop.products && 'with-products'].filter(Boolean).join(' ');
  const lines = [
    // The marker, not the pinned panel, is the snap point and the target of #links.
    `<span class="snap" id="${stop.id}" style="--i: ${index}"></span>`,
    `<section class="${classes}" style="--i: ${index}; --bg: ${stop.color}" aria-labelledby="${stop.id}-title">`,
  ];
  if (stop.numeral) lines.push(`  <p class="numeral" aria-hidden="true">${escapeHtml(stop.numeral)}</p>`);
  const inner = stop.products ? slides(stop, ui) : block(stop, index === 0 ? 'h1' : 'h2', ui, tail);
  lines.push(...inner.map(line => `  ${line}`), '</section>');
  return lines.map(line => `    ${line}`).join('\n');
}

function controls(content, languages) {
  // Both codes in a fixed order with the current one underlined; the link leads to the other. road.js keeps the
  // current stop's #id on it, so switching language stays on the same stop.
  const codes = languages.map(({ lang }) => lang).sort().map(lang => lang === content.lang
    ? `<span class="current">${lang.toUpperCase()}</span>` : lang.toUpperCase()).join(' / ');
  const goal = content.stops.at(-1);
  return [
    '  <header class="controls">',
    `    <a class="button language" href="${escapeHtml(content.switch.url)}" hreflang="${content.switch.lang}" aria-label="${escapeHtml(content.switch.label)}" data-language-link>${codes}</a>`,
    // A stop that lists products gets its own button, between the two.
    ...content.stops.filter(({ products }) => products).map(stop =>
      `    <a class="button products" href="#${stop.id}" data-short="${escapeHtml(content.ui.productsShort)}">${escapeHtml(content.ui.productsLink)}</a>`),
    `    <a class="button contact" href="#${goal.id}" data-short="${escapeHtml(content.ui.contactShort)}">${escapeHtml(content.ui.contact)}</a>`,
    '  </header>',
  ].join('\n');
}

function timeline(content) {
  return [
    `  <nav class="timeline" aria-label="${escapeHtml(content.ui.timeline)}">`,
    '    <span class="track" aria-hidden="true"></span>',
    '    <span class="progress" aria-hidden="true"></span>',
    '    <span class="marker" aria-hidden="true"></span>',
    ...content.stops.map((stop, index) =>
      `    <a href="#${stop.id}"${index === 0 ? ' aria-current="step"' : ''}>${escapeHtml(stop.label)}</a>`),
    '  </nav>',
  ].join('\n');
}

const origin = 'https://pixeltronic.dev';
const locales = { en: 'en_US', de: 'de_DE' };

// Tells search engines whose page this is. The profiles are the web links among the contacts; the
// email address stays out. This is a data block, which the browser never runs, so the CSP needs no hash.
function structuredData({ lang, url, title, description, jobTitle, stops }) {
  const person = `${origin}/#person`;
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${origin}/#website`, url: `${origin}/`, name: 'pixeltronic.dev', publisher: { '@id': person } },
      { '@type': 'ProfilePage', '@id': `${origin}${url}#page`, url: `${origin}${url}`, name: title, description, inLanguage: lang, isPartOf: { '@id': `${origin}/#website` }, mainEntity: { '@id': person } },
      {
        '@type': 'Person', '@id': person, name: 'Gerrit Hoskins', url: `${origin}/`, jobTitle,
        sameAs: (stops.at(-1).contacts ?? []).map(({ href }) => href).filter(href => href.startsWith('https:')),
      },
    ],
  };
  // "<" is escaped so that no text can close the script element.
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/**
 * @param {string} template road-template.html
 * @param {any} content the page's own language file, already validated
 * @param {{lang: string, url: string}[]} languages every language the page is built in, default first
 */
export function renderRoad(template, content, languages) {
  const alternates = [...languages, { lang: 'x-default', url: languages[0].url }].map(({ lang, url }) =>
    `  <link rel="alternate" hreflang="${lang}" href="https://pixeltronic.dev${url}">`).join('\n');
  const localeTags = languages.map(({ lang }) =>
    `  <meta property="og:locale${lang === content.lang ? '' : ':alternate'}" content="${locales[lang]}">`).join('\n');
  const values = {
    lang: content.lang,
    title: escapeHtml(content.title),
    description: escapeHtml(content.description),
    url: content.url,
    alternates,
    locales: localeTags,
    socialAlt: escapeHtml(content.socialAlt),
    structuredData: structuredData(content),
    count: String(content.stops.length),
    controls: controls(content, languages),
    timeline: timeline(content),
    stops: content.stops.map((stop, index) => panel(stop, index, content)).join('\n'),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`road-template.html uses an unknown placeholder: ${key}`);
    return values[key];
  });
}
