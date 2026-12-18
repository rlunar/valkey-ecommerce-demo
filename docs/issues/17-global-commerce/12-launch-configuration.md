---
title: "[Global] Five storefront languages, paired currencies and translated catalog content"
labels: [backend, feature:global-commerce, i18n, tdd]
milestone: "M3 Search and discovery"
depends_on: ["17-global-commerce/01-reference-data-and-config", "17-global-commerce/02-money-and-fx", "02-catalog/04-product-writes", "06-full-text-search/07-language-indexes"]
estimate: 4
start: 2027-04-02
due: 2027-04-07
---
## Context

Serve prices for the five storefront pairs and support catalog translations for Spanish, Portuguese, German and Simplified Chinese. English is the source language. The checkout address determines which shipping and tax rules apply. [Storefront configuration](../../design/adr/0016-global-commerce.md#storefront-languages-and-currencies)

## Tests to write first (red)

- [ ] `test_launch_reference_data` checks a fresh quote for USD, MXN, BRL, EUR and CNY and an INR rate for converting the seed catalog. Each enabled shipping country (DE, FR, IN, JP and MX) has a country-level tax row, a shipping rate and an enabled settlement currency.
- [ ] `test_fx_sync_covers_launch_currencies` loads the catalog and storefront rates through the FX adapter, including the EUR pivot. A missing required rate is reported by currency code.
- [ ] `test_locale_resolution_launch` maps en-US, es-MX, pt-BR, de-DE and zh-CN to en, es, pt, de and zh. An unsupported language resolves to English, and an explicit supported locale takes precedence over the browser header.
- [ ] `test_mx_checkout_totals`: an order shipped to MX in MXN uses IVA 16% inclusive (`tax_amount = (base*1600 + 5800)//11600`), and the order satisfies the `orders` CHECK.
- [ ] Run `test_machine_translation_job` for each target language using a scripted `FakeLLM`. Verify the product and category translation rows carry the requested locale and `machine_translated = true`. Repeating the job with the same English text is idempotent per item and locale.
- [ ] `test_translation_output_is_validated`: output that is empty, longer than 4x the input, or contains markup or a prompt-injection marker is rejected and the product keeps no `es` row (the API falls back to English).
- [ ] `test_reviewed_translation_is_not_overwritten`: a row with `machine_translated = false` is never replaced by the job.
- [ ] `test_spanish_search_launch`: after seeding, `idx:products_es` finds a product by its Spanish name, with and without accents (`camara` and `cámara`).
- [ ] `test_api_marks_machine_translation`: product detail in `es` returns `"translation": {"locale": "es", "machine": true}` for a machine row and `false` after review.

## Implementation (green)

- [ ] `clients/llm.py`: OpenAI-compatible chat client (`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, timeouts); feature 14 reuses it.
- [ ] `jobs:translate` handler: prompt that treats product text as data, asks for JSON `{name, shortDescription, description, features[]}`, validates with Pydantic, writes through the catalog write service (outbox event, so the projector builds `product_i18n` and any configured language search document).
- [ ] Run `flask translate backfill --locale <language> [--limit N]` for each of `es`, `pt`, `de` and `zh`. Each job fills missing product and category translations for its language and preserves reviewed rows.
- [ ] Admin endpoint `POST /api/admin/translations/<productId>/<locale>/approve` sets `machine_translated = false`.
- [ ] `.env.example`: `ENABLED_LOCALES=en,es,pt,de,zh`, `SEARCH_LANGUAGES=en,es`, `DEFAULT_LOCALE=en`, `DEFAULT_CURRENCY=USD`, `REPORTING_CURRENCY=EUR`.

## Acceptance criteria

- [ ] A fresh dev stack serves all five storefront languages and can quote their paired currencies. Catalog base and shipping currencies do not add choices to the storefront.
- [ ] The backfill covers the 408 seed products and 48 categories for each of the four target languages. Record machine-generated rows as awaiting review.
- [ ] A missing catalog translation falls back to English while the interface and price retain the selected storefront pair.

## Out of scope

Human review of translations, additional storefront pairs and changes to shipping coverage.
