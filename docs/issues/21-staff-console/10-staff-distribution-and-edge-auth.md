---
title: "[Staff] Second CloudFront distribution for staff.domain.example: signed-cookie edge sign-in, staff origin secret, strict CSP, WAF"
labels: [infra, backend, feature:staff-console, security, tdd]
milestone: "M6 Complete shop"
depends_on: ["18-ldap/03-staff-sign-in", "15-ci-cd/03-aws-backend-stack", "30-frontend-platform/08-cloudfront-prerender-hosting"]
estimate: 5
start: 2027-07-28
due: 2027-08-03
---
## Context

[ADR 0021](../../design/adr/0021-staff-console-separate-origin.md). The staff console and the design docs move off the storefront origin to their own CloudFront distribution. CloudFront rejects requests without valid signed cookies before S3 or the API sees them; the API serves staff routes only through this distribution.

## Tests to write first (red)

- [ ] CDK assertions (`infra/test/staff-site.test.ts`): stack `ValkeyShopStaffSite` has a distribution whose default behaviour has `TrustedKeyGroups`; public behaviours exist only for `/login`, `/static/login/*`, `POST /api/staff/login` and `GET /api/staff/health`; `/api/staff/*` and `/api/admin/*` go to the VPC origin with the staff `X-Origin-Verify` header; the response headers policy has the CSP of the ADR (no `unsafe-inline`), COOP, CORP, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, HSTS; its own WAF web ACL with the login rate rule.
- [ ] CDK assertions on `ValkeyShopStaticSite`: no behaviour for `/api/staff/*` or `/api/admin/*`.
- [ ] Backend contract `test_staff_routes_require_staff_origin_secret`: `/api/staff/me` with the storefront secret or none → `404`; with the staff secret → normal auth flow.
- [ ] Backend contract `test_shop_routes_refuse_staff_origin_secret`: `POST /api/cart/items` with the staff secret → `404`.
- [ ] Backend unit `test_signed_cookie_policy`: the custom policy's resource is `https://<STAFF_BASE_URL host>/*`, `DateLessThan` equals the staff session expiry (8 h), the signature verifies with the public key, and the three cookies are `Secure; HttpOnly; SameSite=Strict; Path=/` with no `Domain`.
- [ ] Backend contract `test_staff_logout_clears_edge_cookies`: `POST /api/staff/logout` expires `__Host-staff` and the three `CloudFront-*` cookies.
- [ ] Smoke (`scripts/smoke.sh`): without cookies, `https://<staff host>/orders` and `/docs` → `403`, `/login` → `200`; after signing in with the test directory user, both → `200`.

## Implementation (green)

- [ ] `infra/lib/staff-site-stack.ts`: private S3 bucket (OAC), distribution, key group with the public key, WAF web ACL (managed common and known-bad-inputs rules, login rate rule, optional IP set from `STAFF_ALLOWED_CIDRS`), response headers policy, certificate for the staff host.
- [ ] Backend: `platform/staff_edge.py` signs the CloudFront policy with the RSA key from SSM `/valkey-shop/prod/staff-cloudfront-signing-key` (read only by `api` pods); 18/03's login and logout set and clear the cookies; middleware checks `STAFF_ORIGIN_VERIFY_SECRET` on staff and admin routes and the storefront secret elsewhere.
- [ ] Settings: `STAFF_BASE_URL`, `STAFF_ORIGIN_VERIFY_SECRET`, `STAFF_CLOUDFRONT_KEY_PAIR_ID`; placeholders in `.env.example`.
- [ ] Key rotation runbook in `infra/README.md` (add new public key, switch API, remove old key after 8 h).

## Acceptance criteria

- [ ] Nothing on the staff host except the login page is reachable without signing in; staff APIs are unreachable through the storefront host.

## Out of scope

The console screens (issues 01, 06 to 09); the docs build (issue 11).
