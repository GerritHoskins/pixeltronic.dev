import { test, expect } from '@playwright/test';

// The acceptance checks for the "road to Product Engineer" page. The config emulates reduced
// motion for every test; the checks that need the layers to move opt back in below.
const pages = [['en', '/'], ['de', '/de/']];
const stopIds = ['start', 'foundations', 'iso-gruppe', 'apollo-optik', 'bitburst', 'meinestadt', 'changelens', 'product-engineer'];
const desktop = { width: 1280, height: 800 };

test.use({ viewport: desktop });

test.beforeEach(async ({ context, page, baseURL }) => {
  // Default deny: tests never depend on external services such as the analytics hosts.
  await context.route('**/*', route => new URL(route.request().url()).origin === baseURL
    ? route.continue() : route.abort());
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.__runtimeErrors = errors;
});

test.afterEach(async ({ page }) => {
  expect(page.__runtimeErrors).toEqual([]);
});

/** The scroll position in screens: a whole number when the page rests on a stop. */
const position = page => page.evaluate(() => scrollY / document.documentElement.clientHeight);
async function restsOn(page, index) {
  await expect.poll(() => position(page), { message: `rests on stop ${index}` }).toBeCloseTo(index, 2);
  await expect(page.locator('.timeline a').nth(index)).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('.timeline [aria-current]')).toHaveCount(1);
}

test('each timeline link lands on its stop and marks it as the current step', async ({ page }) => {
  await page.goto('/');
  await restsOn(page, 0);
  // Far jumps in both directions first: the current step must survive skipping stops.
  for (const index of [7, 0, 3, 1, 2, 4, 5, 6]) {
    await page.locator('.timeline a').nth(index).click();
    await restsOn(page, index);
    expect(new URL(page.url()).hash).toBe(`#${stopIds[index]}`);
  }
});

test('one scroll gesture moves exactly one stop and rests on a whole stop', async ({ page }) => {
  await page.goto('/');
  await restsOn(page, 0);
  await page.mouse.move(400, 400);
  // Wheel events closer together than the pause below belong to one gesture.
  const gesture = async (deltas, stop) => {
    await page.waitForTimeout(250);
    if (deltas.length === 1) {
      await page.mouse.wheel(0, deltas[0]); // real input
    } else {
      // A run of events is dispatched inside the page in one go. Sent one by one from here, a
      // busy machine can stretch the gaps past the pause that starts a new gesture.
      await page.evaluate((run) => {
        for (const deltaY of run) {
          document.documentElement.dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true }));
        }
      }, deltas);
    }
    await restsOn(page, stop);
    // No late movement either: the stop still holds after the gesture has died away.
    await page.waitForTimeout(400);
    await restsOn(page, stop);
  };
  await gesture([100], 1); // one notch of a mouse wheel
  await gesture([120, 120, 120], 2); // a flick of three notches
  await gesture([2600], 3); // one throw of several screens
  await gesture([90, 160, 140, 110, 80, 60, 45, 30, 22, 15, 10, 6, 3, 1], 4); // a trackpad swipe and its momentum
  await gesture([-100], 3);
  await gesture([-2600], 2);
});

test('keyboard scrolling rests on a whole stop', async ({ page }) => {
  await page.goto('/');
  await restsOn(page, 0);
  await page.keyboard.press('PageDown');
  await restsOn(page, 1);
  await page.keyboard.press('Space');
  await restsOn(page, 2);
  await page.keyboard.press('PageUp');
  await restsOn(page, 1);
  // End goes to the last stop, except where the engine will not pass a stop even for a key
  // (WebKit). Either way the page comes to rest on a whole stop.
  await page.keyboard.press('End');
  await expect.poll(async () => { const at = await position(page); return at > 1 && Math.abs(at - Math.round(at)) < 0.005; }).toBe(true);
});

