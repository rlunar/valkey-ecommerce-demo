---
title: "[Global] Storefront language and currency pairs, localized prices and consent"
labels: [backend, frontend, feature:global, tdd]
milestone: "M3 Search and discovery"
depends_on: ["17-global-commerce/01-reference-data-and-config", "17-global-commerce/02-money-and-fx", "17-global-commerce/03-viewer-context", "17-global-commerce/07-consent", "02-catalog/02-catalog-read-api", "30-frontend-platform/02-react-router-framework-mode", "30-frontend-platform/06-styles"]
estimate: 3
start: 2027-04-15
due: 2027-04-19
---
## Context

Use one shopper preference for language and currency throughout the mock and API storefronts. It drives the header, translated UI strings, price formatting and API requests. The static catalog stores prices in whole rupees. [Storefront pairs](../../design/adr/0016-global-commerce.md#storefront-languages-and-currencies) · [Feature 17, section 5.12](../../design/features/17-global-commerce.md#512-frontend-plan-issue-1709)

## Tests to write first (red)

- [ ] `money.test.js` formats a minor-unit quote in each of USD, MXN, BRL, EUR and CNY with the corresponding regional tag and API exponent. A quote in another currency produces the price-unavailable state. The Chinese selector label is RMB and the formatter receives CNY.
- [ ] `config.test.js` resolves the pair from the public URL or a supported saved preference. Test an explicit Chinese URL with a saved German preference, an obsolete Japanese preference, and a response advertising additional API currencies. Verify US English/USD for an unsupported saved preference and Mexican Spanish/MXN after choosing Español.
- [ ] `LocaleSwitcher.test.js` checks the exact five language/currency choices on mobile and desktop, keyboard selection, persistence after reload and the matched API headers. Switching on a product page preserves its slug, query, fragment and cart lines and refreshes its quote. A signed-in user saves both fields in one preferences request.
- [ ] `ConsentBanner.test.js`: shown when `__Host-consent` is missing or its `v` differs from `consentPolicyVersion`; hidden after a choice; "Reject all" and "Accept all" both call `POST /api/consent`; the footer link reopens it.
- [ ] Each shipped language has the same UI translation keys, sets its regional HTML `lang` and uses left-to-right layout. Keep the reusable RTL stylesheet test as a separate synthetic fixture.
- [ ] `catalog.test.js`: the static catalog bridge multiplies whole rupees by 100 and the cart totals in `shop.test.js` still pass with minor units.
- [ ] Existing suites `App.test.js`, `helper/shop.test.js`, `helper/catalog-data.test.js` stay green.

## Implementation (green)

- [ ] Share the five ADR 0016 pairs between the header, routing, price formatters and prerender build. Check that the release configuration contains those five languages and reject an unrecognized locale. API currency metadata supplies exponents and availability. Extra entries in the API response cannot create a new selector option.
- [ ] New: `src/helper/money.js`, `src/helper/config.js`, `src/components/LocaleSwitcher.jsx`, `src/components/ConsentBanner.jsx`, `src/helper/i18n.js`, `public/assets/css/bootstrap.rtl.min.css` (copied from the installed `bootstrap` 5.3.9 `dist/css`).
- [ ] Changed: `src/index.js` (providers), `src/helper/catalog.js` (replace `formatPrice`, static bridge to minor units), `src/helper/shop.js` (remove `FREE_DELIVERY_FROM`, `DELIVERY_FEE`, `GST_RATE`; `DEMO_RULES` for static mode), `src/components/CartSection.jsx`, `ShopSection.jsx`, `WishListSection.jsx`, `ProductDetailsView.jsx` (use `formatMoney`), `HeaderOne.jsx`, `HeaderTwo.jsx`, `HeaderThree.jsx` (replace the dummy language and currency state), `DeliveryOne.jsx`, `PromotionalThree.jsx`, `ShippingOne.jsx`, `ShippingTwo.jsx`, `ShippingThree.jsx`, `TopVendorsOne.jsx`, `VendorsList.jsx`, `FooterOne.jsx` (no fixed rupee or Hyderabad text), `Checkout.jsx` (country, region, postal code, phone fields with `postalCodeRegex` and per-field server errors), `public/index.html` (stylesheet `id`).
- [ ] Packages (versions from the npm registry on 2026-12-03): `i18next` 27.2.10, `react-i18next` 18.0.3. Everything else is built in: `Intl.NumberFormat`, `Intl.DisplayNames`, `Intl.PluralRules`.
- [ ] Provide the English, Spanish, Portuguese, German and Simplified Chinese strings for every shopper-facing route namespace. When a catalog translation is missing, render the English product text with the selected regional formatting.

## Acceptance criteria

- [ ] No component formats a price with a fixed currency or a fixed locale.
- [ ] Selecting one of the five pairs updates labels and prices together, survives reload and preserves the cart.
- [ ] The Vitest suite covers all five storefront choices in mock and API modes.
- [ ] The static adapter converts the seed price to the selected currency using its demo rates. An API response carrying only the INR base price cannot create a storefront offer or purchase action.

## Notes

- Show the currency label next to the native language name so dollar and peso choices are distinguishable. Use ISO codes for money in the API and structured offers.
- Mark machine-translated catalog text and offer a link to the original English product.

## Out of scope

Checkout API wiring (feature 10), catalog translation production (17/12), currency-aware price filtering (06/03) and server-side rendering.
