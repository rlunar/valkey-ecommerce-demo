---
title: "[Frontend] Performance budgets, Playwright e2e with axe on three engines, frontend CI job"
labels: [frontend, feature:frontend-platform, tdd, ci, a11y, performance]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/03-urls-meta-prerender", "30-frontend-platform/06-styles", "30-frontend-platform/07-responsive-images", "30-frontend-platform/10-template-cleanup"]
estimate: 3
start: 2027-02-22
due: 2027-02-24
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 2 and 9, ADRs [0019](../../design/adr/0019-lean-ui-and-assets.md) and [0020](../../design/adr/0020-frontend-language-data-and-tooling.md). [ci-cd.md](../../design/ci-cd.md) still runs `react-scripts test` for the frontend.

## Tests to write first (red)

- [ ] `size-limit` 14.3 config: shell ≤ 100 kB gzip, product page (shell + route chunk) ≤ 130 kB, CSS ≤ 30 kB; a fixture import of a large library fails it.
- [ ] Playwright 1.66 `e2e/shop.spec.ts` (mock mode, `npm run build && npm run preview`): home → category → product → add to cart → cart → change currency (cart kept) on Chromium, Firefox and WebKit.
- [ ] `e2e/a11y.spec.ts`: `@axe-core/playwright` 4.14 on every public route; serious or critical violations fail.
- [ ] `e2e/vitals.spec.ts`: product page on a throttled profile (Fast 4G, 4× CPU): LCP ≤ 2.0 s, CLS ≤ 0.05, add-to-cart INP ≤ 150 ms (`web-vitals` 6 attribution build in the test page).

## Implementation (green)

- [ ] `frontend` job in `ci.yml`: `npm ci`, `typecheck`, `lint` (`biome ci`), `knip`, `test`, `build`, `size-limit`, Playwright (browsers cached), `npm audit --omit=dev --audit-level=high`.
- [ ] Update [ci-cd.md](../../design/ci-cd.md) section 2 and the diagram (`FE[frontend vitest, playwright + build]`).
- [ ] Dependabot weekly for `frontend/` and `infra/`.

## Acceptance criteria

- [ ] The CI job fails on a budget, an axe violation, a type error or an unused dependency.

## Out of scope

Lighthouse CI server; field metrics endpoint (feature 08).
