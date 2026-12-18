# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

ValkeyMarket: an e-commerce demo that showcases Valkey (JSON, Search, Bloom, Path Hash, streams, geo) behind a React storefront. React frontend + Python/Flask backend + AWS CDK infra, driven by an unusually complete design-docs-and-issues plan under `docs/`.

## Commands

```bash
# Frontend (frontend/)
npm start                 # dev server on http://127.0.0.1:3000
npm test                  # vitest run (once)
npm run test:watch
npx vitest run src/helper/shop.test.jsx   # single test file
npm run build             # production build into frontend/build/

# Backend (backend/, Python 3.14 + uv)
uv sync
uv run pytest                              # all tests
uv run pytest tests/test_catalog.py -k slug  # single test

# Valkey for local dev and tests (all modules included)
docker run -d --name valkey -p 127.0.0.1:6379:6379 valkey/valkey-bundle:9.2-alpine
scripts/seed-valkey.sh    # load catalog read models, indexes, stock counters

# Design docs validation (CI runs this in the docs job)
scripts/docs/check-design.sh         # mermaid render, schema.sql on postgres:18, python blocks, issue front matter
SKIP_PG=1 scripts/docs/check-design.sh   # without Docker
# If headless Chrome fails with GLIBCXX errors (mise node's libstdc++), use a wrapper that
# unsets LD_LIBRARY_PATH / LD_PRELOADs /lib64/libstdc++.so.6 and pass it as PUPPETEER_EXECUTABLE_PATH.

# Schedule and GitHub issues (regenerate after editing any draft's estimate/depends_on)
scripts/plan-schedule.sh --start 2026-12-14 --devs 3 --write   # rewrites front matter + critical-path.md
scripts/create-issues.sh --repo OWNER/REPO            # dry run; --apply creates, --relink syncs

# Infra (infra/, CDK; needs ACCOUNT_ID in infra/.env)
cd infra && ./deploy.sh

# Catalog regeneration (needs gum, node; ffmpeg/sharp for banner images)
scripts/import-catalog.sh -n 24
```

Shell scripts here use `gum`; commit with `git commit -s`; never `git push` (the user pushes).

## The docs/ plan is the source of truth

Nearly all engineering decisions are already made and validated. Before designing or implementing anything, read in this order:

1. `docs/design/conventions.md` — **authoritative**: versions, where data lives (PG vs Valkey vs S3), the Valkey key registry (every key, type, TTL, owning feature), *verified* Valkey 9.2 command forms (INCREX, HSETEX, FT.*, PH*, with their gotchas), security defaults, code/test conventions, issue-draft format. A feature that needs a new Valkey key or ID domain must add it to the registry in the same PR.
2. `docs/design/adr/` — 20 ADRs. Key ones: 0004 two Valkey instances (`valkey-state` AOF/noeviction, `valkey-cache` LRU); 0006 transactional outbox → Valkey streams → version-guarded projections; 0013/0016 integer minor-unit money + currency, UUIDv7, `domain:uuidv7` API IDs; 0014 TDD against real containers; 0018–0020 frontend (React 19 + React Router 8 framework mode `ssr:false` with build-time prerender + SPA fallback; no jQuery/plugins; TypeScript 7, OpenAPI-generated API types, Biome, Playwright, size budgets).
3. `docs/design/features/NN-*.md` — one per feature (00-platform … 30-frontend-platform), each with data model, API table, flows, failure modes, and test plan.
4. `docs/issues/NN-*/NN-*.md` — one draft per GitHub issue with YAML front matter (`title`, `labels`, `milestone`, `depends_on`, `estimate`; `start`/`due` are machine-written by plan-schedule.sh). Format: Context / Tests to write first (red) / Implementation (green) / Acceptance criteria / Out of scope.
5. `docs/design/schema.sql` + `reference-data.sql` — the full PostgreSQL 18 schema, CI-validated. New tables go **before** the `-- Transactional outbox` section so the `touch_row` DO-loop attaches version triggers; tables without a `version` column (append-only) manage their own triggers.

## Architecture (big picture)

- **PostgreSQL 18 owns every fact the business can't lose** (users, catalog, inventory, orders, payments, coupons). **Valkey holds derived/short-lived/approximate state**: JSON read models, search indexes, sessions, carts, counters, leaderboards, rate limits, queues/streams, geo. S3 (RustFS locally) holds binary objects. FalkorDB holds the recommendation graph.
- Writes insert a `shop.outbox` row in the same transaction; a relay publishes to `events:<aggregate>` streams; a projector maintains Valkey read models guarded by the row `version`. Rebuildable by design.
- Backend (`backend/src/shop/`): Flask modular monolith, one blueprint per feature (`features/<name>/`), GLIDE sync client wrappers in `clients/` (one client per process, created lazily post-fork; no blocking commands or MULTI on the shared client — use Lua scripts or single conditional commands). Money is always `{"amount": int_minor_units, "currency": "ISO"}`.
- Frontend (`frontend/`): currently the React 18 template with browser-mock helpers (`src/helper/*.js` simulate auth/cart/orders/leaderboard in localStorage). Being migrated per feature 30 to React Router 8 framework mode with prerendered catalog pages (`/p/<slug>`, sitemap, JSON-LD) and the feature 19 adapter pattern (`mock` and `api` adapters behind one interface; `VITE_API_MODE` selects). Mock mode must keep working as the static CloudFront demo.
- Infra (`infra/`): CDK static site, private S3 behind CloudFront + WAF; CloudFront functions map prerendered URLs and route other HTML paths to the SPA fallback; backend targets k3s on one Graviton EC2 behind a CloudFront VPC origin (ADR 0011).
- Tests are TDD with real containers (testcontainers: valkey-bundle, postgres:18, rustfs, falkordb) — no mocks for Valkey/PG in integration tests; each issue's PR shows tests red first. Frontend: Vitest + RTL; contract tests run against both adapters.

## Conventions that bite

- Valkey keys never contain emails/phones — use `sha256(lower(email))`. Placeholders are `<name>`, never `{braces}` (cluster hash tags).
- `FLUSHALL` in test fixtures drops search indexes too — recreate them.
- Pin exact dependency versions (uv.lock / package-lock.json); check PyPI/npm before pinning anything new, and note the check date in conventions.md.
- Milestones M1–M6 are ordered; a draft must not `depends_on` a draft in a later milestone (plan-schedule.sh enforces this, and `16-backlog` is unscheduled).
- Mermaid blocks: `;` inside a sequence-diagram message breaks parsing; CI renders every block.
- Avoid non-inclusive terms (allowlist/denylist, primary/replica) in code, comments and docs.
