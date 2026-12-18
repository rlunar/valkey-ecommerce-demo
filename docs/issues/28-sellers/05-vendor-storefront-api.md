---
title: "[Sellers] Verify approval, publication and suspension on public vendor pages"
labels: [backend, frontend, feature:sellers, tdd, valkey]
milestone: "M6 Complete shop"
depends_on: ["28-sellers/02-approval-and-vendor-creation", "02-catalog/02-catalog-read-api", "19-storefront-api/02-catalog-and-search"]
estimate: 3
start: 2027-10-18
due: 2027-10-20
---
## Context

Follow a seller through the public pages delivered by M2 catalog and M3 storefront. [Seller API contracts](../../design/features/28-sellers.md#4-api)

## Tests to write first (red)

- [ ] Approve an application. After projection, open `/vendors/<slug>` before a rebuild. The page shows the approved vendor and an empty product list. Within the directory's 60 s cache lifetime the vendor appears at `/vendors` with `productCount: 0`.
- [ ] Publish the vendor's first active product. Its card links to the matching product page and the count updates after cache expiry.
- [ ] Suspend the vendor. Once projected, detail by ID and slug returns `404` and the storefront shows the unavailable page. After cache expiry, the vendor disappears from the directory.

## Implementation (green)

- [ ] Exercise the seller approval and suspension handlers against the catalog projector and the storefront with `VITE_API_MODE=api`. Use the M2 directory and detail endpoints and the M3 route loaders.

## Acceptance criteria

- [ ] A shopper can open a newly approved vendor by its public slug, browse its first published product, and see the vendor removed after suspension.

## Out of scope

Vendor reviews and ratings input (feature 22 owns product reviews).
