---
title: "[Frontend] Platform widgets replace jQuery, select2, slick, Bootstrap JS and the animation libraries"
labels: [frontend, feature:frontend-platform, tdd, a11y]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/01-toolchain"]
estimate: 5
start: 2027-01-25
due: 2027-01-29
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) section 1, [ADR 0019](../../design/adr/0019-lean-ui-and-assets.md). `jquery` + `select2` (3 headers, leaderboard), `react-slick` (21 components), `bootstrap.bundle.min.js`, AOS, WOW, `animate.css`, `jquery-ui.css`, `isotope-layout`, `react-fast-marquee`, `react-scroll-to-top`, `@ramonak/react-progress-bar`, `react-slider`.

## Tests to write first (red)

- [ ] `Carousel.test.tsx`: renders children in a scroll-snap track; next/previous buttons scroll by one item and disable at the ends; `aria-roledescription="carousel"`, each slide `aria-label="n of m"`; keyboard arrows move focus.
- [ ] `Menu.test.tsx`: a popover opens from its button, closes on Escape and on outside click, and returns focus to the button.
- [ ] `Modal.test.tsx`: `<dialog>` opened with `showModal()` traps focus, closes on Escape, restores focus; the mobile menu uses it.
- [ ] `PriceRange.test.tsx`: two range inputs; min can't pass max; values reach the shop filter.
- [ ] `Reveal.test.tsx`: adds the visible class once on intersection; with `prefers-reduced-motion: reduce` it renders visible immediately.
- [ ] `Marquee.test.tsx` and `ScrollToTop.test.tsx`: CSS-only marquee pauses on hover and under reduced motion; scroll-to-top button appears after one viewport.
- [ ] `test_bundle_has_no_jquery`: the build output contains no `jQuery` or `select2` string.

## Implementation (green)

- [ ] `app/ui/`: `Carousel`, `Menu` (Popover API), `Modal` (`<dialog>`), `PriceRange`, `Reveal` (one shared `IntersectionObserver`), `Marquee`, `ScrollToTop`, `Progress` (`<progress>`).
- [ ] Replace every `react-slick` use (21 components), the three `select2` selects (native `<select class=form-select>`, searchable category picker as `<input list>` + `<datalist>`), Bootstrap JS dropdowns/offcanvas/modal, AOS/WOW attributes, `isotope` filtering (CSS grid + state), the marquee, scroll-to-top and progress bars.
- [ ] Remove the packages and their CSS from `package.json`, `index.jsx` and `index.html`; delete `helper/wow.js`, `helper/Animation.jsx` uses.

## Acceptance criteria

- [ ] No page loses a working feature; Playwright smoke (issue 09) covers carousels, menus and the price filter on Chromium, Firefox and WebKit.
- [ ] `npm ls jquery` is empty.

## Out of scope

Styling changes beyond what the widgets need (issue 06).
