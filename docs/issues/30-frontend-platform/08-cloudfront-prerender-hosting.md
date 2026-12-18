---
title: "[Infra] CloudFront hosting for prerendered pages and the SPA fallback, cache headers, CSP without unpkg.com"
labels: [frontend, infra, feature:frontend-platform, tdd, security]
milestone: "M1 Platform and auth"
depends_on: ["30-frontend-platform/03-urls-meta-prerender", "30-frontend-platform/05-icons-and-fonts"]
estimate: 3
start: 2027-02-10
due: 2027-02-12
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) sections 4 and 7, [ADR 0018](../../design/adr/0018-storefront-rendering-and-routing.md). Issue 02 points CDK at `frontend/build/client`. Issue 03 routes the home page and SPA fallback to separate files. Extend `SpaRewrite` in `infra/lib/static-site-stack.ts` to serve individual prerendered pages. The CSP allows `https://unpkg.com`, and `public/_redirects` is a leftover for another host.

CloudFront custom error responses apply to the distribution. Selecting the shell after an S3 error would also change errors for assets and the API. Decide which HTML object to request at viewer request time. The 408 default-locale product paths occupy 27,545 bytes in a compact JSON array, already above the 10 KB function limit. [Custom error responses](https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_CustomErrorResponse.html) · [CloudFront quotas](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html)

## Tests to write first (red)

The current Vite build emits product pages under `frontend/build`. Product routing, ETag-guarded publication and deployment smoke checks are implemented for this build. The generic shell lives at `/index.html` until the home page is prerendered. The remaining page types and the separate fallback file depend on the frontend work above. [Current deployment](../../../infra/README.md#product-routing)

- [ ] Run the viewer-request function with Vitest in `infra/test/spa-rewrite.test.ts` using an index built from fixture HTML. Cover `/`, `/shop`, a nested category, vendor, blog post and product with and without a trailing slash. Index `/p/blue-lamp` but omit `/es/p/blue-lamp` to verify that only the built locale serves its own HTML.
- [ ] Check that a new product slug, `/cart`, `/staff/orders` and a legacy product URL serve `/__spa-fallback.html` and preserve the query string. Check that `/static/missing.js`, `/assets/missing`, `/data/catalog/products.json`, `/p/blue-lamp.data`, `/p/blue-lamp/index.html` and `/sitemap.xml` pass through as files. An unrecognized page path returns `404`.
- [ ] Simulate a failed lookup and check that a product URL still serves the shell. Interrupt publication between the HTML upload and the index update, retry it, then roll back. Each indexed path must still have an HTML object throughout.
- [ ] Synthesize the CDK stack. Assert that the viewer-request function uses JavaScript 2.0 and its associated KeyValueStore on the static-site behavior. The distribution must preserve origin errors, including API `403` and `404`. Verify the CSP removes `unpkg.com`, HTML has `no-cache`, and `static/*` retains its one-year immutable cache.
- [ ] In `scripts/smoke.sh` (gum), request one built product and check its name in the HTML. Request an unbuilt product path and `/cart` and compare both bodies with the published shell. Request a missing JS file and assert `404`.

## Implementation (green)

- [ ] Generate the route index from the `index.html` files actually emitted under `build/client` for public routes, including locale prefixes. Store a membership entry in CloudFront KeyValueStore keyed by the SHA-256 of each normalized path. Use the same normalization during the build and lookup (keep the locale, strip the trailing slash except for `/`).
- [ ] Route `/` to `/index.html`. For a public page, serve `<path>/index.html` if the path is in the index and `/__spa-fallback.html` otherwise. Personal routes and legacy redirects use the shell directly. Bypass asset namespaces and file requests before the lookup, and limit the function association to the storefront behavior. On a lookup outage, serve the shell for recognized page routes.
- [ ] Publish hashed bundles first, then the generated pages and shell. Serialize publication for deploys, nightly rebuilds and rollbacks. Give the publisher access to this store and reconcile entries with ETag-checked `UpdateKeys` batches so retries are idempotent. Exclude retired page HTML from the shell deployment's automatic pruning. Remove its index entries first and keep the old objects while changes propagate.
- [x] To return a genuine S3 `404` for a missing static object, grant the CloudFront service principal `s3:ListBucket` on the site bucket, scoped to this distribution's source ARN, alongside its existing object reads. Keep the bucket private and the root request mapped to `/index.html`. Verify the grant in the synthesized bucket policy. [S3 missing-object permissions](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html)
- [ ] Remove `unpkg.com` from the CSP in `static-site-stack.ts`.
- [ ] Delete `frontend/public/_redirects` and `.htaccess`.
- [ ] No new origins, behaviours or public endpoints beyond the mapping above; the CSP diff is reviewed in the PR.

## Acceptance criteria

- [ ] A built product has crawlable HTML. A product URL introduced between builds reaches the storefront shell. A missing asset returns `404`, and the API preserves its own status codes. The CSP has no third-party origin.

## Out of scope

Server-side rendering; caching `/api/*` (ADR 0011).
