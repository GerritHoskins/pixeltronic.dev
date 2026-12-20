// @ts-check
// The road page works without this file: links, snapping and the curtain are HTML and CSS.
// This adds the current stop on the timeline, the layer movement, the language link that
// stays on the current stop, the switch to normal flow when a panel's content is too tall, and
// the chevrons that move between a stop's product slides.

const root = document.documentElement;
const markers = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.snap')]);
const panels = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.panel')]);
const contents = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('.panel .content')]);
const links = [...document.querySelectorAll('.timeline a')];
const languageLink = /** @type {HTMLAnchorElement | null} */ (document.querySelector('[data-language-link]'));
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// Statistics. Umami counts the page view on its own; these events say how far a reader got and
// what they used. No event carries anything about the reader, and nothing is sent when the
// umami script is blocked, failed to load, or honours Do Not Track.
const language = root.lang;
/** @param {string} name @param {Record<string, string>} [data] */
function track(name, data) {
  try {
    /** @type {any} */ (window).umami?.track(name, { language, ...data });
  } catch { /* statistics must never break the page */ }
}
const seen = new Set();
/** A stop or product is reported once per visit. @param {string} name @param {string} key @param {string} id */
function trackOnce(name, key, id) {
  if (seen.has(name + id)) return;
  seen.add(name + id);
  track(name, { [key]: id });
}
let viewTimer = 0;
function viewed() {
  if (current < 0) return;
  trackOnce('road-stop-view', 'stop', markers[current].id);
  // A stop with product slides also reports the product it shows.
  const slides = panels[current].querySelector('.slides');
  if (!slides) return;
  const slide = slides.children[slideIndex(slides)];
  if (slide) trackOnce('road-product-view', 'product', slide.id.replace('product-', ''));
}

// The chevrons of a stop with product slides wave a few times when the stop comes on screen, until
// the reader has changed slides once. The movement is CSS: see .hint in road-products.css.
let hinting = true;
let hintedAt = 0;
/** @param {Element} slides */
const slideIndex = slides => Math.round(slides.scrollLeft / slides.clientWidth);
function hint() {
  panels.forEach((panel, i) => {
    const slides = panel.querySelector('.slides');
    if (!slides) return;
    slides.classList.toggle('hint', hinting && i === current);
    if (i === current) hintedAt = slideIndex(slides);
  });
}

let current = -1;
/** @param {number} index */
function setCurrent(index) {
  if (index === current) return;
  current = index;
  root.style.setProperty('--s', String(index));
  links.forEach((link, i) => {
    if (i === index) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  });
  if (languageLink) languageLink.hash = index > 0 ? markers[index].id : '';
  hint();
  // Counted as seen only if the reader stays: stops passed on the way to another are not.
  clearTimeout(viewTimer);
  viewTimer = setTimeout(viewed, 1000);
}

// Markers sit one screen apart while the panels are pinned; zero until measured.
let stopHeight = 0;
// False in the flow layout, where panels are not pinned and the page scrolls freely.
let pinned = true;
let queued = false;
function update() {
  queued = false;
  // The current stop is the last marker whose top edge has passed the middle of the screen.
  // Read from the markers' positions, not from an IntersectionObserver: a jump across several
  // stops moves a marker from above the screen to below it without it ever intersecting.
  const middle = root.clientHeight / 2;
  let index = 0;
  markers.forEach((marker, i) => {
    if (marker.getBoundingClientRect().top <= middle) index = i;
  });
  setCurrent(index);
  // Layer movement: the scroll position in screens, as --p. CSS does the rest.
  if (reducedMotion.matches || !stopHeight) root.style.removeProperty('--p');
  else root.style.setProperty('--p', (scrollY / stopHeight).toFixed(4));
}
function queueUpdate() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(update);
}
addEventListener('scroll', queueUpdate, { passive: true });
reducedMotion.addEventListener('change', queueUpdate);

