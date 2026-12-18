# ValkeyMarket: Valkey E-Commerce Demo

An e-commerce platform starter built with React, designed to showcase [Valkey](https://valkey.io/) capabilities across multiple subsystems. Created for the **Build Beyond Limits** hackathon powered by Valkey.

## Overview

This project provides a fully-featured e-commerce frontend that teams can extend with Valkey-powered backend services including authentication, search, caching, real-time recommendations, and more.

## Tech Stack

**Frontend (today):**
- React 18 (Vite 8), React Router, Bootstrap 5 + SCSS, Phosphor icon fonts, React Slick, AOS animations

**Frontend (target, [ADRs 0018 to 0020](docs/design/README.md#architecture-decision-records), migration in [feature 30](docs/design/features/30-frontend-platform.md)):**
- React 19.3 with the React Compiler, React Router 8 framework mode with build-time prerendering, static on S3 + CloudFront
- TypeScript 7, API types generated from the backend's OpenAPI document
- Bootstrap 5.3 Sass modules and native platform widgets (no jQuery), inline SVG icons, AVIF/WebP images
- Biome, Vitest, Playwright with axe, size budgets in CI

**Backend (to be implemented by teams):**
- [Valkey Bundle](https://github.com/valkey-io/valkey-bundle) (all modules included)

## Prerequisites

- [Node.js](https://nodejs.org/) 22 LTS (22.22 or later)
- npm (comes with Node.js)
- [Docker](https://www.docker.com/) (for running Valkey)

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/opensource-for-valkey/valkey-ecommerce-demo.git
cd valkey-ecommerce-demo
```

### 2. Start Valkey

Pull and run the Valkey bundle image which includes all modules:

```bash
docker pull valkey/valkey-bundle:9.2-alpine
docker run -d --name valkey -p 127.0.0.1:6379:6379 valkey/valkey-bundle:9.2-alpine
```

### 3. Install frontend dependencies

```bash
cd frontend
npm install
```

### 4. Run the frontend

```bash
npm start
```

The app will be available at [http://localhost:3000](http://localhost:3000).

## Product Catalog

The shop uses 408 real products from the [Amazon Berkeley Objects](https://registry.opendata.aws/amazon-berkeley-objects/) dataset (Amazon.com, CC BY 4.0), in 14 categories and 34 subcategories. Prices, ratings, stock and sellers are synthetic. See [ATTRIBUTION.md](frontend/public/data/catalog/ATTRIBUTION.md).

The generated files are committed, so the site works right after cloning:

| Path | Contents |
|------|----------|
| `frontend/public/data/catalog/products.json` | Products in the contract from [HACKATHON.md](HACKATHON.md) |
| `frontend/public/data/catalog/categories.json` | Two-level category tree |
| `frontend/public/data/catalog/vendors.json` | Six fictional ValkeyLand sellers |
| `frontend/public/data/catalog/brands.json` | The 12 most common brands, for the brand sliders |
| `frontend/public/assets/images/catalog/` | Text badges standing in for vendor and brand logos, plus app and payment badges |
| `frontend/public/assets/products/abo/` | Product images (256 px) |
| `frontend/public/assets/products/abo-large/` | 640 px images for banners (84 products; made with `ffmpeg`) |

Load the catalog into Valkey (product JSON documents, category Path Hash, stock counters, listing indexes and the `idx:products` search index):

```bash
scripts/seed-valkey.sh            # uses the "valkey" Docker container from step 2
```

Rebuild it, for example with more products per subcategory (downloads about 90 MB into `.cache/abo` the first time):

```bash
scripts/import-catalog.sh -n 24
```

Both scripts need `gum` and Node.js. The import also uses `ffmpeg` for the banner images; without it, banners fall back to the small images.

### Run the live product API

1. Start Valkey as above and run `scripts/seed-valkey.sh` to populate the active product slug index.
2. From `backend/`, run `uv sync --locked` and `uv run flask --app shop.app run --port 8000`. The default connection is the local Valkey instance on port 6379. To use another instance, copy `.env.example` to `.env` and set `VALKEY_STATE_URL` there.
3. From `frontend/`, run `VITE_API_MODE=api npm start` and open `/p/whole-foods-market-creatine-monohydrate-8-oz`. Old ID bookmarks resolve through the same public product reader.

`GET /api/products/by-slug/<slug>` returns active product details, root-first breadcrumbs, and the current quantity from `stock:<productId>`. Prices use integer minor units. A stored override or fresh FX rates can supply the requested currency. Without either, the API returns the base currency. A publisher can call `shop.features.catalog.projection.project_product(state, document)` with a versioned read model to add or retire a route immediately. The demo seed and publisher share the atomic Valkey operation.

To discover every active product URL, start with `GET /api/products/slugs?limit=100`. Each item contains the product's typed `id` and exact stored `slug`. Pass each `nextCursor` back as the `cursor` query parameter until it is `null`. The default page size is 20 and the maximum is 100. Each page reads the live index. If a newly published slug sorts behind the current cursor, the next full traversal can pick it up.

The production frontend build follows these cursors and requests `include=updatedAt` for the sitemap's modification dates. [Build the product sitemap](frontend/README.md#build-the-product-sitemap)

## Running Tests

From `backend/`, run `uv run pytest`. The catalog tests start a disposable Valkey bundle in Docker and populate it with the same seed command as the demo. They need Docker, Node.js and `gum`.

The frontend uses Vitest and React Testing Library.

```bash
cd frontend

# Run tests once
npm test

# Run tests in watch mode (interactive)
npm run test:watch
```

## Building for Production

```bash
cd frontend
npm run build
```

This creates an optimized production build in the `frontend/build` folder.

## Deploying to AWS

`infra/` is an AWS CDK app that serves the storefront from a private S3 bucket through CloudFront, with AWS WAF and security headers. See [infra/README.md](infra/README.md).

```bash
cd infra
cp .env.example .env   # set ACCOUNT_ID
./deploy.sh
```

## Project Structure

```
valkey-ecommerce-demo/
├── frontend/                  # React application
│   ├── public/
│   │   └── assets/           # Static CSS, JS, images
│   ├── src/
│   │   ├── components/       # Reusable UI components (header, footer, cards, etc.)
│   │   ├── helper/           # Utility components (animations, preloader, scroll)
│   │   ├── pages/            # Page-level components
│   │   │   ├── HomePageOne.jsx
│   │   │   ├── ShopPage.jsx
│   │   │   ├── CartPage.jsx
│   │   │   ├── CheckoutPage.jsx
│   │   │   ├── ProductDetailsPageOne.jsx
│   │   │   ├── AccountPage.jsx
│   │   │   ├── WishlistPage.jsx
│   │   │   ├── VendorPage.jsx
│   │   │   ├── BlogPage.jsx
│   │   │   └── ...
│   │   ├── App.js            # Root component with routing
│   │   └── index.js          # Entry point
│   └── package.json
├── documentation/            # Project documentation site
├── scripts/                  # Catalog import and Valkey seed scripts
├── infra/                    # AWS CDK app: S3 + CloudFront deployment
└── README.md
```

## Hackathon Challenge Areas

Teams will implement backend subsystems using Valkey:

| Subsystem | Description |
|-----------|-------------|
| User Authentication | Login, registration, session management |
| Catalog | Product catalog with DocumentDB |
| Shopping Cart | Cart management with coupon support |
| Trending Products | Track and display trending items |
| Ads | Advertisement placement and targeting |
| Full-Text Search | Product search with Valkey Search |
| Vector Similarity Search | Semantic product search |
| Analytics | Metrics with Prometheus |
| Observability | Logging and tracing with OpenSearch |
| Checkout | Order processing with inventory tracking |
| Delivery | Delivery tracking with geolocation |
| Rate Limiting | API rate limiting |
| Real-time Recommendations | Personalized product suggestions |
| Agentic Search | AI-powered search experience |

## Connecting to Valkey

Use the [valkey-bundle](https://github.com/valkey-io/valkey-bundle) Docker image to access all Valkey modules:

```bash
docker pull valkey/valkey-bundle:9.2-alpine
docker run -d --name valkey -p 127.0.0.1:6379:6379 valkey/valkey-bundle:9.2-alpine
```

Connect from your backend service:
```
Host: localhost
Port: 6379
```

## Useful Commands

| Command | Description |
|---------|-------------|
| `npm start` | Start development server |
| `npm test` | Run tests once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run build` | Create production build |
| `docker exec -it valkey valkey-cli` | Open Valkey CLI |

## License

This project is open source and available for educational and hackathon purposes.
