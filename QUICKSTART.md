# Quickstart

Run ValkeyMarket on your machine: the storefront alone (no backend needed), then with Valkey and the live product API, then tests, a production build and an AWS deploy.

## Prerequisites

- [Node.js](https://nodejs.org/) 22 LTS (22.22 or later) and npm
- [Docker](https://www.docker.com/), for Valkey and the backend tests
- [`uv`](https://docs.astral.sh/uv/) and Python 3.14, for the backend
- [`gum`](https://github.com/charmbracelet/gum), used by the scripts in `scripts/` and `infra/`
- Optional: `ffmpeg`, for banner images when you rebuild the catalog

## 1. Clone

```bash
git clone https://github.com/opensource-for-valkey/valkey-ecommerce-demo.git
cd valkey-ecommerce-demo
```

## 2. Run the storefront (mock mode)

The storefront works without a backend: in mock mode the browser simulates sign-in, the cart, orders and the trending board, and reads the committed catalog files.

```bash
cd frontend
npm ci
npm start
```

Open <http://localhost:3000>.

## 3. Start Valkey and load the catalog

The [Valkey bundle](https://github.com/valkey-io/valkey-bundle) image includes every module the shop uses (JSON, Search, Bloom, LDAP):

```bash
docker run -d --name valkey -p 127.0.0.1:6379:6379 valkey/valkey-bundle:9.2-alpine
scripts/seed-valkey.sh
```

The seed loads the product JSON documents, the category Path Hash, stock counters, the active product slug index, listing indexes and the `idx:products` search index. Open a shell with `docker exec -it valkey valkey-cli`.

## 4. Run the live product API

```bash
cd backend
uv sync --locked
uv run flask --app shop.app run --port 8000
```

It connects to the local Valkey on port 6379. To use another instance, copy `backend/.env.example` to `backend/.env` and set `VALKEY_STATE_URL`.

Then run the storefront against it:

```bash
cd frontend
VITE_API_MODE=api npm start
```

Open <http://localhost:3000/p/whole-foods-market-creatine-monohydrate-8-oz>. The dev server proxies `/api` to port 8000.

| Endpoint | What it returns |
|----------|-----------------|
| `GET /api/products/by-slug/<slug>` | An active product: details, root-first breadcrumbs, current stock from `stock:<productId>`, prices in integer minor units |
| `GET /api/products/slugs?limit=100` | Every active product's `id` and `slug`, page by page: pass `nextCursor` back as `cursor` until it is `null` (default 20, maximum 100; add `include=updatedAt` for sitemap dates) |

## 5. Run the tests

```bash
cd frontend && npm test            # Vitest + React Testing Library; npm run test:watch for watch mode
cd backend && uv run pytest        # starts a disposable Valkey bundle in Docker; needs Docker, Node.js and gum
scripts/docs/check-design.sh       # validates the design docs: diagrams, schema.sql, issue drafts (SKIP_PG=1 without Docker)
```

Run one test file with `npx vitest run src/helper/shop.test.jsx` or `uv run pytest tests/test_catalog.py -k slug`.

## 6. Build for production

```bash
cd frontend
npm run build
```

The output in `frontend/build/` includes prerendered product pages (`build/p/<slug>/index.html`) and the product sitemap. See [frontend/README.md](frontend/README.md#build-the-product-sitemap).

## 7. Deploy to AWS

`infra/` is an AWS CDK app: a private S3 bucket behind CloudFront, with AWS WAF and security headers. See [infra/README.md](infra/README.md).

```bash
cd infra
cp .env.example .env   # set ACCOUNT_ID
./deploy.sh
```

`deploy.sh` builds the storefront, runs cdk-nag during synth, shows the diff, deploys and smoke-tests the live site. With Claude Code, `/valkey-ecommerce-deploy` runs the same deploy behind two gates: a local build and a rehearsal on the [AWS Emulator](https://github.com/aws/aws-emulator).

## Rebuild the product catalog

The catalog is generated from [Amazon Berkeley Objects](https://registry.opendata.aws/amazon-berkeley-objects/) and committed, so you only need this to change it (the first run downloads about 90 MB into `.cache/abo`):

```bash
scripts/import-catalog.sh -n 24    # 24 products per subcategory
```

| Path | Contents |
|------|----------|
| `frontend/public/data/catalog/products.json` | Products in the contract from [HACKATHON.md](HACKATHON.md) |
| `frontend/public/data/catalog/categories.json` | Two-level category tree |
| `frontend/public/data/catalog/vendors.json` | Six fictional ValkeyLand sellers |
| `frontend/public/data/catalog/brands.json` | The 12 most common brands |
| `frontend/public/assets/products/abo/`, `abo-large/` | Product images, 256 px and 640 px |

## Useful commands

| Command | Where | What it does |
|---------|-------|--------------|
| `npm start` | `frontend/` | Dev server on port 3000 |
| `npm test` / `npm run test:watch` | `frontend/` | Tests once / in watch mode |
| `npm run build` | `frontend/` | Production build with prerendered pages |
| `uv run pytest` | `backend/` | Backend tests against real containers |
| `scripts/seed-valkey.sh` | repo root | Load the catalog into Valkey |
| `scripts/plan-schedule.sh --write` | repo root | Regenerate the schedule from the issue drafts |
| `docker exec -it valkey valkey-cli` | | Valkey CLI |
