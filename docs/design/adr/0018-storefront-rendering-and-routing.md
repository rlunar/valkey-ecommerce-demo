# ADR 0018: Storefront rendering and routing: React 19 and React Router 8 framework mode, prerendered and static

- Status: accepted
- Date: 2026-12-17

## Context

The storefront (`frontend/`) is a client-only React 18.2 single-page app built from a purchased-style HTML template: 84 components, about 42,000 lines of JSX, 23 routes in one `<BrowserRouter>`. Measured on 2026-12-17 with `npm run build` (Vite 8.4.2):

- **One JavaScript chunk of 1,934 kB (260.5 kB gzip)** for every page, because every page is imported eagerly in `App.jsx`. The browser parses the checkout, the vendor pages and the blog to show the home page.
- **Empty HTML for crawlers.** Product, category and vendor pages render only in the browser, and their URLs are query strings (`/product-details?id=...`). A shop whose catalog pages can't be indexed or previewed in a link card loses its main free traffic source.
- `<BrowserRouter key={currency}>` remounts the whole app, and loses every component's state, when the visitor changes currency.
- Hosting is static: S3 + CloudFront + WAF (`infra/lib/static-site-stack.ts`); the API runs on k3s behind `/api/*` (ADR 0011). There is no Node server for HTML, and adding one would put a second runtime on the one-node budget.

The current majors on the npm registry (2026-12-17): `react` 19.3.1, `react-router` 8.5.5 (v8 removed `react-router-dom`; needs React ≥ 19.2.7, Node ≥ 22.22.0, Vite 7+), `vite` 8.4.4, `@react-router/dev` 8.5.5. React Router 8 framework mode supports `ssr: false` with build-time `prerender` and a SPA fallback (v8.0.0 changelog, "Prerendering with a SPA Fallback"), and splits route modules by default (`splitRouteModules: true`).

## Decision

