---
title: "[Frontend] Clean URLs, meta tags, JSON-LD and build-time prerendering of the public catalog with a sitemap"
labels: [frontend, feature:frontend-platform, tdd, seo]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/02-react-router-framework-mode"]
estimate: 3
start: 2027-02-02
due: 2027-02-04
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 2 to 5, [ADR 0018](../../design/adr/0018-storefront-rendering-and-routing.md). Product, category and vendor pages are empty HTML at query-string URLs.

## Tests to write first (red)

- [ ] `routes.test.ts`: `/product-details?id=<id>` redirects to `/p/<slug>`, `/vendor-details?id=` to `/vendors/<slug>`, `/blog-details` to `/blog/<slug>` (table in the feature doc section 4).
- [ ] `prerender.test.ts` (runs on `build/client`): every product in `public/data/catalog/products.json` has `p/<slug>/index.html` whose `<h1>` is the product name, whose `<link rel=canonical>` is absolute, whose `hreflang` links cover `ENABLED_LOCALES`, and whose JSON-LD parses as a schema.org `Product` with an `Offer` whose ISO currency and amount match the visible quote for that route; same for categories and vendors.
- [x] Emit product detail HTML at every product sitemap path in the current Vite build. Verify the final API page, localized detail, the API's returned currency, and failure of a detail request. A local mock build rendered 816 pages in 0.4 s (1.65 s total). A build using local Flask and Valkey produced 818 pages in 3.2 s. [Prerender tests](../../../frontend/seo/product-prerender.test.jsx)
- [ ] `test_sitemap_lists_every_prerendered_url`: `sitemap.xml` has exactly the prerendered public URLs, each with `<lastmod>`; `robots.txt` disallows `/staff`, `/account`, `/checkout`, `/cart` and points to the sitemap.
- [x] Verify product sitemap URLs in every enabled locale across cursor pages, including a trailing-hyphen slug on the final page. Fail the build on an unsuccessful or malformed page. [Product sitemap tests](../../../frontend/seo/product-sitemap.test.js)
- [ ] Stub two pages each of product slugs and vendors. Include a trailing-hyphen product slug and an active vendor with zero products on the final pages. Check their HTML, canonical URLs and sitemap entries in each configured locale. A failed page request fails the API-mode build.
- [x] Verify a product name containing a closing script tag remains text in the HTML, JSON-LD and browser snapshot. [Prerender tests](../../../frontend/seo/product-prerender.test.jsx)
- [ ] `test_personal_routes_are_noindex`: `/cart`, `/checkout`, `/account`, `/orders` render `<meta name=robots content=noindex>` and are not prerendered.
- [ ] With `/` prerendered, verify a direct request to `/` serves the generated home page from `index.html` and reloading `/cart` serves the root `HydrateFallback` from `__spa-fallback.html`.
- [ ] `ProductPrice.test.tsx`: the prerendered price in each route’s currency is refreshed by the `clientLoader` price without changing the element's box size (reserved width).

## Implementation (green)

- [ ] Slugs: `slug` from `products.json` / categories / vendors; category paths from the category tree.
- [ ] In `react-router.config.ts`, discover routes from the committed JSON in mock mode. In API mode, follow `GET /api/products/slugs` and `GET /api/vendors` through their final cursors, and read the category tree from `GET /api/categories`. Fetch public page detail by slug in the language and paired currency of its route from the same source. M1 uses fixtures for the API contract. [Catalog API](../../design/features/02-catalog.md#4-api)
- [ ] When `/` first produces its own `index.html`, update `SpaRewrite` in the same release. Route `/` to `/index.html` and other extensionless storefront paths to `/__spa-fallback.html` until issue 08 adds per-page routing. Pass file requests through.
- [ ] `meta` exports per route (title, description, canonical, `hreflang`, Open Graph image); `app/seo/jsonLd.ts` serializing with `</` escaped.
- [x] Emit the product sitemap and its `robots.txt` link from the current Vite production build. [Build instructions](../../../frontend/README.md#build-the-product-sitemap)
- [ ] Extend the sitemap to the remaining public URLs as their prerendered pages land.
- [ ] Verify five URLs per product with a single stored slug. The English path is unprefixed and the others start with `/es`, `/pt`, `/de` and `/zh`. Check region-specific hreflang tags and that the Chinese offer uses `CNY`. Record the five-language build time.

## Acceptance criteria

- [ ] `npm run build` in mock mode prerenders every product, category and vendor page; Lighthouse SEO score 100 on a product page.
- [ ] Old URLs keep working through redirects.

## Out of scope

Issue 08 maps catalog paths to individual prerendered pages. Feature 19/02 wires the live price `clientLoader`.
