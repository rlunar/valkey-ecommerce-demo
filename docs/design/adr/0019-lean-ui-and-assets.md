# ADR 0019: Lean UI layer: platform features instead of jQuery plugins, Bootstrap Sass modules, inline SVG icons, responsive images, budgets

- Status: accepted
- Date: 2026-12-17

## Context

The template behind the storefront brought a jQuery-era plugin stack. Found on 2026-12-17:

| What | Where | Cost |
|------|-------|------|
| `jquery` 3.8 + `select2` 4.2 (called as a UMD factory in `index.jsx`) | 3 headers, the trending leaderboard | jQuery in the main bundle for three `<select>`s |
| `react-slick` + `slick-carousel` | 21 components | jQuery-free but heavy; its CSS is loaded twice (`index.html` and `index.jsx`) |
| `bootstrap.bundle.min.js` | `index.jsx` | Popper and every Bootstrap plugin, for a few dropdowns, a modal and an offcanvas menu |
| `bootstrap.min.css` (228 kB) in `index.html` **and** the template Sass in `index.scss` (217 kB built) | | Bootstrap styles shipped twice |
| `animate.css`, `aos.css`, `wow.js`, `jquery-ui.css`, `select2.min.css`, `isotope-layout` | `index.html`, helpers | Entrance animations and widgets the platform now does natively |
| Phosphor icons as **six icon-font weights fetched from `unpkg.com` at runtime** (`PhosphorIconInit.js`) for 67 distinct icons, 897 uses | every page | Six render-blocking third-party stylesheets plus fonts; `unpkg.com` is the only third-party origin in the CSP. `@phosphor-icons/react` is installed and unused. Font Awesome webfonts (824 kB) sit in `public/assets/webfonts` |
| 770 product JPEGs, 256 px and 640 px, no `width`/`height`, no `srcset` | catalog | No modern formats; layout shifts while images load |
| `react-fast-marquee`, `react-scroll-to-top`, `@ramonak/react-progress-bar`, `react-slider` | a few components | Each replaces a few lines of CSS or a native element |
| Three home pages, two product pages, two vendor layouts (`/index-two`, `/product-details-two`, `/vendor-two`, ...) | `pages/` | Template variants nobody links to; about a third of the components |

Browser support baseline: the two latest versions of Chrome, Edge, Firefox and Safari (desktop and mobile), which all ship `<dialog>`, the Popover API, CSS scroll snap, `:has()`, container queries, CSS nesting, `IntersectionObserver`, View Transitions for same-document navigation, AVIF and `loading="lazy"`.

## Decision

- **No jQuery and no jQuery-era plugins.** Remove `jquery`, `select2`, `slick-carousel`, `react-slick`, `isotope-layout`, `aos`, `wow.js`, `animate.css`, `jquery-ui.css`, `react-fast-marquee`, `react-scroll-to-top`, `@ramonak/react-progress-bar`, `react-slider` and `bootstrap.bundle.min.js`.
- **The platform replaces them**, wrapped in small components under `app/ui/` (each with a test):
  - carousels: `<Carousel>` on CSS scroll snap with previous/next buttons and `aria-roledescription="carousel"`; no library;
  - selects: native `<select>` styled with Bootstrap's `form-select`; the searchable category select becomes `<input list>` + `<datalist>`;
  - dropdowns, menus, tooltips: the Popover API (`popover`, `popovertarget`); modals and the mobile menu: `<dialog>` with `showModal()`;
  - price range: two `<input type="range">` in one fieldset; progress: `<progress>`/`<meter>`;
  - entrance animations: CSS `@keyframes` started by one shared `IntersectionObserver` hook, and all motion off under `prefers-reduced-motion: reduce`;
  - page transitions: React Router's `viewTransition` on links where it helps (product grid to product page), never required for function.
