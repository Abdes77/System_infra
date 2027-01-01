# TUI01 part B: eighth merge of main (a2562ec47d, 1 January 2027)

What came: T15I (#334), posting of invoices. It touches no page of this track and nothing of sign-in.

| File | What was done |
| --- | --- |
| `packages/runtime/src/data/cache.ts`, `index.ts` | both sides: main's `calculationPrefix` and `invoicing.ts`, our `restReads` and `live/` exports |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | both sides, main's part first |
| `autobuild/kpi.json` | main's reading of K6, the later one |

Read by script: no line of either side is missing in the documents, every text key of both sides is in both catalogs.

The rest between the two factors of a sign-in: main's new invoice reads use `useQuery` on the runtime's own client and `pollEvery`, so they wait like the others; its four changes go through `askFor`. Nothing was needed for it.