for (const [language, path] of pages) {
  test(`${language}: a URL with a stop's hash loads at that stop`, async ({ page }) => {
    for (const index of [5, 7, 1]) {
      await page.goto('about:blank');
      await page.goto(`${path}#${stopIds[index]}`);
      await restsOn(page, index);
      await expect(page.locator('.panel').nth(index).locator('h1, h2')).toBeInViewport();
    }
  });

  test(`${language}: a URL with a product's hash loads at that product`, async ({ page, browserName }) => {
    for (const id of ['house-signal', 'screenshot-ai', 'changelens']) {
      await page.goto('about:blank');
      await page.goto(`${path}#product-${id}`);
      await restsOn(page, 6);
      await expect(page.locator(`#product-${id}`)).toBeInViewport({ ratio: 0.99 });
    }
    // A link followed while the page is already open.
    await page.evaluate(() => { scrollTo(0, 0); location.hash = '#product-house-signal'; });
    await restsOn(page, 6);
    await expect(page.locator('#product-house-signal')).toBeInViewport({ ratio: 0.99 });
    // A reload keeps the product, but does not pull back a reader who has moved to another stop.
    // WebKit itself returns to the link's target on every reload, so only the first part holds there.
    await page.reload();
    await restsOn(page, 6);
    await expect(page.locator('#product-house-signal')).toBeInViewport({ ratio: 0.99 });
    if (browserName === 'webkit') return;
    await page.evaluate(() => document.getElementById('iso-gruppe').scrollIntoView());
    await restsOn(page, 2);
    await page.reload();
    await restsOn(page, 2);
  });

  test(`${language}: "Get in touch" lands on the last stop from every stop`, async ({ page }) => {
    for (let index = 0; index < stopIds.length; index += 1) {
      await page.goto('about:blank');
      await page.goto(`${path}#${stopIds[index]}`);
      await restsOn(page, index);
      await page.locator('.button.contact').click();
      await restsOn(page, 7);
      await expect(page.getByRole('link', { name: 'contact@pixeltronic.dev' })).toBeInViewport();
    }
  });
}

test('DE / EN changes the language and stays on the same stop', async ({ page }) => {
  await page.goto('/#bitburst');
  await restsOn(page, 4);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.button.language .current')).toHaveText('EN');
  await page.locator('.button.language').click();
  await expect(page).toHaveURL(/\/de\/#bitburst$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('.button.language .current')).toHaveText('DE');
  await restsOn(page, 4);
  // And back again from a stop reached by scrolling, not by a link.
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 500);
  await restsOn(page, 5);
  await page.locator('.button.language').click();
  await expect(page).toHaveURL(/:\d+\/#meinestadt$/);
  await restsOn(page, 5);
  for (const [code, href] of [['en', '/'], ['de', '/de/'], ['x-default', '/']]) {
    await expect(page.locator(`link[rel="alternate"][hreflang="${code}"]`)).toHaveAttribute('href', `https://pixeltronic.dev${href}`);
  }
});

const transforms = page => page.evaluate(() => [...document.querySelectorAll('.content, .numeral, .sticker, .shots img')]
  .map(element => ({ panel: [...document.querySelectorAll('.panel')].indexOf(element.closest('.panel')), type: element.className || element.tagName, y: new DOMMatrix(getComputedStyle(element).transform).f })));

test('with reduced motion on, no layer moves', async ({ page }) => {
  await page.goto('/#apollo-optik');
  await restsOn(page, 3);
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--p'))).toBe('');
  // Every layer of every stop sits where it rests, whatever the scroll position.
  for (const { panel, type, y } of await transforms(page)) expect(y, `${type} of stop ${panel}`).toBeCloseTo(0, 1);
});

test.describe('with motion allowed', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('layers are offset by their distance from the scroll position and rest at zero', async ({ page }) => {
    await page.goto('/#apollo-optik');
    await restsOn(page, 3);
    const layers = await transforms(page);
    for (const { panel, type, y } of layers.filter(layer => layer.panel === 3)) expect(y, `${type} of the resting stop`).toBeCloseTo(0, 0);
    const content = index => layers.find(layer => layer.panel === index && layer.type === 'content').y;
    const numeral = index => layers.find(layer => layer.panel === index && layer.type === 'numeral').y;
    // Stop 4 is one screen ahead: its content has 18% of a screen still to travel, its year lags.
    expect(content(4)).toBeCloseTo(0.18 * desktop.height, 0);
    expect(numeral(4)).toBeCloseTo(-0.30 * desktop.height, 0);
    expect(content(2)).toBeCloseTo(-0.18 * desktop.height, 0);
  });
});