// A pinned panel clips content taller than the screen (text zoom, long copy, a short window).
// When any stop is too tall, the page switches to normal flow: see "Flow" in road.css.
function fit() {
  const tooTall = contents.some(content => content.offsetHeight > root.clientHeight);
  if (tooTall !== root.classList.contains('flow')) {
    root.classList.toggle('flow', tooTall);
    // Stops sit at different offsets in the two layouts; stay on the stop the reader was on.
    const stop = current >= 0 ? markers[current] : document.getElementById(location.hash.slice(1));
    if (stop) stop.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  stopHeight = markers.length > 1 ? markers[1].offsetTop - markers[0].offsetTop : 0;
  pinned = markers.length > 0 && getComputedStyle(markers[0]).position === 'absolute';
  update();
}
const resizes = new ResizeObserver(fit);
contents.forEach(content => resizes.observe(content));
addEventListener('resize', fit);
fit();

// One wheel or trackpad gesture moves exactly one stop. CSS snapping alone does not give that
// for a wheel: Chromium passes several stops on one large delta and springs back on a small one,
// while Firefox and WebKit move a stop per wheel notch. Touch and the keyboard keep the native
// snapping. A gesture is a run of wheel events: a trackpad keeps sending ever smaller ones while
// its momentum decays, so a run only steps again when it is still going strong after a pause.
// Times are from performance.now(), which starts near zero: "never" must be earlier than that.
let lastWheel = -Infinity;
let lastStep = -Infinity;
let lastDelta = 0;
addEventListener('wheel', (event) => {
  const delta = event.deltaY;
  // Leave pinch-zoom, sideways scrolling and the free-scrolling flow layout alone.
  if (event.ctrlKey || !delta || Math.abs(event.deltaX) > Math.abs(delta) || !pinned) return;
  event.preventDefault();
  const now = performance.now();
  const newGesture = now - lastWheel > 180;
  const stillTurning = now - lastStep > 700 && Math.abs(delta) >= Math.abs(lastDelta);
  lastWheel = now;
  lastDelta = delta;
  if (!newGesture && !stillTurning) return;
  lastStep = now;
  const next = markers[current + Math.sign(delta)];
  if (next) next.scrollIntoView({ block: 'start' });
}, { passive: false });

// Keyboard: a link inside a covered panel can take focus; bring its stop on screen.
document.addEventListener('focusin', (event) => {
  const target = /** @type {Element} */ (event.target);
  const index = panels.indexOf(/** @type {HTMLElement} */ (target.closest('.panel')));
  if (index >= 0 && index !== current) markers[index].scrollIntoView({ block: 'start' });
});

// Product slides. A sideways swipe or trackpad scroll needs no script: the slides are a native
// scroller. The pager links and the big chevrons scroll it here instead of following their #link,
// which would also move the page and add a history entry.
document.addEventListener('click', (event) => {
  const target = /** @type {Element} */ (event.target);
  const id = target.closest('[data-go]')?.getAttribute('data-go') ?? target.closest('.pager a')?.getAttribute('href')?.slice(1);
  const slide = id ? document.getElementById(id) : null;
  const slides = slide?.closest('.slides');
  if (!slide || !slides) return;
  event.preventDefault();
  slides.scrollTo({ left: slide.offsetLeft });
});
// A slide in the middle has a product on both sides: its chevrons keep going the way the reader
// is travelling. They turn only when the move began with less than half of that slide on screen,
// so the small bounce at the end of a swipe does not turn them back.
for (const slides of document.querySelectorAll('.slides')) {
  let last = 0;
  slides.addEventListener('scroll', () => {
    if (slides.classList.contains('hint') && slideIndex(slides) !== hintedAt) {
      hinting = false;
      hint();
    }
    const position = slides.scrollLeft / slides.clientWidth;
    const from = last;
    const way = Math.sign(position - from);
    last = position;
    // The slack absorbs a resting position that is a fraction of a pixel short of a whole slide.
    const entering = way > 0 ? Math.ceil(position - 0.01) : Math.floor(position + 0.01);
    const arrow = /** @type {HTMLElement | null} */ (slides.children[entering]?.querySelector('.arrow[data-back]'));
    if (!way || !arrow || Math.abs(from - entering) < 0.5) return;
    for (const chevron of arrow.children) chevron.textContent = way > 0 ? '>' : '<';
    arrow.classList.toggle('back', way < 0);
    arrow.dataset.go = way > 0 ? arrow.dataset.on : arrow.dataset.back;
  }, { passive: true });
  // The product that is on screen once the slides have come to rest counts as seen.
  let settle = 0;
  slides.addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(() => { if (slides.closest('.panel') === panels[current]) viewed(); }, 600);
  }, { passive: true });
}
// A link to one product, #product-<id>: the browser does not bring a slide inside a pinned panel
// on screen by itself, so go to its stop and show the slide.
/** @param {boolean} toStop */
function showLinkedProduct(toStop) {
  const slide = /** @type {HTMLElement | null} */ (document.getElementById(location.hash.slice(1))?.closest('.slide'));
  const index = panels.indexOf(/** @type {HTMLElement} */ (slide?.closest('.panel')));
  if (!slide || index < 0) return;
  if (toStop) markers[index].scrollIntoView({ block: 'start', behavior: 'instant' });
  slide.parentElement?.scrollTo({ left: slide.offsetLeft, behavior: 'instant' });
}
// After a reload or going back, the browser restores the stop the reader was on; leave that alone.
const visit = /** @type {PerformanceNavigationTiming | undefined} */ (performance.getEntriesByType('navigation')[0]);
showLinkedProduct(!visit || visit.type === 'navigate');
addEventListener('hashchange', () => showLinkedProduct(true));
// The left and right arrow keys do the same while the stop with the slides is on screen.
addEventListener('keydown', (event) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
  const slides = panels[current]?.querySelector('.slides');
  if (!step || !slides || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  track('road-product-nav', { via: 'keys' });
  slides.scrollBy({ left: step * slides.clientWidth });
});

// Clicks worth knowing about: where readers jump, which proof they open, how they get in touch.
document.addEventListener('click', (event) => {
  const target = /** @type {Element} */ (event.target);
  if (target.closest('[data-go]')) return track('road-product-nav', { via: 'chevrons' });
  const link = target.closest('a');
  if (!link) return;
  const stop = markers[panels.indexOf(/** @type {HTMLElement} */ (link.closest('.panel')))]?.id ?? '';
  if (link.closest('.timeline')) track('road-timeline', { stop: link.hash.slice(1) });
  else if (link.matches('.button.language')) track('road-language', { to: link.hreflang });
  else if (link.matches('.button')) track('road-button', { button: link.matches('.contact') ? 'contact' : 'products' });
  else if (link.closest('.pager')) track('road-product-nav', { via: 'pager' });
  // The channel, never the address: "email", or the site a profile link leads to.
  else if (link.closest('.contacts')) track('road-contact', { channel: link.protocol === 'mailto:' ? 'email' : link.hostname.replace('www.', '') });
  else if (link.origin !== location.origin) track('road-outbound', { url: link.href, stop });
});
