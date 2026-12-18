# 30. Frontend platform: a lean, prerendered storefront

> Not a HACKATHON.md challenge: the foundation the storefront features (17/09, 19, 20, 21 to 29) build on. Decisions: [ADR 0018](../adr/0018-storefront-rendering-and-routing.md) (rendering and routing), [ADR 0019](../adr/0019-lean-ui-and-assets.md) (UI layer, assets, budgets), [ADR 0020](../adr/0020-frontend-language-data-and-tooling.md) (language, data, tooling). Depends on: nothing in the backend; 19-storefront-api builds on it.

## 1. Goal and scope

Move `frontend/` from a client-only React 18 template to the stack in ADRs 0018 to 0020 **before** feature 19 wires it to the API, so the adapters, screens and staff console are written once, on the final stack. The shop must look the same and keep every working page; it gets faster, crawlable and smaller.

Review of `frontend/` on 2026-12-17 (`npm run build`, Vite 8.4.2):

| Finding | Today | Target | Issue |
|---------|-------|--------|-------|
| JavaScript per page | one 1,934 kB chunk (260.5 kB gzip) | shell ≤ 100 kB + route chunk, product page ≤ 130 kB gzip | 02, 09 |
| CSS | 217 kB built Sass + `bootstrap.min.css` 228 kB + 5 plugin stylesheets in `index.html` | one file ≤ 30 kB gzip | 06 |
| HTML for crawlers | empty `<div id="root">` | prerendered catalog pages with meta, JSON-LD, sitemap | 03 |
| URLs | `/product-details?id=...`, template variants | `/p/<slug>`, `/c/<path>`, `/vendors/<slug>` | 03, 10 |
| Currency change | remounts the app (`<BrowserRouter key={currency}>`) | loader revalidation | 02 |
| jQuery and plugins | `jquery`, `select2`, `react-slick`, `slick-carousel`, `bootstrap.bundle`, AOS, WOW, `animate.css`, `jquery-ui.css`, `isotope-layout` | platform features in `app/ui/` | 04 |
| Icons | 6 Phosphor icon-font weights from `unpkg.com` for 67 icons; unused Font Awesome webfonts (824 kB) | inline SVG per icon, no third-party origin | 05 |
| Images | 770 JPEGs, no dimensions, no `srcset` | AVIF/WebP 256/480/640 with `srcset`, `width`/`height` | 07 |
| Template variants | 3 home pages, 2 product pages, 2 vendor layouts | one of each; `knip` clean | 10 |
| Language and tooling | JavaScript, no linter, test libraries as runtime dependencies, `vite.config.js` loaded as CommonJS | TypeScript 7 strict (gradual), Biome, Vitest 5 + RTL 16, Playwright + axe | 01, 09 |

Out of scope: visual redesign; API wiring (feature 19); new screens (features 20 to 29); server-side rendering at request time (ADR 0018 alternatives); a native mobile app.

## 2. Requirements traceability

| Requirement | Where | Test |
|-------------|-------|------|
| Public catalog pages are crawlable | `prerender` in `react-router.config.ts`, `meta` per route, JSON-LD on `/p/<slug>`, `sitemap.xml` | `prerender.test.ts`: every product in the catalog has `build/client/p/<slug>/index.html` with its name in `<h1>` and a valid `Product` JSON-LD; `test_sitemap_lists_every_prerendered_url` |
| Personal pages are never cached or indexed | Not prerendered; SPA fallback; `noindex` | e2e `test_account_pages_are_noindex`; CloudFront function unit test |
| A page downloads only its own code | `splitRouteModules: true`, lazy staff subtree | `size-limit` per entry; e2e asserts the home page requests no `staff-*` chunk |
| Currency and locale change without remount | Root context + `revalidate()` | `CurrencySwitch.test.tsx`: cart line quantity input keeps focus and value after switching |
| No jQuery, no third-party origin | Dependencies removed; CSP without `unpkg.com` | `knip`; `test_bundle_has_no_jquery` (greps the build); infra snapshot test of the CSP |
| Same pages, same behaviour | Every route of `App.jsx` maps to a route or a redirect | `routes.test.ts`: old URL → new URL table; existing component tests stay green |
| Accessible widgets | `<dialog>`, popovers, native inputs, axe in e2e | `Carousel.test.tsx`, `Menu.test.tsx`; Playwright + axe on every public route |
| Budgets | ADR 0019 table | `size-limit`, Playwright vitals job |

## 3. Data model

No PostgreSQL or Valkey changes. Build-time inputs:

