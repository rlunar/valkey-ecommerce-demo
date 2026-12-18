---
title: "[Infra] CloudFront hosting for prerendered pages and the SPA fallback, cache headers, CSP without unpkg.com"
labels: [frontend, infra, feature:frontend-platform, tdd, security]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/03-urls-meta-prerender", "30-frontend-platform/05-icons-and-fonts"]
estimate: 3
start: 2027-02-18
due: 2027-02-22
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 4 and 7, [ADR 0018](../../design/adr/0018-storefront-rendering-and-routing.md). Issue 02 points CDK at `frontend/build/client`. Issue 03 routes the home page and SPA fallback to separate files. Extend `SpaRewrite` in `infra/lib/static-site-stack.ts` to serve individual prerendered pages. The CSP allows `https://unpkg.com`, and `public/_redirects` is a leftover for another host.

## Tests to write first (red)

- [ ] `infra/test/spa-rewrite.test.ts` (Vitest added to `infra/`), running the function code: `/p/blue-lamp` → `/p/blue-lamp/index.html`; `/p/blue-lamp/` → same; `/c/home/lamps` → `/c/home/lamps/index.html`; `/es/p/x` → `/es/p/x/index.html`; `/cart`, `/checkout`, `/staff/orders` → `/__spa-fallback.html`; `/static/app-1a2b.js`, `/assets/x.avif`, `/data/catalog/products.json`, `/sitemap.xml` unchanged.
- [ ] `infra/test/static-site.test.ts` (CDK `Template` assertions): CSP has no `unpkg.com`; HTML objects are uploaded with `no-cache` and after `static/`; `static/*` keeps `max-age=31536000, immutable`; the S3 `403`/`404` for a missing prerendered product page is answered with `/__spa-fallback.html` and status `200` only for the prerendered prefixes (`/p/`, `/c/`, `/vendors/`, `/blog/`), and `404` elsewhere.
- [ ] Smoke (`scripts/smoke.sh`, gum): `curl` of a product URL returns HTML containing the product name; `/cart` returns the fallback; a made-up asset returns `404`.

## Implementation (green)

- [ ] Update the function, error responses and CSP in `static-site-stack.ts`. Use the existing deployment order so the hashed bundles reach S3 before the HTML that references them.
- [ ] Delete `frontend/public/_redirects` and `.htaccess`.
- [ ] No new origins, behaviours or public endpoints beyond the mapping above; the CSP diff is reviewed in the PR.

## Acceptance criteria

- [ ] A deployed product page is crawlable HTML; personal routes work through the fallback; CSP has no third-party origin.

## Out of scope

Server-side rendering; caching `/api/*` (ADR 0011).