/** Every panel's content must lie inside its panel: a pinned panel clips what does not. */
const clipped = page => page.evaluate(() => [...document.querySelectorAll('.panel')]
  .filter(panel => panel.querySelector('.content').offsetHeight > panel.clientHeight + 1)
  .map(panel => panel.getAttribute('aria-labelledby')));

for (const [language, path] of pages) {
  // 640 x 400 is what a 1280 x 800 window becomes at 200% zoom.
  for (const viewport of [{ width: 1280, height: 640 }, { width: 640, height: 400 }, { width: 360, height: 640 }]) {
    test(`${language}: no content is cut off at ${viewport.width} x ${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      expect(await clipped(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      // Links still land on their stop when the panels are in normal flow.
      await page.locator('.timeline a').nth(6).click();
      await expect(page.locator('.timeline a').nth(6)).toHaveAttribute('aria-current', 'step');
      await expect(page.locator('#changelens-title')).toBeInViewport();
    });
  }
}

test('content that grows taller than the screen is not cut off', async ({ page }) => {
  await page.goto('/#bitburst');
  await restsOn(page, 4);
  expect(await clipped(page)).toEqual([]);
  await expect(page.locator('html')).not.toHaveClass(/flow/);
  // Stands in for text-only zoom or longer copy, which no media query can see.
  await page.addStyleTag({ content: '.body { font-size: 60px !important; }' });
  await expect(page.locator('html')).toHaveClass(/flow/);
  expect(await clipped(page)).toEqual([]);
  await expect(page.locator('.timeline a').nth(4)).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('#bitburst-title')).toBeInViewport();
});

for (const [language, path] of pages) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
    test(`${language}: nothing sits under the buttons or the bottom bar at ${viewport.width} x ${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      for (let index = 0; index < stopIds.length; index += 1) {
        await page.goto('about:blank');
        await page.goto(`${path}#${stopIds[index]}`);
        await expect(page.locator('.timeline a').nth(index)).toHaveAttribute('aria-current', 'step');
        const problems = await page.evaluate((stop) => {
          const panel = document.querySelectorAll('.panel')[stop];
          const top = Math.max(...[...document.querySelectorAll('.controls .button')].map(button => button.getBoundingClientRect().bottom));
          const bar = document.querySelector('.timeline').getBoundingClientRect();
          const panelBox = panel.getBoundingClientRect();
          const found = [];
          // A stop with product slides is checked one slide at a time, each scrolled into place.
          const slides = [...panel.querySelectorAll('.slide')];
          const elements = (slides.length ? slides : [panel]).flatMap(part => [...part.querySelectorAll('.content :is(p, h1, h2, h3, li, a, img)')].map(element => [part, element]));
          for (const [part, element] of elements) {
            if (part !== panel) part.parentElement.scrollLeft = part.offsetLeft;
            const box = element.getBoundingClientRect();
            if (!box.width || !box.height) continue;
            const name = `${element.tagName.toLowerCase()} "${(element.textContent || element.alt).slice(0, 24)}"`;
            if (box.top < top) found.push(`${name} is under the buttons`);
            // In a pinned panel the bar covers the bottom of the screen; in normal flow the
            // panel is taller than the screen and must leave room for the bar at its own end.
            const limit = panelBox.height > innerHeight + 1 ? panelBox.bottom - bar.height : bar.top;
            if (box.bottom > limit + 0.5) found.push(`${name} is under the bottom bar`);
            if (box.left < 0 || box.right > innerWidth) found.push(`${name} leaves the screen sideways`);
          }
          return found;
        }, index);
        expect(problems, `stop ${stopIds[index]}`).toEqual([]);
      }
    });
  }
}

