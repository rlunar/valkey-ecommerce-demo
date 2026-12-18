# Frontend

React 18 storefront built with Vite.

The approved frontend design pairs English/USD, Spanish/MXN, Portuguese/BRL, German/EUR and Simplified Chinese/RMB. It uses CNY for renminbi in APIs and product offers. The build instructions below describe the current storefront. [Design and regional URL mapping](../docs/design/adr/0016-global-commerce.md#storefront-languages-and-currencies)

```bash
npm install
npm start        # dev server on http://localhost:3000
npm test         # Vitest, run once
npm run build    # production build in build/
npm audit        # should report 0 vulnerabilities
```

Mock features that need no backend (state lives in the browser's localStorage): cart, checkout, order history (`/orders`), delivery tracking with a moving car (`/track`), profile (`/profile`), display currency, and the trending leaderboard on the home page.

Product links use `/p/<stored-slug>`. Spanish product links use `/es/p/<stored-slug>`. Bookmarks with `/product-details?id=<productId>` redirect to the matching product. The default build reads the bundled catalog and supports the demo cart and wishlist.

For live product details, start the catalog API, set `VITE_API_MODE=api` in `frontend/.env` and restart Vite or rebuild. The dev server forwards `/api` to `127.0.0.1:8000`. Production needs the catalog API on the storefront origin. Live detail pages display the price and available stock returned by the API. Purchasing from those pages requires the planned cart integration. [Run the live product API](../README.md#run-the-live-product-api)

### Build the product sitemap

1. Set `PUBLIC_BASE_URL` in `frontend/.env` to the public storefront origin. Local preview defaults to `http://localhost:4173`. The CDK upload replaces that preview origin with the assigned CloudFront origin.
2. Run `npm run build`. Mock mode reads active products from the bundled catalog. API mode reads every page of `/api/products/slugs` from the storefront origin, or from `http://127.0.0.1:8000` when using local defaults. A failed catalog page fails the build.
3. Open `build/sitemap.xml`. It lists each stored slug at the default locale's `/p/<slug>` and under each other enabled locale. The router and sitemap use the same `DEFAULT_LOCALE` and `ENABLED_LOCALES` settings. Entries use the catalog's `updatedAt` for `lastmod` when available. Large catalogs produce a sitemap index and numbered files. `build/robots.txt` points crawlers to the sitemap.

### Preview prerendered product pages

Run `npm run preview` after the production build and open a product URL directly. The build writes a detail `index.html` for every product URL in the sitemap. With JavaScript disabled, the page displays the product name, images, price and availability. Its head includes an absolute canonical URL, links to the other locale versions, Open Graph metadata, and a schema.org Product offer.

In API mode, the build requests each product by its stored slug in the route locale and `DEFAULT_CURRENCY` (default `USD`). The HTML and offer use the currency returned by the API, including its base-currency fallback. In mock mode the build uses the bundled prices and demo exchange rates. After JavaScript starts, the storefront refreshes price and stock for the viewer before enabling any supported cart actions.
