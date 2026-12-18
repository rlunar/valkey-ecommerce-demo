---
title: "[Frontend] Toolchain: React 19.3, TypeScript 7, Biome, knip, ESM package, current test libraries"
labels: [frontend, feature:frontend-platform, tdd]
milestone: "M1 Platform and auth"
depends_on: []
estimate: 2
start: 2027-01-20
due: 2027-01-21
---
## Context

[Feature 30](../../design/features/30-frontend-platform.md) section 1, [ADR 0020](../../design/adr/0020-frontend-language-data-and-tooling.md). `package.json` is `my-app` without `"type": "module"` (Vite warns that `vite.config.js` is ESM loaded as CommonJS), React 18.2, test libraries from the React 18 era listed as runtime dependencies, no linter or formatter.

## Tests to write first (red)

- [ ] `npm test` passes on React 19.3.1 with `@testing-library/react` 16.3.3 and `@testing-library/jest-dom` 6 (fix the tests that relied on React 18 behaviour, not the assertions).
- [ ] CI step `npx tsc --noEmit` passes with `strict`, `allowJs`, `checkJs: false`, `noUncheckedIndexedAccess` and one converted file (`app/helper/currency.ts`) to prove the setup.
- [ ] `npx biome ci .` passes; a deliberately unused import in a scratch commit fails it.
- [ ] `npx knip` reports no unused dependency (it will list the plugins removed later in issue 04 as used until then: record the baseline in `knip.json` ignores with a link to issue 04).

## Implementation (green)

- [ ] `package.json`: `"name": "valkey-market-storefront"`, `"type": "module"`, `"engines": {"node": ">=22.22.0"}`; React and React DOM 19.3.1, `@types/react` 19.3; test libraries, `web-vitals` (now 6.2.3) placement: `web-vitals` stays a dependency, testing libraries move to `devDependencies`.
- [ ] `typescript` 7.1.2 as the only TypeScript (no 5.x or 6.x in `npm ls typescript`; check that `knip`, Biome and React Router typegen work with TypeScript 7 alone; a tool that needs an older compiler is replaced, not pinned beside it, ADR 0020), `tsconfig.json` (target ES2022, `moduleResolution: bundler`, `jsx: react-jsx`, paths `~/*` → `app/*`).
- [ ] `@biomejs/biome` 2.6.11 with `biome.json` (formatter on, recommended + a11y + React rules); format the codebase in one commit, listed in `.git-blame-ignore-revs`.
- [ ] `knip` 6.56.2 with `knip.json`.
- [ ] Scripts: `typecheck`, `lint`, `format`, `knip`; `.nvmrc` with `22`.
- [ ] React Compiler through `reactCompilerPreset`, `@rolldown/plugin-babel` 0.3.2 and `babel-plugin-react-compiler` 1.0.0 (ADR 0020); `logDiagnostics` on in development.

## Acceptance criteria

- [ ] `npm ci && npm test && npm run build && npm run typecheck && npm run lint` pass on Node 22.
- [ ] No Vite CommonJS warning in the build log.

## Out of scope

Converting components to TypeScript beyond the proof file (done as routes move in issue 02 onwards); the OpenAPI type generation (needs the backend, done in 19-storefront-api/01).
