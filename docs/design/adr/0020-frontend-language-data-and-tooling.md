# ADR 0020: Frontend language, data and tooling: TypeScript 7, generated API types, router-native data, React Compiler, Biome, Vitest and Playwright

- Status: accepted
- Date: 2026-12-17

## Context

The storefront is plain JavaScript with no linter or formatter, `"name": "my-app"`, no `"type": "module"` (Vite warns that `vite.config.js` is ESM loaded as CommonJS), and test libraries from the React 18 era (`@testing-library/react` 13, `@testing-library/jest-dom` 5, `web-vitals` 2) listed as runtime dependencies. The backend's JSON contracts are Pydantic models (conventions section 9), so the shapes the frontend reads already have one source of truth on the server. Features 19, 20 and 21 add an API client, about 20 adapters, and a staff console, where a typo in a field name is a silent bug.

Current versions on the npm registry (2026-12-17): `typescript` 7.1.2 (the native compiler; rechecked 2026-12-18), `@biomejs/biome` 2.6.11, `oxlint` 1.98.0, `eslint` 10.17.0, `orval` 8.54.0 (no TypeScript compiler dependency), `openapi-typescript` 7.13.0 (needs `typescript` ^5), `@tanstack/react-query` 5.108.8, `zod` 4.6.7, `vitest` 5.1.2, `@testing-library/react` 16.3.3, `@playwright/test` 1.66.0, `@axe-core/playwright` 4.14.1, `msw` 3.0.11, `babel-plugin-react-compiler` 1.0.0, `@rolldown/plugin-babel` 0.3.2, `@vitejs/plugin-react` 6.3.1 (its native Rust compiler option is marked experimental), `web-vitals` 6.2.3, `i18next` 27.2.13, `react-i18next` 18.0.3, `knip` 6.56.2, `size-limit` 14.3.0.

## Decision

