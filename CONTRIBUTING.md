# Contributing to ValkeyMarket

Thanks for helping. This project is designed before it is built: almost every decision already has a written design, and each piece of work is an issue draft that lists its tests first. Contributions follow that path.

## Find something to work on

1. Read [docs/design/README.md](docs/design/README.md) for the architecture and the reading order, and [docs/design/decision-log.md](docs/design/decision-log.md) for what has been decided and why.
2. Pick an issue from the GitHub issues or from the drafts in [docs/issues/](docs/issues/). Each draft has a milestone, its dependencies (`depends_on`) and an estimate; [critical-path.md](docs/design/critical-path.md) shows what is ready to start. Start one only when everything in its `depends_on` is merged.
3. Read the feature design it links to (`docs/design/features/NN-*.md`) and [conventions.md](docs/design/conventions.md), which is authoritative: versions, where data lives, the Valkey key registry, verified Valkey command forms, security rules and code conventions.

## Work test-first

Every issue lists **Tests to write first (red)**, then **Implementation (green)**:

1. Commit the tests on their own and show them failing (the commit or its CI run).
2. Implement until they pass.
3. Integration tests run against real containers (`valkey/valkey-bundle:9.2-alpine`, `postgres:18`, RustFS, FalkorDB) through testcontainers. Don't mock Valkey or PostgreSQL; mock only third parties (payment provider, LLM, email).

Run the checks before you push:

```bash
cd frontend && npm test && npm run build
cd backend && uv run pytest
scripts/docs/check-design.sh      # when you change anything under docs/
```

## Change a design

Designs change in the same pull request as the code that needs the change, never silently:

- **A new Valkey key, ID domain or setting** goes into the registry in [conventions.md](docs/design/conventions.md).
- **A new table or column** goes into [schema.sql](docs/design/schema.sql), before the `-- Transactional outbox` section so the `touch_row` trigger loop picks it up.
- **A new or changed decision** gets an ADR in [docs/design/adr/](docs/design/adr/) (or an amendment to one), an entry in [diagrams.json](docs/design/diagrams/diagrams.json) for a new ADR, and a row in the [decision log](docs/design/decision-log.md).
- **New work** is an issue draft in `docs/issues/NN-feature/NN-slug.md` with front matter (`title`, `labels`, `milestone`, `depends_on`, `estimate`) and the five sections: Context, Tests to write first, Implementation, Acceptance criteria, Out of scope. A draft may not depend on one in a later milestone.
- After changing an `estimate` or `depends_on`, regenerate the schedule: `scripts/plan-schedule.sh --start 2026-12-14 --devs 3 --write`.
- `scripts/docs/check-design.sh` must pass: every Mermaid diagram renders, `schema.sql` and `reference-data.sql` apply to `postgres:18`, Python snippets parse, and every `depends_on` exists.

## Code conventions

- Backend: Python 3.14, Flask, one blueprint per feature under `backend/src/shop/features/<name>/`; Valkey through the GLIDE sync client wrappers in `clients/`. Money is always `{"amount": <integer minor units>, "currency": "<ISO 4217>"}`; IDs in the API are `<domain>:<uuidv7>`.
- Frontend: keep mock mode working; it is the offline demo on CloudFront. The target stack is in ADRs [0018](docs/design/adr/0018-storefront-rendering-and-routing.md) to [0021](docs/design/adr/0021-staff-console-separate-origin.md).
- Scripts: Bash with [`gum`](https://github.com/charmbracelet/gum) for output, prompts and spinners.
- Secrets live in `.env` files, which are gitignored; add placeholders to the matching `.env.example`.
- Use inclusive language: allowlist and denylist, primary and replica.

## Commits and pull requests

- Work on a branch, not on `main`.
- Sign off every commit (`git commit -s`): the `Signed-off-by` line certifies the [Developer Certificate of Origin](https://developercertificate.org/).
- Write commit subjects that say what changed ("Serve active storefront products by slug from Valkey").
- In the pull request, link the issue, say which tests you added, and list any design file you changed.

## Report a problem

Open a GitHub issue with what you did, what you expected and what happened. Never put details of a security vulnerability in a public issue. Open an issue titled "Security contact request" with no details, and a maintainer will reach out privately.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
