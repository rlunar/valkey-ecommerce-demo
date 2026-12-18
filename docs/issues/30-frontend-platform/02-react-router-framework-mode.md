---
title: "[Frontend] React Router 8 framework mode: app/routes.ts, route modules, SPA fallback, no remount on currency change"
labels: [frontend, feature:frontend-platform, tdd]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/01-toolchain"]
estimate: 4
start: 2027-01-22
due: 2027-01-27
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 4 and 5, [ADR 0018](../../design/adr/0018-storefront-rendering-and-routing.md). All 23 pages are imported eagerly into one `<BrowserRouter key={currency}>` (one 1,934 kB chunk; a currency change remounts the app). React Router 8 dropped `react-router-dom` (69 imports today).

## Tests to write first (red)

- [ ] `routes.test.ts`: `app/routes.ts` declares every page of today's `App.jsx`; each route module exports a default component and an `ErrorBoundary`.
- [ ] `CurrencySwitch.test.tsx`: switching currency revalidates loaders and keeps component state (a focused quantity input keeps its value and focus).
- [ ] In Vitest's Node environment, import the shared header and render it with its router and shop providers using `renderToString`. Check that the account link reads “My Account”, the storefront selector shows the current route’s language and paired currency, and the cart and wishlist counts are zero.
- [ ] Hydrate that HTML in a browser with a saved mock session, EUR selected, one cart item and one wishlist item. Assert that the account link shows the shopper's first name, the selector shows EUR, both badges show 1, and `hydrateRoot` reports no recoverable error. Reload and verify those values persist.
- [ ] Build test: `build/client` has one JS chunk per route module and a shell chunk; the home page's module graph contains no checkout, account or blog module.
- [ ] `RequireAuth` becomes a `clientLoader` redirect: `test_protected_route_redirects_to_account_with_next` (same `safeNext` rule as feature 19).
- [ ] The SPA-only build writes the root `HydrateFallback` to `build/client/index.html`. A direct request to `/cart` uses the existing CloudFront rewrite to `/index.html`.
- [ ] Run the frontend build from a clean checkout and synthesize `ValkeyShopStaticSite` through the CDK app. Check that the staged shell contains `index.html` at its root, hashed bundles deploy under the S3 `static/` prefix, and any sibling server output stays outside the upload. [CDK app](../../../infra/bin/app.ts) · [Site uploads](../../../infra/lib/static-site-stack.ts)
- [ ] Serve the production build locally with the same Content-Security-Policy header that CDK configures for CloudFront. In a fresh browser session, open `/product-details?id=<id>` for an in-stock mock product, click **Add to cart** once, and check that the cart badge shows 1. Fail the test on any script CSP violation. [CloudFront policy](../../../infra/lib/static-site-stack.ts)

## Implementation (green)

- [ ] `@react-router/dev` 8.5.5 Vite plugin replacing `@vitejs/plugin-react` as the app entry (keep the React Compiler preset); `react-router.config.ts` with `ssr: false`, `splitRouteModules: true`, `appDirectory: "app"`.
- [ ] Move `src/` to `app/`: `root.tsx` (document, `<Meta>`, `<Links>`, `<Scripts>`, viewer context provider, `HydrateFallback`), `routes.ts`, one module per page under `app/routes/` wrapping the existing page components.
- [ ] Keep browser storage access out of Node imports and renders. Give the session and currency hooks stable `getServerSnapshot` values for a guest in the current route’s language and paired currency. Use those snapshots and an empty cart and wishlist for the first hydration render. Restore saved cart and wishlist contents before writing to storage.
- [ ] During the static build, write React Router's executable inline scripts to content-hashed files under `/static/`. Reference them from the generated HTML, preserving script types and execution order so hydration works with `script-src 'self'`.
- [ ] Replace `react-router-dom` imports with `react-router` / `react-router/dom`; remove `BrowserRouter`, `RouteScrollToTop` (use `<ScrollRestoration>`) and the `key={currency}` remount; currency and locale changes call `revalidate()`.
- [ ] Remove `index.html` (the root route renders the document); move its meta tags into `root.tsx` `meta`/`links`.
- [ ] Keep `npm start` on port 3000. Set React Router's `buildDirectory` to `"build"` and Vite's `build.assetsDir` to `"static"`. In the same change, point `siteBuildDir` in `infra/bin/app.ts` at `frontend/build/client`.

## Acceptance criteria

- [ ] Every page of today's site works at its current URL in `npm run dev` and in `npm run build && npm run preview`.
- [ ] With the production CSP applied to the built storefront, clicking **Add to cart** changes the cart count from 0 to 1.
- [ ] The home page downloads under 40% of today's JavaScript (measured, numbers in the PR).

## Out of scope

Clean URLs and prerendering (issue 03); removing template variants (issue 10).