- Mock mode: `public/data/catalog/{products,categories,vendors,brands}.json` (committed).
- In API mode, discover product routes with `GET /api/products/slugs?limit=100`, vendor routes with `GET /api/vendors?limit=100`, and category paths with `GET /api/categories`. Follow each list's own `nextCursor` until it is `null`. This includes active vendors with zero products.
- Use the stored slugs verbatim in every locale. Product and vendor loaders request detail by slug in the language and currency of the public URL, including products published after the build. The build uses the same pair without a session. Product HTML, its JSON-LD offer and the first browser render share one quote. [Storefront pairs](../adr/0016-global-commerce.md#storefront-languages-and-currencies) · [Catalog API](02-catalog.md#4-api)
- `app/api/schema.d.ts`, generated from the backend's `openapi.json` (ADR 0020).

## 4. API

No new endpoints for the storefront itself. Two small backend additions are recorded for their owners:

| Method | Path | Owner | Why |
|--------|------|-------|-----|
| (build artefact) | `openapi.json` | 00-platform/01 | Exported from the Pydantic models in CI, input to `openapi-typescript` |
| POST | `/api/events/vitals` | 08-analytics (a future issue) | Field LCP, CLS and INP with `analytics` consent. Until it exists, `web-vitals` reports only in development |

Route map (old → new; old paths redirect for one release):

| Old | New | Rendering |
|-----|-----|-----------|
| `/` | `/` | prerendered |
| `/shop` | `/shop`, `/c/<parent>/<slug>` | prerendered |
| `/product-details?id=<id>` | `/p/<slug>` | prerendered |
| `/vendor`, `/vendor-details?id=` | `/vendors`, `/vendors/<slug>` | prerendered |
| `/blog`, `/blog-details` | `/blog`, `/blog/<slug>` | prerendered |
| `/contact`, `/become-seller` | same | prerendered |
| `/cart`, `/checkout`, `/wishlist`, `/account`, `/profile`, `/orders`, `/track` | `/cart`, `/checkout`, `/wishlist`, `/account`, `/account/profile`, `/orders`, `/orders/<orderId>/track` | SPA fallback, `noindex` |
| `/index-two`, `/index-three`, `/product-details-two`, `/vendor-two`, `/vendor-two-details` | `/`, `/p/<slug>`, `/vendors` | removed (issue 10) |
| (none) | `/staff/*` (feature 21) | SPA fallback, lazy subtree, `noindex` |

## 5. Flows

```mermaid
sequenceDiagram
  participant CI as Deploy build
  participant API as Flask API
  participant S3 as S3 site bucket
  participant CF as CloudFront
  participant KVS as CloudFront KeyValueStore
  participant B as Browser
  CI->>API: Page through /api/products/slugs and /api/vendors, get /api/categories
  CI->>API: Fetch page detail in the currency paired with each route language
  CI->>CI: react-router build, prerender /p/slug, /c/..., sitemap.xml
  CI->>S3: upload static/ (1 year), then HTML (no-cache)
  CI->>KVS: publish paths with uploaded HTML
  B->>CF: GET /p/blue-lamp
  CF->>KVS: is /p/blue-lamp in the build?
  KVS-->>CF: yes
  CF->>S3: /p/blue-lamp/index.html
  S3-->>B: HTML with name, images, USD price, JSON-LD
  B->>B: hydrate shell + product route chunk
  B->>API: clientLoader: viewer price and stock (feature 19 adapter)
  API-->>B: refreshed USD price, stock 7
  B->>CF: GET /cart (client navigation, no HTML request)
```

Migration order (each step ships on its own and keeps the site working):

```mermaid
flowchart LR
  T01[01 toolchain] --> T02[02 React Router 8 framework mode]
  T02 --> T03[03 URLs, meta, prerender, sitemap]
  T01 --> T04[04 platform widgets, no jQuery]
  T01 --> T05[05 SVG icons, fonts]
  T01 --> T07[07 responsive images]
  T04 & T05 --> T06[06 Bootstrap Sass modules, RTL]
  T02 --> T10[10 template variants removed]
  T03 & T05 --> T08[08 CloudFront prerender hosting, CSP]
  T03 & T06 & T07 & T10 --> T09[09 budgets, Playwright, axe, CI]
  T02 --> F19[19-storefront-api/01]
```

## 6. Consistency, concurrency and failure modes

| Failure | Behaviour |
|---------|-----------|
| API down during the deploy build | Build fails; the previous prerendered site stays live (HTML is uploaded last, ADR 0018) |
| Product created after the last build | The SPA fallback's `clientLoader` calls `GET /api/products/by-slug/:slug`. Once projected, the product opens directly. The next build adds its HTML and sitemap entry. |
| Route-index lookup fails | Recognized storefront pages use the SPA fallback. File requests and API behaviors bypass the index. |
| Product archived after the last build | Its prerendered page still exists until the next build; the `clientLoader` gets `404` and renders "no longer available" with `noindex` and links to the category |
| Stale price in prerendered HTML | Never used for a decision: the `clientLoader` price replaces it, cart and checkout always price on the server (feature 03) |
| JavaScript fails to load | Prerendered pages still show the product, images and price; buttons that need the API are disabled until hydration |
| Browser without Popover API or View Transitions | Below the support baseline (ADR 0019); popovers degrade to always-visible content in a `<details>` fallback for the mobile menu only |

## 7. Security

- CSP loses `https://unpkg.com` from `style-src` and `font-src`; `script-src 'self'` stays, with no `'unsafe-eval'` (feature 19 section 7). Prerendered pages embed JSON-LD in `<script type="application/ld+json">`, which a CSP without `'unsafe-inline'` for scripts does not execute and does not need to.
- JSON-LD and meta values are serialized with `JSON.stringify` and `</` escaped, never string-concatenated, so a product name can't close the script element.
- Prerendering never sees a session: the build calls only public catalog endpoints without cookies.
- `robots.txt` and `noindex` keep personal and staff routes out of search engines; they are still protected by the API's authorization, not by obscurity.
- Dependencies: `npm ci` from the lock file, `npm audit --omit=dev` in CI fails on high or critical; Dependabot weekly.

## 8. Observability

- Build: the prerender step logs the page count and duration; CI fails if a catalog product has no page.
- Field: `web-vitals` 6 (ADR 0020) with consent; a Grafana panel for p75 LCP, CLS and INP per route type once feature 08 accepts the events.
- Errors: route `ErrorBoundary`s render a friendly page and log `{route, status, traceId}` to the console in development; with the API, the `X-Trace-Id` of the failed call is shown to the visitor for support.

## 9. Test plan (TDD)

1. `routes.test.ts`: every old path redirects to its new path; every route in `app/routes.ts` has a test.
2. Toolchain: `tsc --noEmit`, `biome ci`, `knip` pass on an empty change (issue 01).
3. `prerender.test.ts` on the build output: one HTML file per product, category and vendor; `<title>`, canonical, `hreflang`, JSON-LD parse; `sitemap.xml` matches.
4. Component tests for each `app/ui/` widget: `Carousel` (buttons scroll by one card, `aria-*`), `Menu` (popover opens and closes on Escape and outside click), `Modal` (`<dialog>` focus trap and return), `PriceRange` (two inputs never cross), `Reveal` (no animation under reduced motion).
5. `Icon.test.tsx`: every icon name used in the codebase is in the map (the test greps `app/`).
6. `ProductImage.test.tsx`: `srcset` has AVIF and WebP sources, `width`/`height` set, LCP image not lazy.
7. Test the CloudFront function against an index of built pages. A built `/p/x` or `/p/x/` serves `/p/x/index.html`. An unbuilt product, an unbuilt locale variant and `/cart` serve the SPA fallback. Direct file requests pass through, and a missing bundle returns `404`. Check the CSP and function association in the CDK template.
8. Playwright e2e on Chromium, Firefox, WebKit: home → category → product → add to cart → cart (mock mode), currency switch keeps the cart; axe on every public route; vitals budgets on the product page.
9. `size-limit` budgets of ADR 0019.

## 10. Issue breakdown

- [`30-frontend-platform/01`](../../issues/30-frontend-platform/01-toolchain.md) Toolchain: React 19.3, TypeScript 7, Biome, knip, ESM, test libraries
- [`30-frontend-platform/02`](../../issues/30-frontend-platform/02-react-router-framework-mode.md) React Router 8 framework mode, route modules, SPA fallback, no remount
- [`30-frontend-platform/03`](../../issues/30-frontend-platform/03-urls-meta-prerender.md) Clean URLs, meta, JSON-LD, prerendering and sitemap
- [`30-frontend-platform/04`](../../issues/30-frontend-platform/04-platform-widgets.md) Platform widgets replace jQuery, select2, slick and the animation libraries
- [`30-frontend-platform/05`](../../issues/30-frontend-platform/05-icons-and-fonts.md) Inline SVG icons and self-hosted fonts
- [`30-frontend-platform/06`](../../issues/30-frontend-platform/06-styles.md) Bootstrap Sass modules, one stylesheet, RTL build
- [`30-frontend-platform/07`](../../issues/30-frontend-platform/07-responsive-images.md) Responsive AVIF and WebP product images
- [`30-frontend-platform/08`](../../issues/30-frontend-platform/08-cloudfront-prerender-hosting.md) CloudFront hosting for prerendered pages and the tighter CSP
- [`30-frontend-platform/09`](../../issues/30-frontend-platform/09-budgets-e2e-ci.md) Budgets, Playwright with axe, frontend CI job
- [`30-frontend-platform/10`](../../issues/30-frontend-platform/10-template-cleanup.md) Remove template variants and dead code

## 11. Open questions

1. **How long does a five-language build take?** Measure in issue 03 using all five storefront languages. The 408-product seed produces 2,040 product URLs before categories, vendors and other public pages.
2. **`POST /api/events/vitals`** needs an owner issue in feature 08 before field metrics go live (section 4).
