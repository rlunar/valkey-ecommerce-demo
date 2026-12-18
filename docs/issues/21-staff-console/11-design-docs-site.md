---
title: "[Staff] Design docs at staff.domain.example/docs: ADRs, features, issues, schedule and decision log rendered at deploy"
labels: [frontend, docs, feature:staff-console, tdd]
milestone: "M6 Complete shop"
depends_on: ["21-staff-console/10-staff-distribution-and-edge-auth"]
estimate: 3
start: 2027-10-07
due: 2027-10-11
---
## Context

[Feature 21 section 12](../../design/features/21-staff-console.md#12-design-docs-at-docs), [ADR 0021](../../design/adr/0021-staff-console-separate-origin.md). Staff read every design decision behind the staff sign-in. Git stays the source of truth; the site is rebuilt from the deployed commit.

## Tests to write first (red)

- [ ] `staff/docs-build.test.ts`: every Markdown file under `docs/design/` and `docs/issues/` produces one HTML page at its `/docs/...` path (table in section 12); the index lists every ADR and feature.
- [ ] `test_relative_links_rewritten`: `../adr/0018-...md` becomes `/docs/adr/0018`; a link to a missing file fails the build with the source file and line.
- [ ] `test_mermaid_blocks_become_svg`: every `mermaid` block is an inline `<svg>` (Mermaid CLI 12.2.0); no page loads a script except `/docs/diagrams`.
- [ ] `test_raw_html_escaped`: a Markdown file containing `<script>` renders it as text.
- [ ] `test_issue_front_matter_header`: an issue page shows milestone, dependencies (as links), estimate, start and due.
- [ ] `test_footer_shows_commit`: every page shows the deployed commit's short SHA and date.
- [ ] Playwright against the built folder with the staff CSP: no CSP violation on `/docs`, `/docs/decisions`, one ADR, one issue and `/docs/diagrams`; axe passes.

## Implementation (green)

- [ ] `staff/scripts/build-docs.mjs`: front matter parsing, `marked` 18.4.2 with raw HTML escaped, Mermaid CLI pre-rendering, link rewriting, shared layout with table of contents, output to `staff/build/docs/`.
- [ ] Copy `docs/design/diagrams/` to `/docs/diagrams/` unchanged.
- [ ] `docs.read` permission for every staff role (section 7.1); a "Docs" item in the console nav.
- [ ] The staff deploy runs the docs build after `scripts/docs/check-design.sh` passes, so the site never shows docs that fail validation.

## Acceptance criteria

- [ ] A signed-in staff member can open `/docs/decisions` and follow every link to the ADR or issue it names.

## Out of scope

Full-text search over the docs; editing docs in the browser; a public copy of the site.