- **TypeScript 7 only (7.1.2), strict** (owner decision, 2026-12-18): no TypeScript 5 or 6 anywhere in the toolchain, so every tool must work without the TypeScript JavaScript compiler API (TypeScript 7 exposes it only under `unstable/*`). Adopted file by file: `allowJs` with `checkJs: false` at first, new and touched files in `.ts`/`.tsx`, `noUncheckedIndexedAccess` on. React Router's generated route types (`+types/<route>`) type every `loader`, `clientLoader`, `action` and component. `tsc --noEmit` runs in CI.
- **API types are generated, not written.** The backend publishes its OpenAPI 3.1 document from the Pydantic models (`GET /api/openapi.json`, built in CI from the backend package, not served in production). `orval` 8.54 (`client: 'fetch'`) generates the models and one typed function per operation into `packages/ui/api/generated/`, calling feature 19's `apiFetch` as its `mutator`; `apiFetch` adds `X-CSRF-Token`, maps errors to `ApiError` and handles `401`/`429` exactly as feature 19 section 6 says. A CI job fails when the committed schema differs from the backend's. No runtime schema library on the client: the server validates; forms use the browser's constraint validation plus the server's `422 details`.
- **Data lives in the router.** Route `loader` (build time, prerender) and `clientLoader`/`clientAction` (browser) call the feature 19 adapters; mutations use `<Form>`/`useFetcher`, and React Router revalidates the loaders after each action, so the header's cart badge and the cart page agree without a client cache library. Polling (trending, 10 s) uses `useRevalidator` on an interval; live data uses `EventSource` (features 11, 20). No TanStack Query, Redux or Zustand. Cross-tab cart sync uses `BroadcastChannel` (feature 20).
- **Client state** is React state and context only: the viewer context (currency, locale, consent) in the root route, the in-memory CSRF token in the API client. Nothing secret in `localStorage` (feature 19 section 7).
- **React Compiler 1.0** through Babel (its diagnostics fail the CI build, since Biome has no rule for compiler bail-outs): `@vitejs/plugin-react`'s `reactCompilerPreset` with `@rolldown/plugin-babel` 0.3 and `babel-plugin-react-compiler` 1.0, `compilationMode: 'infer'`. Hand-written `useMemo`/`useCallback` are not added for performance. Switch to the plugin's native `compiler: true` option when it leaves experimental.
- **i18n** uses `i18next` 27 and `react-i18next` 18. Each route namespace supplies UI strings for `en`, `es`, `pt`, `de` and `zh`. Prerendering and the browser use the same regional formatting tags and currency pairs. [Storefront pairs](0016-global-commerce.md#storefront-languages-and-currencies) · [Routing](0018-storefront-rendering-and-routing.md)
- **Lint and format: Biome 2.6** (one binary, lint + format + import sorting) with its React and accessibility rules; `biome ci` in CI. `knip` for dead files, exports and dependencies.
- **Tests**: Vitest 5 + React Testing Library 16 + `@testing-library/jest-dom` 6 for units and components (jsdom), the feature 19 adapter contract tests unchanged; Playwright 1.66 for end-to-end on Chromium, Firefox and WebKit, with `@axe-core/playwright` failing on serious or critical accessibility violations on every public page; `size-limit` and the vitals budgets of ADR 0019. Test libraries move to `devDependencies`.
- **Field metrics**: `web-vitals` 6 reports LCP, CLS and INP to `POST /api/events/vitals` only with the `analytics` consent (feature 17/07), aggregated by feature 08; never to a third party.
- **Project hygiene**: `"type": "module"`, `"name": "valkey-market-storefront"`, `"engines": {"node": ">=22.22.0"}` (React Router 8's floor; CI uses the Node 22 LTS image), `npm ci` with the lock file, Renovate-style weekly dependency updates through Dependabot on the existing GitHub workflow.

## Alternatives considered

| Option | Why not |
|--------|---------|
| Stay on JavaScript with JSDoc types | Cheaper today, but adapters, generated API types and router-generated route types are where TypeScript pays; JSDoc can't consume generated API types as comfortably. |
| `openapi-typescript` + `openapi-fetch` | The first choice in this ADR; `openapi-typescript` 7.13 needs the TypeScript 5 compiler API, which conflicts with the TypeScript-7-only decision. Revisit if it supports TypeScript 7. |
| TanStack Query for server state | Excellent cache, but it duplicates what router loaders, actions and revalidation already do here, and adds a second place where data lives. |
| Zod (or Valibot) schemas on the client | Duplicates the Pydantic validation; generated types catch contract drift at build time, and the server's `422` is the source of truth for form errors. |
| ESLint 10 + Prettier | More plugins, two tools and two configs; Biome covers the rules this codebase needs. `oxlint` is equally fast but has no formatter. |
| Jest | The repository already moved to Vitest with Vite; the docs that still say Jest are corrected (conventions section 11, ADR 0014, ci-cd.md). |
| MSW for API mocks in component tests | Feature 19 already stubs `fetch` with recorded backend responses inside the adapter contract tests; one approach is enough. |

## Consequences

- Contract drift between Flask and React fails CI instead of production.
- The migration is gradual: the JavaScript components keep working while routes move to `.tsx` (issue 30/01 onwards).
- Fewer dependencies: no query cache, no state library, no validation library, one lint tool.
- The backend gains a small task: emit `openapi.json` from the Pydantic models (issue 30/01 records it for 00-platform/01).

```mermaid
flowchart LR
  PY[Pydantic models, Flask] -->|CI: export| OA[openapi.json]
  OA -->|orval, client fetch| TS[packages/ui/api/generated]
  TS --> CL[apiFetch mutator: CSRF, ApiError, 401/429]
  CL --> AD[feature 19 adapters: mock and api]
  AD --> LD[route loader, clientLoader, clientAction]
  LD --> UI[Route components, React Compiler]
  CI{{CI: tsc, biome ci, knip, vitest, playwright + axe, size-limit}} -.gates.-> UI
```
