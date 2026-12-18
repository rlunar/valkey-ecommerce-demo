# ADR 0021: Staff console and design docs on a second CloudFront distribution

- Status: accepted
- Date: 2026-12-18
- Amends: [ADR 0018](0018-storefront-rendering-and-routing.md) (the staff subtree leaves the storefront), [feature 21](../features/21-staff-console.md) (hosting and routes)

## Context

Feature 21 put the staff console in the storefront app as a lazy `/staff/*` subtree, on the same origin as the shop. The final frontend review (2026-12-18) found that this shares one browser security boundary between anonymous shoppers and employees who can see customer addresses, cancel orders and edit the catalog:

- A cross-site scripting bug anywhere in the storefront (84 template components, third-party catalog text, reviews from feature 22) runs with the same origin as the console. Its requests to `/api/staff/*` carry a signed-in employee's `__Host-staff` cookie, and it can read the console's in-memory CSRF token by loading the console in a same-origin frame or window.
- The storefront's CSP needs `style-src 'unsafe-inline'` while template components keep inline `style` attributes (ADR 0019). The console, written from scratch, doesn't.
- Anyone can download the console's JavaScript and learn every staff endpoint and permission name.

The owner also asked for a place where staff can read every design decision of the project: the ADRs, the feature designs, the schedule and a decision log.

## Decision

- **A second CloudFront distribution, `staff.domain.example`** (placeholder name; the real host is a deploy setting, `STAFF_BASE_URL`). It serves the staff console at its root (`/`, `/orders`, `/catalog`, ...; the `/staff` prefix in feature 21's route table is dropped) and the design docs at `/docs`. The storefront distribution (`domain.example`) no longer serves any staff page.
- **A separate build.** The console is its own React Router 8 app (`ssr: false`), in a `staff/` npm workspace next to `frontend/`. Shared code (`Icon`, the platform widgets of ADR 0019, the API client and the generated API types of ADR 0020) lives in a `packages/ui` workspace. No storefront code ships to the staff origin and no staff code ships to shoppers.
- **Edge authentication with CloudFront signed cookies.** The staff distribution's default behaviour requires signed cookies from a trusted key group. Only these paths are public: `/login` (a small prerendered page with its own hashed assets under `/static/login/`), `POST /api/staff/login` and `GET /api/staff/health`. After a successful directory sign-in (18/03), the API returns the `__Host-staff` session cookie **and** the CloudFront signed cookies (`CloudFront-Policy`, `CloudFront-Signature`, `CloudFront-Key-Pair-Id`). They are host-only, `Secure`, `HttpOnly` and `SameSite=Strict`, with a custom policy for `https://staff.domain.example/*` that expires at the session's 8-hour limit. Logout clears all of them. Without a valid signed cookie, CloudFront answers `403` before S3 or the API sees the request, so the console bundle and the docs aren't downloadable by the public.
- **The signing key** is an RSA 2048 key pair. The public key is in the CloudFront key group; the private key is an SSM `SecureString` (`/valkey-shop/prod/staff-cloudfront-signing-key`) that only the `api` pods read. Rotation: add the new public key to the key group, switch the API, then remove the old key after 8 hours.
- **The API serves staff routes only through the staff distribution.** The staff distribution sends its own `X-Origin-Verify` secret (`STAFF_ORIGIN_VERIFY_SECRET`), different from the storefront's. `/api/staff/*` and `/api/admin/*` refuse requests that don't carry the staff secret (`404`, so the routes stay hidden), and the storefront distribution has no behaviour for them. Shopper routes refuse the staff secret, so a staff session can't be used to shop.
- **A stricter policy on the staff origin.** CSP `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; require-trusted-types-for 'script'`, with no `'unsafe-inline'` anywhere. Also `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` and HSTS. The OpenStreetMap tiles are the delivery map's only third-party origin (feature 21 section 4.3).
- **Its own WAF web ACL**: AWS managed common and known-bad-inputs rules, a rate rule on `/api/staff/login` (on top of feature 18's `INCREX` lockout), and an optional IP allow list from `STAFF_ALLOWED_CIDRS` (feature 21).
- **Design docs at `/docs`** ([feature 21 section 12](../features/21-staff-console.md#12-design-docs-at-docs)): the staff build renders `docs/design/` and `docs/issues/` from the repository to static HTML at deploy time, behind the same signed cookies. Every staff role can read them.

## Alternatives considered

| Option | Why not |
|--------|---------|
| Keep `/staff/*` in the storefront app (feature 21 as first written) | One XSS in shopper-facing code reaches staff APIs; the console inherits the storefront's weaker CSP; the console's code and endpoint map are public. |
| Same distribution, separate path with its own cache behaviour | Still one origin: same cookies, same frames, same JavaScript realm. Only a separate origin changes the browser's security boundary. |
| Staff console on the k3s node (served by Flask) | Puts static files and a second login surface on the API node; loses CloudFront edge rejection of unauthenticated requests. |
| Cognito or IAM Identity Center in front of the staff site | Adds a second identity system next to the directory (feature 18) that staff already use; signed cookies issued after the LDAP sign-in keep one identity source. |
| Lambda@Edge checking the staff session on every request | Works, but costs a function call per asset and needs Valkey access from edge Regions; signed cookies are verified by CloudFront itself at no extra cost. |
| Publish the docs publicly (GitHub Pages) | The repository is open source and the Markdown is public there, but the owner wants the deployed design site under the staff area. The same build can be published publicly later. |

## Consequences

- Two distributions, two WAF web ACLs, two certificates and one more CDK stack (`ValkeyShopStaffSite`) to deploy and smoke-test.
- The staff login is a two-step trust: LDAP proves who the person is, then CloudFront enforces it on every request until the cookies expire. Revoking a session (feature 18 logout or `disable`) ends API access at once; the edge cookies keep serving static console files until they expire (at most 8 hours), which exposes no data because every data call goes through the API.
- Feature 21's route paths lose the `/staff` prefix on the new origin; its permission matrix, endpoints and audit log are unchanged.
- The storefront CSP can't yet drop `'unsafe-inline'` for styles, but that no longer matters for staff data.

```mermaid
flowchart LR
  S[Shopper browser] --> CF1[CloudFront domain.example + WAF]
  CF1 -->|pages, /static/*| B1[(S3 storefront build)]
  CF1 -->|/api/* except staff, X-Origin-Verify shop| API[Flask API, k3s]
  E[Staff browser] --> CF2[CloudFront staff.domain.example + WAF]
  CF2 -->|/login, POST /api/staff/login: public| PUB[login page and API]
  CF2 -->|everything else: signed cookies required| B2[(S3 staff build: console + /docs)]
  CF2 -->|/api/staff/*, /api/admin/*, X-Origin-Verify staff| API
  API -->|after LDAP sign-in: __Host-staff + CloudFront signed cookies| E
  REPO[docs/design, docs/issues in git] -->|deploy build: Markdown to HTML, Mermaid to SVG| B2
```
