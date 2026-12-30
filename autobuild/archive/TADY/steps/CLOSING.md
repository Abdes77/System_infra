# Notes for the closing merge of main (for the track session)

- Before it: `git show origin/claude/final-build-tads-c:autobuild/reports/TADSS00.md`, TADS's merge notes for TADY. Where both meet, TADS's `share-port.ts` stays (it has `look`).
- After it, before any run (order 250): `git diff <merged> origin/main --stat`, and for each file that was in conflict the lines removed from main's side; each is explained or put back.
- `packages/server/test/isolation/world.ts`: main's version whole, `fingerprint` too (orders 255, 270); this track changes nothing there.
- The four `ads_*` tables stay `keep`: counts are main's plus 4. New counters, limits or kinds of main's lists: compare `packages/db/test/tenant-tables.test.ts`, `connectors/uses.ts`.
- Rebuild erp_test, then the WHOLE of packages/server's tests from the root (new required input `calendarBusy`; field type `legalEntity`).
- `pnpm kpi:k1` only with `--gate`. `pnpm test:e2e` in full.
- The ready message lists: fast-check repairs (amounts, shared, spend-open), rows in UI_DEFERRED.md (none), the review look-back (20 looked at, 0 again), findings TADY-F1 onwards, the open point of TADYS01 (`tenant_fn.restore_swap` does not refuse `ads_funds`), the Deploy line.
- TADYS14b adds migration 4109_ads_funding_alarms.sql (tenant, one additive column): it belongs in the Deploy line of the ready report, with 4105 to 4108.
- Orders up to 429 read (main dcf8366bc): browser suites only in the container's normal network (412, 418); KINB9 red: record line 166 (missing outcomes) or 215 (time), change nothing (398); K1 cases with a 5 s limit are known on slow machines, state both K1 results (381, 402, 413); Stripe's decimals table (232, 236): compare with our amounts at the merge; order 422 (a paid session is applied before anything is compared, billing/events.ts): not our file, but check that our sync decides by customer and charge row, never by metadata alone.
- Migration numbers for TADYS15 onward: 4172 to 4176, NOT 4130 to 4134 (corrected 22:26 UTC, orders 445, 446; given by the chain session, 24 Dec 21:45 UTC): additive, only TADY's own tables, not dependent on 4110-4126; name it in the Deploy line; one line to @parent when written.
- Ready report also says: amounts go through `currencyDigits` of `@erp/money`, never a division by 100; at the merge use the one table of pull request 216. TADY-F7 (surcharges) and order 648 (price before paying) are not built here.
