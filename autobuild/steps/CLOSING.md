# Notes for the closing merge of main (for the track session)

- Before it: `git show origin/claude/final-build-tads-c:autobuild/reports/TADSS00.md`, TADS's merge notes for TADY. Where both meet, TADS's `share-port.ts` stays (it has `look`).
- After it, before any run (order 250): `git diff <merged> origin/main --stat`, and for each file that was in conflict the lines removed from main's side; each is explained or put back.
- `packages/server/test/isolation/world.ts`: main's version whole, `fingerprint` too (orders 255, 270); this track changes nothing there.
- The four `ads_*` tables stay `keep`: counts are main's plus 4. New counters, limits or kinds of main's lists: compare `packages/db/test/tenant-tables.test.ts`, `connectors/uses.ts`.
- Rebuild erp_test, then the WHOLE of packages/server's tests from the root (new required input `calendarBusy`; field type `legalEntity`).
- `pnpm kpi:k1` only with `--gate`. `pnpm test:e2e` in full.
- The ready message lists: fast-check repairs (amounts, shared, spend-open), rows in UI_DEFERRED.md (none), the review look-back (20 looked at, 0 again), findings TADY-F1 onwards, the open point of TADYS01 (`tenant_fn.restore_swap` does not refuse `ads_funds`), the Deploy line.