// One stop too tall for the screen switches the whole page to normal flow, so copy must stay short
// enough for the stops to fill one screen each on the usual phones.
for (const [language, path] of pages) {
  test(`${language}: every stop fits one screen on common phones`, async ({ page }) => {
    for (const viewport of [{ width: 375, height: 812 }, { width: 390, height: 844 }, { width: 412, height: 915 }]) {
      await page.setViewportSize(viewport);
      await page.goto(path);
      // Measure with the page's own fonts: ready alone can resolve before they are in use.
      await page.evaluate(async () => {
        await Promise.all([...document.fonts].map(font => font.load()));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const tooTall = await page.evaluate(() => [...document.querySelectorAll('.panel .content')]
        .filter(content => content.offsetHeight > innerHeight)
        .map(content => `${content.querySelector('h1, h2').id}: ${content.offsetHeight}px`));
      expect(tooTall, `${viewport.width} x ${viewport.height}`).toEqual([]);
      await expect(page.locator('html')).not.toHaveClass(/flow/);
    }
  });
}

// A heading is sized to its column, which stops growing on a wide screen, so that no word is cut in two.
for (const [language, path] of pages) {
  test(`${language}: no heading breaks inside a word, from a phone to an ultrawide screen`, async ({ page }) => {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of [[320, 640], [390, 844], [721, 900], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2000, 1000], [2560, 1440], [3440, 1440]]) {
      await page.setViewportSize({ width, height });
      const split = await page.evaluate(() => {
        const split = [];
        for (const heading of document.querySelectorAll('.content :is(h1, h2)')) {
          const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const word of node.textContent.matchAll(/\S+/g)) {
              const range = document.createRange();
              range.setStart(node, word.index);
              range.setEnd(node, word.index + word[0].length);
              const tops = [...range.getClientRects()].filter(box => box.width > 0).map(box => Math.round(box.top));
              if (Math.max(...tops) - Math.min(...tops) > 4) split.push(word[0]);
            }
          }
        }
        return split;
      });
      expect(split, `${width} × ${height}`).toEqual([]);
    }
  });
}