- **Bootstrap 5.3.9 stays, as Sass modules only.** `app/styles/main.scss` uses `@use` and imports only the Bootstrap parts the components use (reboot, grid, utilities API, buttons, forms, cards, nav, badges, alerts; no JavaScript plugins and no offcanvas, modal or dropdown CSS, which `<dialog>` and popovers replace). The duplicate `bootstrap.min.css` and every plugin stylesheet leave `index.html`. Lightning CSS 1.33 minifies the output (Vite's CSS minifier). Right-to-left (17/09) is a second build of the same Sass with `rtlcss`, swapped by `<html dir>`. The template's unused partials are deleted, not hidden.
- **Icons are inline SVG.** `@phosphor-icons/react` 2.1.10, imported per icon (`import { CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight"`, server-safe for prerendering), wrapped by `<Icon name>` with a typed map of the 67 icons; one weight (`regular`, plus `fill` where the design needs it). `PhosphorIconInit.js`, the Font Awesome webfonts and `unpkg.com` in the CSP are removed.
- **Fonts**: the self-hosted brand font as WOFF2 only, `font-display: swap`, preloaded on the shell; no other web fonts.
- **Images**: `scripts/import-catalog.sh` writes AVIF and WebP at 256, 480 and 640 px with `sharp` 0.35.6 next to the JPEG fallback; product images render through `<ProductImage>` with `srcset`, `sizes`, explicit `width`/`height`, `loading="lazy"` and `decoding="async"`, except the LCP image of a page (`fetchpriority="high"`, no lazy). Uploaded images (ADR 0003) get the same variants from the backend's image job.
- **One variant per page.** Keep `HomePageOne`, `ProductDetailsPageOne`, `VendorPage`/`VendorDetailsPage`; delete the other variants and every component only they use. `knip` 6.56 in CI fails on unused files, exports and dependencies.
- **Budgets, enforced in CI** (`size-limit` 14.3 on the build output, Playwright for the vitals on a throttled profile):

| Budget | Limit |
|--------|-------|
| JavaScript for a prerendered product page (shell + route chunk), gzip | 130 kB |
| JavaScript for the shell alone (React, React DOM, React Router, i18next), gzip | 100 kB |
| CSS, gzip (all of it, one file) | 30 kB |
| Largest Contentful Paint, product page, Moto G Power profile on Fast 4G | 2.0 s |
| Cumulative Layout Shift | 0.05 |
| Interaction to Next Paint (add to cart) | 150 ms |
| Third-party origins | 0 |

## Alternatives considered

| Option | Why not |
|--------|---------|
| Tailwind CSS 4.3 | Very small output, but every one of the 84 components and 897 icon uses is written against Bootstrap classes and the template Sass; moving to utility classes is a rewrite of all markup for a smaller CSS file that Bootstrap modules plus the 30 kB budget already give. Reconsider only if the CSS budget can't be met. |
| Keep `react-slick` / Embla for carousels | Embla 8.6 is lean and good, but scroll snap does what the shop's carousels need (horizontal rails with buttons) with no JavaScript library at all. |
| Headless component library (Radix, React Aria) | Solid accessibility, but `<dialog>` and the Popover API now give focus handling and top-layer rendering natively; a library would be the largest dependency in the app for a handful of widgets. |
| Keep the icon fonts, self-hosted | Removes the third-party origin but still downloads six full fonts for 67 glyphs and renders blank squares until they load. |
| Preact 11 instead of React | Saves about 40 kB gzip, but React Router 8's framework mode, React 19 features and the React Compiler target React; compatibility shims would be the riskiest part of the stack. |

## Consequences

- Roughly 15 runtime dependencies leave `package.json`; the CSP loses its only third-party origin and keeps `style-src 'self' 'unsafe-inline'` only as long as inline `style` attributes remain (issue 30/06 removes them where it can).
- Widgets built on the platform need cross-browser tests: Playwright runs the e2e suite on Chromium, Firefox and WebKit.
- Some template animations are dropped rather than ported. The visual design stays; motion is subtler.
- The budgets turn performance into a failing test instead of a review comment.

```mermaid
flowchart TB
  subgraph Before
    J[jQuery + select2] --- S[react-slick + slick CSS x2]
    BJ[bootstrap.bundle.min.js] --- BC[bootstrap.min.css + template Sass]
    A[AOS, WOW, animate.css, jquery-ui] --- I[6 Phosphor icon fonts from unpkg.com]
  end
  subgraph After
    P[Platform: dialog, popover, scroll snap, IntersectionObserver, View Transitions]
    BS[Bootstrap 5.3 Sass modules, Lightning CSS, 30 kB gzip]
    SV[Inline SVG icons, per-icon imports]
    IM[AVIF/WebP srcset, width and height]
    BU[size-limit + Playwright vitals budgets in CI]
  end
  Before -->|issues 30/04 to 30/07| After
```
