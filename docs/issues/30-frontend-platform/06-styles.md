---
title: "[Frontend] Bootstrap 5.3 Sass modules, one stylesheet under 30 kB gzip, RTL build, no plugin CSS"
labels: [frontend, feature:frontend-platform, tdd]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/04-platform-widgets", "30-frontend-platform/05-icons-and-fonts"]
estimate: 4
start: 2027-02-03
due: 2027-02-08
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) section 1, [ADR 0019](../../design/adr/0019-lean-ui-and-assets.md). `index.html` loads `bootstrap.min.css` (228 kB) and five plugin stylesheets while `index.scss` builds the template Sass (217 kB), so Bootstrap ships twice.

## Tests to write first (red)

- [ ] `size-limit` entry for the CSS: one file, ≤ 30 kB gzip.
- [ ] `test_single_stylesheet`: the root document links exactly one stylesheet (plus the RTL alternate when `dir=rtl`).
- [ ] `test_rtl_stylesheet_swaps_with_dir`: with locale `ar` (test fixture), `<html dir=rtl>` and the RTL stylesheet is linked.
- [ ] Visual check: Playwright screenshots of home, shop, product, cart and checkout before and after, compared with a 0.5% pixel tolerance (baseline captured on the first commit of this issue).

## Implementation (green)

- [ ] `app/styles/main.scss` with `@use` of only the Bootstrap 5.3.9 parts in use (reboot, grid, utilities API, buttons, forms, cards, nav, badges, alerts) and the brand partial; no Bootstrap JS-plugin styles.
- [ ] Move the template Sass from `public/assets/sass` into `app/styles/`, delete unused partials (`knip` does not see Sass: list the deleted partials in the PR), replace `@import` with `@use`, drop the `silenceDeprecations` list from `vite.config`.
- [ ] Lightning CSS 1.33 as Vite's CSS minifier (`css.transformer: 'lightningcss'`, `build.cssMinify: 'lightningcss'`).
- [ ] RTL: a second entry built with `rtlcss` (feature 17/09 item 6 now points here instead of copying `bootstrap.rtl.min.css`).
- [ ] Remove `public/assets/css/*` and the `<link>`s; move remaining inline `style` attributes to classes where the value is static, so the CSP can drop `'unsafe-inline'` later.

## Acceptance criteria

- [ ] One stylesheet ≤ 30 kB gzip; screenshots match; RTL renders mirrored.

## Out of scope

Changing the visual design.
