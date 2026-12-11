# pixeltronic.dev

A static site whose home page is “My road to Product Engineer”: a full-screen timeline of eight stops, in English at `/` and in German at `/de/`. A privacy page and a “page not found” page complete it.

## Source and generated files

Edit `road-template.html`, `road.css`, `road-products.css` and `road.js` for the home page, the two content files (below) for its text, and `privacy.html` / `404.html` for the supporting pages, which share `styles.css` (the road page's look for a document: its fonts, the top bar, the theme button). The fonts, the screenshots and the icons (`favicon.svg`, `favicon.ico`, `apple-touch-icon.png`) are required build inputs. `favicon.svg` is the icon source; after changing it, run `npm run build:icons` to regenerate the `.ico` and touch icon. `social-en.png` and `social-de.png` are the pictures a shared link shows; after changing the first stop's heading, its color, or `jobTitle`, run `npm run build:social` and update `socialAlt` to match. `robots.txt` and `sitemap.xml` ship as-is; `404.html` is served for missing paths at any depth, so its local URLs must stay root-relative.

Markup that pages repeat lives in `partials/`: the head boilerplate with the theme bootstrap script, the analytics tags, the top bar and the theme button. A page pulls one in with `<!-- include: partials/name.html -->` alone on its line; a partial may include another. The build expands includes before it validates a page, so a change to a partial reaches every page that uses it. The home page uses only the analytics partial. `theme-toggle.js` defines the `<theme-toggle>` element that wires the theme button on the privacy page; the button stays hidden until that script has run.

Each page declares a Content-Security-Policy `<meta>` tag. Inline scripts are allowed only by SHA-256 hash, and a unit check fails if an inline script changes without its hash. Put new page logic in a `.js` file instead. The home page runs no inline script; its `application/ld+json` block is data for search engines, rendered by `road-page.js`.

`npm run build:portfolio` validates the inputs before writing `index.html` and the release directory, `dist/`. The root `index.html` and files in `dist/` are tracked generated outputs: rebuild them after source changes and include the resulting changes with the source commit. Do not edit the generated copies independently. The build does not delete a file from `dist/` whose source is gone; remove it by hand, and a unit check fails until you do.

`road.js` and `theme-toggle.js` are checked by `npm run check:types` with the settings in `jsconfig.json`; that is part of `npm run check`. Nothing is compiled: the browser runs these files as written. The build uses Node's standard library.

The home page is rendered by `road-page.js` from `road-template.html` and one content file per language, `road-content.en.json` and `road-content.de.json`. A stop is one entry in `stops`: it adds a panel, its snap marker and its timeline link, and both languages must list the same stop ids in the same order. A stop may list `products`: the stop itself becomes the first of several slides inside its panel, moved between by a sideways swipe, the pager links, the big chevrons or the arrow keys (styles in `road-products.css`); a screenshot that is not a 780 × 1688 phone capture states its `width` and `height`. `**phrase**` in a body highlights it. An optional `outcome` on a stop renders a dashed outcome box; the build rejects bracketed placeholders such as `[X]%` anywhere in the content. A content file's `url` must match where the build writes its page: `/` for the first language, `/de/` for German. The page self-hosts its fonts (`anton-latin.woff2`, `inter-latin.woff2`, licences in `font-licenses.txt`). `road.js` reports to umami, beyond the page view the umami script counts itself: `road-stop-view` and `road-product-view` (once per visit, only for a stop the reader stays on for a second), `road-timeline`, `road-button`, `road-language`, `road-product-nav`, `road-outbound` and `road-contact` (the channel, never the address). No event carries anything about the reader. The last stop links to the privacy page, which describes these counts; keep the two in step.

## Local checks

Use Node.js 22 or newer and npm. Install the locked development tools:

```sh
npm ci
npx playwright install chromium firefox webkit
```

On a fresh Linux runner, Playwright may also need its operating-system dependencies; use `npx playwright install --with-deps chromium firefox webkit` there.

```sh
npm run build:portfolio
npm run check
```

The check suite combines dependency-free Node checks, a type check of the annotated scripts, and Playwright browser regressions in Chromium, Firefox, and WebKit. Build first: the checks deliberately do not rebuild for you. Unit checks reject stale generated files, and browser checks serve the existing `dist/` on port 4173. Set `PORT` to use another port when that one is taken. The parts can also be run separately:

```sh
npm run check:unit
npm run check:types
npm run check:browser
```

Browser regressions use local pages and intercept external requests. They must not depend on live fonts or analytics. Keep assertions on user-visible behavior: one stop per scroll, the timeline and the product slides, keyboard order and focus visibility, readable theme colors, and narrow-screen overflow. Build checks cover missing or invalid inputs and generated-output consistency.

CI installs the locked tools and browser engines, builds, runs `npm run check`, then runs `git diff --exit-code -- index.html dist` so an omitted generated update fails the job. After all checks pass, it packages that same `dist/` as the `github-pages` artifact with one-day retention. Branch and pull-request runs exercise packaging without publishing.

Windows WebKit omits links from native Tab traversal, including on an isolated HTML page. Its keyboard-link cases are explicitly skipped on Windows and required on Linux CI; Chromium and Firefox still run them. On macOS the tests use WebKit's Option+Tab link-navigation shortcut. A local engine launch failure is an environment failure, not a passing test; the complete three-engine CI run remains required.

## Publishing

The workflow in `.github/workflows/checks.yml` is written for GitHub Pages: a push to `main` runs the checks and packages `dist/`, then the dependent `deploy` job publishes that exact artifact through the `github-pages` environment. Failed or cancelled checks prevent deployment. Only the deployment job receives Pages write and OIDC permissions through `GITHUB_TOKEN`; no personal access token is needed. Main runs are serialized so a slower earlier build cannot publish after a newer build. Superseded feature-branch checks can be cancelled.

This repository has not been published yet. To publish it, create the GitHub repository, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**, and let the `github-pages` environment permit `main`. `CNAME` names `pixeltronic.dev`, but a GitHub Actions Pages deployment uses the repository's custom-domain setting, not that file; the domain can belong to one Pages site at a time, so moving it here takes it away from the repository that serves it now. For a rollback, revert the source and generated files and let the same checks and deployment workflow publish it.

## Preview

After building, serve only the release directory on loopback:

```sh
npm run preview
```

Open `http://127.0.0.1:4173/` (or the port given in `PORT`). A normal browser preview downloads Cloudflare Analytics and the statistics script. Use the offline browser tests for a preview that blocks those requests.

## Release acceptance

Before merging a release to `main` (which automatically publishes after successful checks):

1. Run the full checks and inspect the diff for source/generated parity. Review only the intended files; local tool state and design reference images are not release assets.
2. Inspect desktop and narrow mobile layouts, with keyboard navigation and reduced motion, in both languages. Check the home page, the product slides, and the privacy page in light and dark.
3. Swipe between the stops and between the product slides on a physical phone. A mobile viewport or an emulated browser engine does not establish physical-device behavior.
4. Confirm in the umami dashboard that page views and the `road-*` events arrive. The browser checks only observe calls to a stub.
5. Confirm that GitHub Pages uses GitHub Actions, the `github-pages` environment permits `main`, and the custom domain and HTTPS are configured. `dist/` is the release artifact; `CNAME` alone does not prove where production currently points.

Keep any unperformed acceptance checks visible in the change description. Never report a real device or a production deployment as verified from offline tests alone.

The privacy page documents the external downloads and what the statistics record. What the umami instance stores is set on that instance; check it there when it changes, because a frontend build cannot verify it.
