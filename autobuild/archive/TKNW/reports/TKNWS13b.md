STATUS: DONE

Done when:
- `pnpm verify`: exit 0 ("verify: ok in 839.5 s").
- Headings: `## Read a tenant's website into facts`, `## Use the knowledge base from a module` (docs/HOWTO.md), `## Final build, track TKNW` (docs/BUILD_REPORT.md), `retrieveKnowledge` in the new "Knowledge base (track TKNW)" section of docs/ARCHITECTURE.md; RUNBOOK section "Knowledge: a website crawl that fails"; HUMAN_TODO item 5.TKNW-1.
- `autobuild/UI_DEFERRED.md`: three `| TKNW | TKNWS13b |` rows (grep count 3), the third names `knowledge.search`.
- `node tools/checks/report.mjs --extras`: "report: ok"; `node tools/checks/owner-docs.mjs`: ok; `pnpm check:licences`: "licences ok: 771 packages".
- `THIRD_PARTY.md`: rows already exist for all six server files (items, sources, crawl, model, extract, retrieve) and the six `packages/knowledge/src` files (categories, text, extract, html, frontier, rank); no row was missing, none added.
- `git diff --numstat HEAD` of the five shared documents: 33/0, 28/0, 16/0, 4/0, 16/0 (no deleted line).

Deviations: none. The HUMAN_TODO item was inserted at the end of section 5, before section 6. The brief's "KPI readings" in BUILD_REPORT are copied from TKNWS12b's report and docs/KPI_LOG.md, not re-measured. The "left for TKNW2" list states what the code does not do (no import writer, one source, HTML only); it is an inference from the code, not from a TKNW2 brief.
Skipped: none. Reuse search: not applicable (documents only).
