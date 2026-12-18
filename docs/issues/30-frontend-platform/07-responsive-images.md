---
title: "[Frontend] Responsive AVIF and WebP product images with dimensions, srcset and LCP priority"
labels: [frontend, feature:frontend-platform, tdd, performance]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/01-toolchain"]
estimate: 3
start: 2027-02-16
due: 2027-02-18
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) section 1, [ADR 0019](../../design/adr/0019-lean-ui-and-assets.md). 770 JPEGs (256 and 640 px) render without `width`/`height` or `srcset`.

## Tests to write first (red)

- [ ] `scripts/catalog` unit test: for one input JPEG the pipeline writes AVIF and WebP at 256, 480 and 640 px plus the JPEG fallback, and records `width`, `height` and the variant list in `products.json` `images[]`.
- [ ] `ProductImage.test.tsx`: `<picture>` with AVIF and WebP `srcset`s and a JPEG `<img>`; `width` and `height` set; `loading=lazy` and `decoding=async` by default; `priority` renders `fetchpriority=high` without `loading=lazy`.
- [ ] `test_product_page_lcp_image_has_priority`: the product route passes `priority` to the main image only.

## Implementation (green)

- [ ] `sharp` 0.35.6 in `scripts/catalog/build-catalog.mjs` (replaces the `ffmpeg` banner step; `scripts/import-catalog.sh` keeps using `gum`).
- [ ] `app/ui/ProductImage.tsx` used by every product card, banner and gallery; `sizes` per layout (card, gallery, banner).
- [ ] Regenerate the committed images (`scripts/import-catalog.sh`), check the size of `public/assets/products/` in the PR.
- [ ] Record for 02-catalog/05 (uploads): the backend image job writes the same variants and fields.

## Acceptance criteria

- [ ] CLS 0 from images on home, shop and product pages; AVIF served to browsers that accept it.

## Out of scope

Image CDN transformations; uploaded images (02-catalog/05).