test('both layouts fit phone, tablet and desktop widths', async ({ page }) => {
  for (const [, path] of pages) {
    await page.goto(path);
    for (const width of [320, 390, 641, 720, 721, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}`).toBeLessThanOrEqual(width);
      // The fixed buttons add no scroll width when they do not fit, so their boxes are checked: on screen, side by side.
      const buttons = await page.locator('.controls .button').evaluateAll(all => all.map(button => button.getBoundingClientRect()).map(({ left, right }) => [left, right]));
      expect(buttons.flat().every((edge, at, edges) => edge >= 0 && edge <= width && (at === 0 || edge >= edges[at - 1])), `${path} buttons at ${width}: ${buttons}`).toBe(true);
      // The rail becomes the bottom bar at 720px.
      const bar = await page.locator('.timeline').boundingBox();
      expect(bar.width > bar.height, `${path} at ${width}`).toBe(width <= 720);
    }
  }
});

test('every control is reachable by keyboard with a visible focus ring', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit' && process.platform === 'win32', 'Windows WebKit omits anchors from keyboard traversal; required on Linux CI.');
  const tab = () => page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
  await page.goto('/');
  await restsOn(page, 0);
  const expected = ['DE / EN', 'My products', 'Get in touch', 'Start', '2010', '2017', '2019', '2021', '2023', 'Now', 'Next', 'Start in 2010 ↓', 'Webview Browser plugin', 'Next stop ↓'];
  for (const text of expected) {
    await tab();
    const focused = page.locator(':focus');
    await expect(focused).toHaveText(text);
    const ring = await focused.evaluate(element => {
      const style = getComputedStyle(element);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
    });
    // Three CSS pixels; an engine may round that to whole device pixels.
    expect(ring.style, text).toBe('solid');
    expect(ring.width, text).toBeGreaterThanOrEqual(2.5);
  }
  // Focus moved into the second stop, which was covered: its stop came on screen with it.
  await restsOn(page, 1);
});

test('text contrast is at least 4.5:1, or 3:1 for large text', async ({ page }) => {
  for (const [, path] of pages) {
    await page.goto(path);
    const failures = await page.evaluate(() => {
      const channel = value => (value /= 255) <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(Number);
      const luminance = color => { const [r, g, b] = rgb(color).map(channel); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      const opaque = color => { const parts = color.match(/[\d.]+/g); return parts.length < 4 || Number(parts[3]) === 1; };
      const background = (element) => {
        for (let node = element; node; node = node.parentElement) {
          const color = getComputedStyle(node).backgroundColor;
          if (opaque(color)) return color;
        }
        return 'rgb(255, 255, 255)';
      };
      const found = [];
      for (const element of document.querySelectorAll('.controls a, .timeline a, .content :is(p, h1, h2, h3, a, span, b)')) {
        if (![...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) continue;
        const style = getComputedStyle(element);
        const [light, dark] = [luminance(style.color), luminance(background(element))].sort((a, b) => b - a);
        const ratio = (light + 0.05) / (dark + 0.05);
        const size = parseFloat(style.fontSize);
        const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5)) found.push(`${element.textContent.trim().slice(0, 30)}: ${ratio.toFixed(2)}`);
      }
      return found;
    });
    expect(failures, path).toEqual([]);
  }
});

test('the Now stop shows its products one at a time: pager links, the big arrow and the arrow keys', async ({ page }) => {
  await page.goto('/#changelens');
  const shown = async (id) => {
    await expect(page.locator(`#product-${id}`)).toBeInViewport({ ratio: 0.99 });
    // Moving sideways leaves the page on the same stop and the address alone.
    await restsOn(page, 6);
    expect(new URL(page.url()).hash).toBe('#changelens');
  };
  // The arrow lies behind the content; click it at a point where it is what the pointer hits.
  const clickArrow = async (id) => {
    const point = await page.locator(`#product-${id} .arrow`).evaluate((arrow) => {
      const box = arrow.getBoundingClientRect();
      for (let x = box.right - 4; x > box.left; x -= 8) {
        for (let y = box.top + 4; y < Math.min(box.bottom, innerHeight); y += 8) {
          if (arrow.contains(document.elementFromPoint(x, y))) return { x, y };
        }
      }
      return null;
    });
    expect(point, `the arrow of ${id} can be reached`).not.toBeNull();
    await page.mouse.click(point.x, point.y);
  };
  await shown('changelens');
  await page.getByRole('link', { name: 'Next product: ScreenshotAI' }).click();
  await shown('screenshot-ai');
  // The middle product's chevrons keep going the way the reader came: forward here.
  const middle = page.locator('#product-screenshot-ai .arrow');
  await expect(middle).toHaveText('>>>');
  await clickArrow('screenshot-ai');
  await shown('house-signal');
  // The last product's chevrons point back, one product, and the middle ones now point back too.
  await clickArrow('house-signal');
  await shown('screenshot-ai');
  await expect(middle).toHaveText('<<<');
  await clickArrow('screenshot-ai');
  await shown('changelens');
  await page.keyboard.press('ArrowRight');
  await shown('screenshot-ai');
  await expect(middle).toHaveText('>>>');
  await page.keyboard.press('ArrowRight');
  await shown('house-signal');
  await page.getByRole('link', { name: 'Previous product: ScreenshotAI' }).click();
  await shown('screenshot-ai');
  await expect(middle).toHaveText('<<<');
  await page.keyboard.press('ArrowLeft');
  await shown('changelens');
});

test.describe('with motion allowed, the product chevrons', () => {
  test.use({ reducedMotion: 'no-preference' });
  const waves = page => page.locator('#product-changelens .arrow span').evaluateAll(chevrons => chevrons
    .flatMap(chevron => chevron.getAnimations()).map(({ effect }) => effect.getComputedTiming().endTime));

  test('wave for under five seconds when the stop appears, until the reader changes slides', async ({ page }) => {
    await page.goto('/');
    await restsOn(page, 0);
    expect(await waves(page)).toEqual([]);
    await page.locator('.timeline a').nth(6).click();
    await expect.poll(async () => (await waves(page)).length).toBe(3);
    // The first 400 ms are a still delay.
    expect(Math.max(...await waves(page)) - 400).toBeLessThan(5000);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#product-screenshot-ai')).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.slides.hint')).toHaveCount(0);
    // It does not come back on a later visit to the stop.
    await page.locator('.timeline a').nth(2).click();
    await restsOn(page, 2);
    await page.locator('.timeline a').nth(6).click();
    await restsOn(page, 6);
    await expect(page.locator('.slides.hint')).toHaveCount(0);
  });

  test('still wave for a reader who followed a link to one product', async ({ page }) => {
    await page.goto('/#product-house-signal');
    await restsOn(page, 6);
    await expect(page.locator('#product-house-signal')).toBeInViewport({ ratio: 0.99 });
    await page.waitForTimeout(500);
    await expect(page.locator('.slides.hint')).toHaveCount(1);
  });
});

test('umami receives the stops and products a reader sees and the actions they take', async ({ page }) => {
  // Stands in for the umami script, which the default-deny route blocks.
  await page.addInitScript(() => { window.sent = []; window.umami = { track: (name, data) => window.sent.push([name, data]) }; });
  const sent = async (name, data) => expect.poll(() => page.evaluate(() => window.sent), { message: `${name} ${JSON.stringify(data)}` })
    .toContainEqual([name, { language: 'en', ...data }]);
  const count = name => page.evaluate(name => window.sent.filter(([sent]) => sent === name).length, name);
  await page.goto('/');
  await sent('road-stop-view', { stop: 'start' });

  await page.getByRole('navigation').getByRole('link', { name: '2019' }).click();
  await sent('road-timeline', { stop: 'apollo-optik' });
  await sent('road-stop-view', { stop: 'apollo-optik' });
  // Links that leave the page are followed in the same tab: keep the page so the events can be read.
  await page.evaluate(() => document.addEventListener('click', event => { if (event.target.closest('a[href^="http"], a[href^="mailto"], .button.language')) event.preventDefault(); }));
  await page.getByRole('link', { name: 'Charge portal migration' }).click();
  await sent('road-outbound', { url: 'https://github.com/GerritHoskins/charge-portal', stop: 'apollo-optik' });

  await page.getByRole('link', { name: 'My products' }).click();
  await sent('road-button', { button: 'products' });
  await sent('road-stop-view', { stop: 'changelens' });
  await sent('road-product-view', { product: 'changelens' });
  // Stops passed on the way were not stopped at, so they are not reported as seen.
  expect(await page.evaluate(() => window.sent.filter(([name]) => name === 'road-stop-view').map(([, data]) => data.stop))).toEqual(['start', 'apollo-optik', 'changelens']);
  await page.getByRole('link', { name: 'Next product: ScreenshotAI' }).click();
  await sent('road-product-nav', { via: 'pager' });
  await sent('road-product-view', { product: 'screenshot-ai' });
  await page.keyboard.press('ArrowRight');
  await sent('road-product-nav', { via: 'keys' });
  await sent('road-product-view', { product: 'house-signal' });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#product-changelens')).toBeInViewport({ ratio: 0.99 });
  await page.waitForTimeout(800);
  // Each stop and product is reported once per visit, however often it is shown.
  expect(await count('road-product-view')).toBe(3);

  await page.locator('.button.contact').click();
  await sent('road-button', { button: 'contact' });
  await sent('road-stop-view', { stop: 'product-engineer' });
  await page.getByRole('link', { name: 'contact@pixeltronic.dev' }).click();
  await sent('road-contact', { channel: 'email' });
  await page.getByRole('link', { name: /linkedin.com/ }).click();
  await sent('road-contact', { channel: 'linkedin.com' });
  await page.locator('.button.language').click();
  await sent('road-language', { to: 'de' });
  // No event carries an address, a name or anything typed: only these keys, with fixed values.
  const keys = await page.evaluate(() => [...new Set(window.sent.flatMap(([, data]) => Object.keys(data)))].sort());
  expect(keys).toEqual(['button', 'channel', 'language', 'product', 'stop', 'to', 'url', 'via']);
});

test('the page works when the umami script is missing', async ({ page }) => {
  await page.goto('/');
  expect(await page.evaluate(() => typeof window.umami)).toBe('undefined');
  await page.getByRole('link', { name: 'My products' }).click();
  await restsOn(page, 6);
});

test('the fonts and screenshots are served by the site itself', async ({ page }) => {
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url())));
  await page.goto('/#changelens');
  await restsOn(page, 6);
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => ['400 20px Anton', '500 20px Inter'].map(font => document.fonts.check(font)))).toEqual([true, true]);
  for (const image of await page.locator('.shots img').all()) {
    await expect(image).toHaveJSProperty('complete', true);
    // The stated size is the file's own, so the box the browser reserves has the right shape.
    expect(await image.evaluate(element => [element.naturalWidth, element.naturalHeight].join())).toBe([await image.getAttribute('width'), await image.getAttribute('height')].join());
    expect(await image.getAttribute('alt')).toMatch(/^(ChangeLens|ScreenshotAI|HouseSignal) /);
  }
  const fonts = requests.filter(url => /\.woff2$/.test(url.pathname)).map(url => url.host);
  expect(fonts.length).toBe(2);
  expect(new Set(fonts)).toEqual(new Set([new URL(page.url()).host]));
});
