---
title: "[Frontend] React Router 8 framework mode: app/routes.ts, route modules, SPA fallback, no remount on currency change"
labels: [frontend, feature:frontend-platform, tdd]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/01-toolchain"]
estimate: 4
start: 2027-02-02
due: 2027-02-05
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 4 and 5, [ADR 0018](../../design/adr/0018-storefront-rendering-and-routing.md). All 23 pages are imported eagerly into one `<BrowserRouter key={currency}>` (one 1,934 kB chunk; a currency change remounts the app). React Router 8 dropped `react-router-dom` (69 imports today).

## Tests to write first (red)

- [ ] `routes.test.ts`: `app/routes.ts` declares every page of today's `App.jsx`; each route module exports a default component and an `ErrorBoundary`.
- [ ] `CurrencySwitch.test.tsx`: switching currency revalidates loaders and keeps component state (a focused quantity input keeps its value and focus).
- [ ] Build test: `build/client` has one JS chunk per route module and a shell chunk; the home page's module graph contains no checkout, account or blog module.
- [ ] `RequireAuth` becomes a `clientLoader` redirect: `test_protected_route_redirects_to_account_with_next` (same `safeNext` rule as feature 19).
- [ ] `build/client/__spa-fallback.html` exists and contains the root `HydrateFallback`.

## Implementation (green)

- [ ] `@react-router/dev` 8.5.5 Vite plugin replacing `@vitejs/plugin-react` as the app entry (keep the React Compiler preset); `react-router.config.ts` with `ssr: false`, `splitRouteModules: true`, `appDirectory: "app"`.
- [ ] Move `src/` to `app/`: `root.tsx` (document, `<Meta>`, `<Links>`, `<Scripts>`, viewer context provider, `HydrateFallback`), `routes.ts`, one module per page under `app/routes/` wrapping the existing page components.
- [ ] Replace `react-router-dom` imports with `react-router` / `react-router/dom`; remove `BrowserRouter`, `RouteScrollToTop` (use `<ScrollRestoration>`) and the `key={currency}` remount; currency and locale changes call `revalidate()`.
- [ ] Remove `index.html` (the root route renders the document); move its meta tags into `root.tsx` `meta`/`links`.
- [ ] Keep `npm start` on port 3000 and `build/` as the output folder that `infra/` uploads (`buildDirectory: "build"`; static files under `build/client`); update `infra/lib/static-site-stack.ts` source path in issue 08.

## Acceptance criteria

- [ ] Every page of today's site works at its current URL in `npm run dev` and in `npm run build && npm run preview`.
- [ ] The home page downloads under 40% of today's JavaScript (measured, numbers in the PR).

## Out of scope

Clean URLs and prerendering (issue 03); removing template variants (issue 10).
