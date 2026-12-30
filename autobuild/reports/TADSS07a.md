STATUS: DONE

TADSS07a: contract copy, funds port, clock, pages, terms. Nothing uses the files yet.

Verify: exit 0 in 1591 s (1555 test files, 59306 tests)

## Done when

- `tads-checks.mjs contract` and `free`: `tads-checks contract: ok`, `tads-checks free: ok`.
- `contract-copy.test.ts`: the server copy and every `packages/ads-wire-*/src/wire.ts` equal the contract file and the known SHA-256; a planted copy with one other byte is refused. In the step's test run (below).
- `funds-port.test.ts`: the text against design 14.8 and against the source; null, register, replace. Same run.
- `clock.test.ts`: the clock changes of Europe/Amsterdam and America/New_York, Pacific/Kiritimati and Pacific/Pago_Pago, 29 February, a skipped and a doubled midnight; refused outside `APP_ENV=test`; the scan and its planted text. Same run.
- `pages.test.ts`: empty page with a cursor, same cursor back, 200 pages, 5,000 pages, no page taken twice, `take` or `read` throwing leaves the old cursor. Same run.
- `terms.test.ts`: versions; ready outside production, refused in production without the variable, accepted with `1` only; every key has its values; the text holds the fee given. Same run.
- `docs/DECISIONS.md`: section `## Final build, track TADS` with the fifteen differences, the additions and this step's choices.
- `tads-checks.mjs tests` of the five files: `Test Files 5 passed (5)`, `Tests 47 passed (47)`, `tads-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok` (exit 0; typecheck 40/40 tasks; check ran all 37 checks and selftests). `tads-checks.mjs scope`: `tads-checks scope: ok`. Lint and the five tests were run again after the last two wording edits of the terms; the full run came after all edits and covers typecheck, lint and check.
- `tads-checks.mjs save TADSS07a`: the Verify line above; record in `autobuild/reports/TADSS07a.verify.json`.

Rule 14: reused `localDay` of `@erp/money`; `addDays` and `startOfLocalDay` of `@erp/scheduling` (already a server dependency) for the clock; `refusalApplies` of `domain.ts` for "production"; the catalog pattern of `inbox/text.ts` and `connectors/text.ts`; `Paged<T>` of the contract. `main` has no `funds-port.ts`, so it was written here. No new package; no registry search (nothing generic beyond the above).

Provides: all paths below `packages/server/src/advertising/`.
- `wire.ts`: the contract types.
- `funds-port.ts`: `FundsPort`; `registerFundsPort(port: FundsPort): void`; `fundsPort(): FundsPort | null`.
- `core/clock.ts`: `adsNow(): string`; `setAdsClockForTests(now: string | (() => string) | null): void`; `localDayOf(instant: string, timeZone: string): string`; `addDays(day: string, n: number): string`; `monthOf(day: string): string`; `dayStart(day: string, timeZone: string): string` (UTC instant). An instant needs `Z` or an offset.
- `sync/pages.ts`: `readPages<T>({ cursor, pages, read(cursor), take(items, cursor), more() }): Promise<PagesResult>`, `PagesResult = { state: 'complete' | 'again' | 'too_large'; cursor: string | null; pages: number; afterMs: number }`; `PAGES_PER_RUN`, `PAGES_PER_LIST`, `NOT_READY_WAIT_MS`. `take` gets the cursor AFTER the page (null: last page); store both in one change. `pages` is the total of the list over all runs: pass it back with `cursor`, and start a new list with `{ cursor: null, pages: 0 }`. On `too_large` the caller raises the alarm.
- `core/terms.ts`: `TERMS_NUMBER` (1); `termsVersion(feeBp: number): string`; `termsReady(env = process.env): boolean`; `termsText(feeBp: number): string[]`.
- `text.ts`: `advertisingText(key: string, vars?): string`.

Size: about 270 code lines (without the 470-line copy of `wire.ts`) + about 500 test lines.

Deviations:
- `termsText(feeBp)` is one export more than the brief lists: the paragraphs in the order shown.
- The catalog has about 450 words.
- The terms keep "You never pay more than your budget and the fee." for managed accounts only, with "Tax comes on top." beside it: for a connected account the platform bills the tenant.
- The terms also hold the order and the permission to accept a platform's terms (HUMAN_TODO 41-11 lists both), a higher fee needing new acceptance (A22) and "no political advertising" (Q41.17). Please read these beside the design in review.
- The clock test scans with patterns after dropping comments, not with a parser: TypeScript 7 has no parser to import. It also catches `Date()` and SQL `current_timestamp`, `clock_timestamp()` and their kin.
- A not-ready answer of `readPages` counts towards the 5,000 pages, so a stuck list ends in an alarm. A list whose cursors go in a longer circle (A, B, A) is not detected as such; it ends `too_large`.

Skipped: none. No live check in this step; docs/HUMAN_TODO.md is TADSS33's.

For `autobuild/UI_DEFERRED.md` (written by the track's later step): TADS, TADSS07a, the screen that asks for the terms must show every paragraph of `termsText(feeBp)` in order, including the note that no lawyer has checked them and LinkedIn's two texts (not political advertising; no discrimination), before `advertising.start` is called with `termsVersion(feeBp)`; the fee comes from `advertising.budget.get`.
