---
title: "[Frontend] Clean URLs, meta tags, JSON-LD and build-time prerendering of the public catalog with a sitemap"
labels: [frontend, feature:frontend-platform, tdd, seo]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/02-react-router-framework-mode"]
estimate: 3
start: 2027-02-12
due: 2027-02-16
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 2 to 5, [ADR 0018](../../design/adr/0018-storefront-rendering-and-routing.md). Product, category and vendor pages are empty HTML at query-string URLs.

## Tests to write first (red)

- [ ] `routes.test.ts`: `/product-details?id=<id>` redirects to `/p/<slug>`, `/vendor-details?id=` to `/vendors/<slug>`, `/blog-details` to `/blog/<slug>` (table in the feature doc section 4).
- [ ] `prerender.test.ts` (runs on `build/client`): every product in `public/data/catalog/products.json` has `p/<slug>/index.html` whose `<h1>` is the product name, whose `<link rel=canonical>` is absolute, whose `hreflang` links cover `ENABLED_LOCALES`, and whose JSON-LD parses as a schema.org `Product` with an `Offer` in `USD`; same for categories and vendors.
- [ ] `test_sitemap_lists_every_prerendered_url`: `sitemap.xml` has exactly the prerendered public URLs, each with `<lastmod>`; `robots.txt` disallows `/staff`, `/account`, `/checkout`, `/cart` and points to the sitemap.
- [ ] `test_json_ld_escapes_script_close`: a product named `</script><img src=x>` produces JSON-LD that still parses and no extra element.
- [ ] `test_personal_routes_are_noindex`: `/cart`, `/checkout`, `/account`, `/orders` render `<meta name=robots content=noindex>` and are not prerendered.
- [ ] `ProductPrice.test.tsx`: the prerendered USD price is replaced by the `clientLoader` price without changing the element's box size (reserved width).

## Implementation (green)

- [ ] Slugs: `slug` from `products.json` / categories / vendors; category paths from the category tree.
- [ ] `prerender` function in `react-router.config.ts` listing the URLs from the catalog (mock mode: the JSON files; API mode: `GET /api/products`, `/api/categories`, `/api/vendors` at build time); route `loader`s read the same source.
- [ ] `meta` exports per route (title, description, canonical, `hreflang`, Open Graph image); `app/seo/jsonLd.ts` serializing with `</` escaped.
- [ ] `app/seo/sitemap.ts` run after prerender (Vite plugin `closeBundle` hook) writing `sitemap.xml`; `public/robots.txt` updated.
- [ ] Locale-prefixed pages for non-default locales (`/es/p/<slug>`); measure the build time and record it in the PR (open question 1).

## Acceptance criteria

- [ ] `npm run build` in mock mode prerenders every product, category and vendor page; Lighthouse SEO score 100 on a product page.
- [ ] Old URLs keep working through redirects.

## Out of scope

CloudFront mapping of the prerendered paths (issue 08); live prices (feature 19/02 wires the API `clientLoader`).