- **React 19.3** and **React Router 8 in framework mode** (`@react-router/dev` Vite plugin), with `ssr: false`. No HTML server: the build output stays a folder of static files on S3.
- **Prerender the public catalog at build time** (`prerender` in `react-router.config.ts`): `/`, `/shop`, every category `/c/<path>`, every product `/p/<slug>`, every vendor `/vendors/<slug>`, `/blog` and its posts, `/contact`, `/become-seller`. The `loader` of these routes runs at build time and reads the catalog: the static files in `public/data/catalog/` in mock mode (`VITE_API_MODE=mock`), and the deployed API in API mode (the deploy workflow builds the storefront after the backend is up, [ci-cd.md](../ci-cd.md) section 5).
- **Everything personal is client-side.** Cart, checkout, account, orders, tracking and wishlist are not prerendered; they are served by the SPA fallback (`/__spa-fallback.html`) and load data in `clientLoader`s through the adapters of feature 19. They send `<meta name="robots" content="noindex">`.
- **Prices come from the database.** Prerendered prices are display values read from the catalog at build time; the `clientLoader` replaces them with the live price from the API after hydration, and the cart and checkout always price on the server. No price-freshness rule applies to the prerendered HTML (owner decision, 2026-12-18).
- **Prerender and hydrate in the URL’s currency.** Visible prices and JSON-LD offers use the currency paired with the route language. For example, `/pt/p/<slug>` requests BRL and `/zh/p/<slug>` requests CNY. The first browser render uses the same pair, then refreshes the quote and stock. Price and stock slots reserve their width during refresh. [Storefront pairs](0016-global-commerce.md#storefront-languages-and-currencies)
- **Clean, stable URLs.** `/p/<slug>`, `/c/<parent-slug>/<slug>`, `/vendors/<slug>`, `/orders/<orderId>`. The old template URLs (`/product-details?id=`, `/vendor-details`, `/index-two`, ...) redirect with a client redirect to the new ones for one release, then are removed.
- **One route tree, one bundle per route.** `app/routes.ts` declares every route; each route module is lazy (`splitRouteModules: true`), so a page downloads only its own code. The staff console is not part of this app: it is a separate app on its own CloudFront distribution ([ADR 0021](0021-staff-console-separate-origin.md)).
- **SEO is part of the route.** Each public route exports `meta` (title, description, canonical, `hreflang` per enabled locale, Open Graph) and the product route adds schema.org `Product` JSON-LD. The build writes `sitemap.xml` (one entry per prerendered URL, with `<lastmod>`) and keeps `robots.txt` disallowing `/account`, `/checkout`, `/cart`.
- **Switching the storefront language** updates its paired currency, navigates to the equivalent localized URL and revalidates the dependent loaders. The root context preserves the cart and component state (feature 17/09).
- **Freshness.** The deploy workflow rebuilds and uploads the prerendered pages on every deploy and on a nightly schedule. A product created between builds has no prerendered page: CloudFront serves the SPA fallback, whose `clientLoader` renders it, so no product URL is ever a dead link; the next build makes it crawlable.
- **CloudFront routing** uses an index of the public pages emitted by the build. The viewer-request function checks the locale-qualified path in CloudFront KeyValueStore. A built page serves its own `index.html`. A new catalog path, personal route or legacy redirect serves `/__spa-fallback.html`. Unknown page paths return `404`. Files pass through to S3, and API behaviors preserve their own responses. HTML uses `no-cache` and hashed bundles keep their one-year cache. [Hosting issue](../../issues/30-frontend-platform/08-cloudfront-prerender-hosting.md)

## Alternatives considered

| Option | Why not |
|--------|---------|
| Keep the client-only SPA and add `React.lazy` per page | Fixes the bundle but not the empty HTML, the query-string URLs or the remount; every route would still need hand-written lazy wrappers and per-route meta tags. |
| Next.js 16 | Server components and incremental regeneration need a Node server (or a vendor platform) for HTML; that is a second runtime on the one-node budget (ADR 0011) and a much larger framework surface than this shop needs. |
| Astro 7 with React islands | The leanest output for content pages, but the cart, checkout, account and staff areas are app-like and stateful; splitting the shop between Astro pages and React islands means two component models and rewriting the 84 template components. |
| TanStack Start / TanStack Router | Capable and type-safe, but its static prerendering is less mature than React Router's and it would add TanStack Query as a second data layer; React Router is already the app's router. |
| Server-side rendering on k3s (React Router `ssr: true`) | Fresh HTML per request, but a Node runtime and a cache layer to operate for pages that change a few times a day. Prerender plus `clientLoader` gives the same crawlable HTML for free on CloudFront. Revisit if the catalog grows past what a build can prerender in a few minutes (measure in issue 30/02; 408 products today). |

## Consequences

- Each public page is HTML plus only its own route chunk; the shell (React, React DOM, React Router) is shared and cached. The route budgets are in ADR 0019.
- A build needs the catalog. CI builds in mock mode from the committed JSON; production builds after the backend deploy.
- Personal pages still start empty and fill from the API, which is the right trade for pages that must never be cached.
- Feature 19's adapters stay: route `loader`s and `clientLoader`s call them, so mock and API modes keep running the same component tests.
- `react-router-dom` imports (69 today) become `react-router` and `react-router/dom`.

```mermaid
flowchart LR
  B[Browser] --> CF[CloudFront + WAF]
  CF -->|"Built public pages, including /"| PR[(Prerendered HTML in S3)]
  CF -->|"/cart, /checkout, /account, new products"| FB[(__spa-fallback.html)]
  CF -->|/static/* hashed| JS[(Route chunks, 1 year cache)]
  CF -->|/api/*| API[Flask API, k3s]
  PR -.hydrate + clientLoader: viewer price, stock.-> API
  FB -.clientLoader via feature 19 adapters.-> API
  CI[Deploy build: react-router build, prerender] -->|reads catalog| API
  CI --> PR & FB & JS
```
