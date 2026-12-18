# Frontend

React 18 storefront built with Vite.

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
