---
title: "[Frontend] Inline SVG icons per import, self-hosted WOFF2 font, no unpkg.com"
labels: [frontend, feature:frontend-platform, tdd]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/01-toolchain"]
estimate: 2
start: 2027-01-29
due: 2027-02-01
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) section 1, [ADR 0019](../../design/adr/0019-lean-ui-and-assets.md). `PhosphorIconInit.js` injects six icon-font stylesheets from `unpkg.com` for 67 icons (897 `ph ph-*` uses); `@phosphor-icons/react` is installed and unused; Font Awesome webfonts (824 kB) are unused.

## Tests to write first (red)

- [ ] `Icon.test.tsx`: every `name` used under `app/` (grep of `<Icon name=` and the old `ph-*` classes) is in the icon map; an unknown name fails type checking.
- [ ] `Icon.test.tsx`: icons are `aria-hidden` unless given a `label`, in which case they have `role=img` and `aria-label`.
- [ ] `test_no_third_party_requests`: the built HTML and CSS reference no origin other than `self`.
- [ ] `test_brand_font_preloaded`: the root document preloads exactly one WOFF2 file with `crossorigin`.

## Implementation (green)

- [ ] `app/ui/Icon.tsx` with a typed map of the 67 icons from `@phosphor-icons/react/dist/ssr/<Name>` (per-icon imports, `regular` weight; `fill` only where the design shows filled icons).
- [ ] Codemod the 897 `<i className="ph ph-x ...">` uses to `<Icon name="x" className="..." />`.
- [ ] Delete `PhosphorIconInit.js`, `public/assets/webfonts/` (Font Awesome) and any `fa-` CSS; keep only WOFF2 for the brand font, `font-display: swap`.

## Acceptance criteria

- [ ] No icon-font or `unpkg.com` request in the network panel; every icon renders as before.

## Out of scope

The CSP change itself (issue 08).
