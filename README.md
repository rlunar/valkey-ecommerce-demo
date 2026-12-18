# ValkeyMarket: Valkey E-Commerce Demo

An open source online shop that shows what [Valkey](https://valkey.io/) can do across a real e-commerce system: sessions, carts, search, vector similarity, trending, recommendations, rate limiting, delivery tracking and more. Created for the **Build Beyond Limits** hackathon powered by Valkey.

![ValkeyMarket home page: header with search, categories and cart, and a hero banner](docs/images/storefront-home.png)

![ValkeyMarket product page: breadcrumbs, product image, rating, price, stock and add to cart](docs/images/storefront-product.png)

The storefront runs today with 408 real products, in mock mode with no backend or against the first live product API. The rest of the platform is fully designed and planned as test-first issues; see [Status](#status).

- **New here?** [QUICKSTART.md](QUICKSTART.md) runs the shop locally in a few minutes.
- **Want to help?** [CONTRIBUTING.md](CONTRIBUTING.md) explains how work is picked, designed and tested.
- **How it's built:** [docs/design/](docs/design/README.md) holds the architecture, 21 ADRs, 29 feature designs and the [decision log](docs/design/decision-log.md).

## Proposed functionality

### For shoppers

| Feature | What shoppers get | Valkey underneath | Design |
|---------|-------------------|-------------------|--------|
| Accounts | Register, sign in, sessions, saved addresses, email verification, password reset | Hashed session tokens with sliding field TTLs (`HSETEX`/`HGETEX`), login lockout with `INCREX` | [01](docs/design/features/01-auth.md), [25](docs/design/features/25-email.md) |
| Catalog | Categories, product pages at clean URLs, vendor stores, prices in five currencies | JSON read models, category tree in Path Hash, stock counters | [02](docs/design/features/02-catalog.md), [17](docs/design/features/17-global-commerce.md) |
| Search | Full-text search with facets and suggestions, smart (semantic) search, "more like this" | Valkey Search 1.3: text, tag and numeric fields, HNSW vectors, `FT.HYBRID` | [06](docs/design/features/06-full-text-search.md), [07](docs/design/features/07-vector-search.md) |
| AI shopping assistant | A chat that searches, compares and answers questions about products | Conversation state with TTL, a semantic cache on vector search | [14](docs/design/features/14-agentic-search.md) |
| Cart and coupons | A cart that survives sign-in, price locks, coupons | Hash with Lua scripts, per-field TTLs for price locks, coupon counters | [03](docs/design/features/03-cart-coupons.md) |
| Flash sales | Time-boxed deals with a limited number of units and a per-person cap | Bounded atomic counters (`INCREX ... UBOUND/LBOUND`) | [24](docs/design/features/24-flash-sales.md) |
| Checkout | Stock reserved at checkout, payment with 3-D Secure, order history, invoices | Atomic stock gate, idempotency keys, expiry sorted set | [10](docs/design/features/10-checkout.md), [27](docs/design/features/27-invoices.md) |
| Delivery tracking | A live map of the courier, ETA and status updates | Geo sets, location streams, Pub/Sub to server-sent events | [11](docs/design/features/11-delivery.md) |
| Trending and recommendations | "Trending now", recently viewed, personalized and similar products | Time-bucketed sorted sets, Bloom filters for diversity, FalkorDB graph | [04](docs/design/features/04-trending.md), [13](docs/design/features/13-recommendations.md), [20](docs/design/features/20-storefront-screens.md) |
| Reviews | Ratings and reviews with verified-purchase badges and helpful votes | Rating aggregates in the product read model, vote sets | [22](docs/design/features/22-reviews.md) |
| Wishlist and alerts | A saved wishlist, back-in-stock and price-drop alerts | Sorted sets, alert sets, notification streams | [23](docs/design/features/23-wishlist-alerts.md) |
| Returns | Return requests within each country's window, partial refunds | Outbox events to notifications | [26](docs/design/features/26-returns.md) |
| Notifications and ads | A notification bell that updates live; sponsored products | Streams and Pub/Sub; bid sorted sets, single-use impression tokens | [00](docs/design/features/00-platform.md), [05](docs/design/features/05-ads.md) |
| Newsletter and contact | Double opt-in newsletter (with marketing consent), a contact form | Rate limits and dedupe keys | [29](docs/design/features/29-newsletter-contact.md) |

The storefront offers five language-and-currency pairs (English/USD, Español/MXN, Português/BRL, Deutsch/EUR, 简体中文/CNY) and delivers to Germany and Mexico ([ADR 0016](docs/design/adr/0016-global-commerce.md)).

### For sellers and staff

| Feature | What it does | Design |
|---------|--------------|--------|
| Seller onboarding | Apply to sell, staff approval, a vendor dashboard with own products, orders and sales | [28](docs/design/features/28-sellers.md) |
| Staff console | Dashboard, catalog and coupon admin, orders and deliveries, review moderation, audit log; on its own origin behind a directory sign-in | [21](docs/design/features/21-staff-console.md), [ADR 0021](docs/design/adr/0021-staff-console-separate-origin.md) |
| Design docs | Every ADR, feature design, issue and decision, published at `staff.domain.example/docs` | [21 section 12](docs/design/features/21-staff-console.md#12-design-docs-at-docs) |
| Directory sign-in | Staff and operators sign in with LDAP; Valkey ACLs follow directory groups | [18](docs/design/features/18-ldap.md) |

### For operators

| Feature | Valkey underneath | Design |
|---------|-------------------|--------|
| Analytics | Counters, HyperLogLog active users, hot-key tracking, Prometheus | [08](docs/design/features/08-analytics.md) |
| Observability | Trace IDs, a log stream forwarded to OpenSearch, error ranking | [09](docs/design/features/09-observability.md) |
| Rate limiting | Fixed window, sliding log and token bucket, rules in Path Hash | [12](docs/design/features/12-rate-limiting.md) |

## Architecture

```mermaid
flowchart LR
  S[Shopper browser] --> CF1[CloudFront + WAF]
  CF1 -->|prerendered pages, bundles| S3[(S3)]
  CF1 -->|/api/*| API
  E[Staff browser] --> CF2[CloudFront staff + WAF, signed cookies]
  CF2 --> S3S[(S3 staff: console, /docs)]
  CF2 -->|/api/staff/*| API
  subgraph node["EC2 Graviton, k3s"]
    API[Flask API]
    W[outbox relay, projector, jobs]
    PG[(PostgreSQL 18)]
    VS[(valkey-state)]
    VC[(valkey-cache)]
    FK[(FalkorDB)]
  end
  API --> PG & VS & VC & FK
  PG -. outbox .-> W -. projections .-> VS
```

- **PostgreSQL owns every fact the business can't lose** (orders, payments, users, inventory). **Valkey holds everything fast, derived or short-lived**: read models, search indexes, sessions, carts, counters, leaderboards, rate limits, streams and geo. A transactional outbox keeps Valkey in step with PostgreSQL.
- **The storefront is static**: React 19 and React Router 8 prerender the catalog at build time and hydrate live prices and stock from the API, served from S3 through CloudFront with no HTML server.
- **The staff console** runs on a second CloudFront distribution, so shopper-facing code never shares an origin with staff APIs.

## Tech stack

| Layer | Today | Target (designed) |
|-------|-------|-------------------|
| Storefront | React 18, Vite 8, Bootstrap 5, product pages prerendered by a Vite plugin | React 19.3 with the React Compiler, React Router 8 framework mode, TypeScript 7, native browser widgets, Bootstrap 5.3 Sass modules, AVIF/WebP images ([ADRs 0018 to 0020](docs/design/README.md#architecture-decision-records)) |
| Backend | Python 3.14, Flask 3.1, Valkey GLIDE 2.6: the live product API | Flask modular monolith with PostgreSQL 18, outbox and projections, FalkorDB, OpenSearch, Prometheus ([ADRs 0001 to 0016](docs/design/README.md#architecture-decision-records)) |
| Valkey | [valkey-bundle 9.2](https://github.com/valkey-io/valkey-bundle): JSON, Search 1.3, Bloom, LDAP, Path Hash | Two instances: `valkey-state` (durable) and `valkey-cache` (LRU) ([ADR 0004](docs/design/adr/0004-valkey-instances-and-roles.md)) |
| Hosting | S3 + CloudFront + WAF, CloudFront KeyValueStore for product routes, AWS CDK | Plus k3s on one Graviton instance behind a CloudFront VPC origin, and a staff distribution ([ADRs 0011, 0021](docs/design/README.md#architecture-decision-records)) |
| Quality | Vitest, pytest with real containers, cdk-nag | Plus Biome, Playwright with axe, size and speed budgets in CI |

## Status

| Milestone | Scope | Planned |
|-----------|-------|---------|
| M1 Platform and auth | Backend skeleton, Valkey clients, sessions, rate limits, global commerce, frontend platform | 2026-12-14 to 2027-02-23 |
| M2 Catalog and cart | Catalog read models, listings, cart, coupons | to 2027-03-29 |
| M3 Search and discovery | Full-text and vector search, ads | to 2027-04-23 |
| M4 Checkout and delivery | Checkout, inventory, delivery tracking | to 2027-06-03 |
| M5 Insights and AI | Analytics, observability, recommendations, agentic search | to 2027-07-16 |
| M6 Complete shop | Storefront screens, staff console, reviews, wishlist, flash sales, email, returns, invoices, sellers, newsletter | to 2027-11-01 |

192 scheduled issues with 3 people; the dates come from [critical-path.md](docs/design/critical-path.md), generated from the issue drafts in [docs/issues/](docs/issues/).

## Product catalog

408 real products from the [Amazon Berkeley Objects](https://registry.opendata.aws/amazon-berkeley-objects/) dataset (Amazon.com, CC BY 4.0), in 14 categories and 34 subcategories. Prices, ratings, stock and sellers are synthetic. See [ATTRIBUTION.md](frontend/public/data/catalog/ATTRIBUTION.md).

## Repository layout

| Path | What's in it |
|------|--------------|
| `frontend/` | The React storefront, its catalog data and prerendering |
| `backend/` | The Flask API (Python 3.14, `uv`) |
| `infra/` | AWS CDK app: S3, CloudFront, WAF, product route publishing |
| `docs/design/` | Architecture, ADRs, feature designs, schema, conventions, decision log |
| `docs/issues/` | One draft per GitHub issue, tests first |
| `scripts/` | Catalog import, Valkey seed, schedule and issue tooling, design checks |
| [HACKATHON.md](HACKATHON.md) | The 14 hackathon challenges and their JSON contracts |

## License

[MIT](LICENSE).
