---
title: "[Frontend] Remove template variant pages and the components only they use"
labels: [frontend, feature:frontend-platform, tdd]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/02-react-router-framework-mode"]
estimate: 2
start: 2027-02-18
due: 2027-02-19
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) section 4, [ADR 0019](../../design/adr/0019-lean-ui-and-assets.md). Three home pages, two product pages and two vendor layouts (`/index-two`, `/index-three`, `/product-details-two`, `/vendor-two`, `/vendor-two-details`) come from the template; nothing links to them.

## Tests to write first (red)

- [ ] `routes.test.ts`: the variant URLs redirect to `/`, `/p/<slug>` and `/vendors`.
- [ ] `npx knip` reports no unused file, export or dependency (remove the issue 01 baseline ignores that this issue resolves).

## Implementation (green)

- [ ] Delete `HomePageTwo`, `HomePageThree`, `ProductDetailsPageTwo`, `VendorTwoPage`, `VendorTwoDetailsPage` and every component, image and Sass partial used only by them (`*Two`, `*Three` variants of headers, footers, banners, brands, newsletters, ...).
- [ ] Keep one header, one footer and one newsletter component; components used by features 20 to 29 (`FlashSalesOne`, `DaySaleOne`, `BigDealOne`, ...) stay if a kept page renders them.

## Acceptance criteria

- [ ] Component count and line count drop (numbers in the PR); every kept page looks the same.

## Out of scope

Redesigning the kept pages.
