# TADSS07a · Contract copy, funds port, clock, pages

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: TADSS02a, TADSS06, TADSS19a, TADSS25a and any one database step (TADSS03a to TADSS05c). It owns no shared file.
- Requirements: Q41.1101, Q41.1102, Q41.1106, Q41.1110. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1101
  Q41.1102 Q41.1106 Q41.1110`

## Outcome

The types every later step is written against exist in this track's folder, and the differences between the spec and the two running
tracks are written down where every later builder finds them. Nothing uses the files yet.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/specs/part-41/wire.ts.txt (copied, not read whole; `Paged<T>` is all you need of it)
- docs/design/part-41.md lines 2244 to 2290 (the port)
- packages/ads-wire-linkedin/test/contract-copy.test.ts (the pattern of a copy test)
- packages/money/src/fiscal.ts (`localDay`, `isTimeZone`: reuse them)

## Owns

- packages/server/src/advertising/wire.ts, funds-port.ts, core/clock.ts, sync/pages.ts
- packages/server/test/advertising/{contract-copy,funds-port,clock,pages}.test.ts
- docs/DECISIONS.md: the section `## Final build, track TADS` with the lines below

## Do not change

- A file `transport/…`: it is TADH's and not in `main`. The re-export of `wire-types.ts` is TADSS07b's.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `wire.ts` is the contract file byte for byte (`cp`). The test holds the SHA-256 and compares with
  `autobuild/specs/part-41/wire.ts.txt` and with every `packages/ads-wire-*/src/wire.ts` found by reading the folder.
- `funds-port.ts`: the text of design 14.8 (the same as TADY's Q41.523), comments included, plus the two functions: a module
  variable, `registerFundsPort` replaces it, `fundsPort` answers it or null. TADY (step TADYS09b, not built on 22 December 2026)
  writes the same file; the later merged keeps one. The test keeps the block as a string and compares without white space, commas
  and semicolons, which the formatter moves. If `main` already has the file, change nothing and say so.
- `core/clock.ts`: `adsNow(): string` (UTC instant) and `setAdsClockForTests(now: string | (() => string) | null)`, which throws
  unless `APP_ENV=test`; `localDayOf(instant, timeZone)`, `monthOf(day)`, `addDays(day, n)`, `dayStart(day, timeZone)` (the instant
  a local day begins, right at a change of clocks) where `@erp/money` has no such function. The name `set…ForTests` gives such test
  files a module context of their own (`vitest.config.ts`).
- The clock test reads every `.ts` file below `advertising/` except `transport/`, `funds/` and `core/clock.ts`, and
  `tools/ads/platform-switch.mjs` when it exists, for `Date.now`, `new Date()` without an argument and SQL `now()` in a string;
  allowed only on a line with the comment `-- lease` or in `updated_at = now()`. It proves itself with a planted text.
- `sync/pages.ts`, generic and pure of any door: `readPages<T>(input: { cursor: string | null; pages: number; read(cursor):
  Promise<Paged<T>>; take(items: T[], cursor): Promise<void>; more(): boolean }): Promise<PagesResult>` with `PagesResult` `{ state:
  'complete' | 'again' | 'too_large'; cursor; pages; afterMs }`. An empty page with a cursor goes on; the same cursor back is
  `again` after 5,000 ms and does not call `take` twice for one page; `more()` false (time is up) or 200 pages in a run is `again`
  at once; 5,000 pages in one list is `too_large`. The caller raises the alarm.
- **DECISIONS lines** (`- TADSS07a: …`), the list below in your words, one line each.

## Differences between the spec and the running tracks (read 22 December 2026)

TADK stood at `b5b0d133` (15 of 25 steps), TADH at `69885049` (15 of 21), TADY at `cbaad817`. TADSS01 checks each again after the
merge.

1. **Database names.** TADH's `packages/db/src/contract.ts` has `AdsPlatformKey` (six keys). The free steps type a platform as
   `string` there (the tables check it); TADSS05d changes that to `AdsPlatformKey`.
2. **Alarms.** The code list is a check of `platform.ads_alarms` and the type `AdsAlarmCode`, not the function, and a row wants a
   tenant and one of six platforms. `ads_alarm_note` therefore grows by a migration of its own, `4118` (TADSS05d), not in `4115`.
3. **Migration numbers.** `4115` routes and due; `4116` the permission; `4117` platforms, exposure, failures; `4118` alarm codes;
   `4119` free. The spec has the first and third in one file; split for size and review.
4. **Staff names.** TADH's test wants `advertising.read`, `advertising.money` as the last two of `STAFF_PERMISSIONS`:
   `advertising.manage` stands before them. TADH writes no name into the row `owner` (held by definition), TADY writes both; `4116`
   writes `advertising.manage`.
5. `noteRate({ platform, accountId: null })` stops the **whole platform**: always pass the platform's account id.
6. `sendWire` raises the alarm `wrong_account` itself and may throw `TypeError` for a request it cannot accept; `sendDiscovery`
   raises none.
7. `not_sent` with `platform_stopped`, and `paced` without a time, say 60,000 ms. A feature switched off blocks safety calls too and
   is seen after at most 30 seconds. `registerPlatformStop(check)`: anything but `false` stops, a throw ends the call unsent.
8. The larger request body (up to 6,291,456 bytes) exists since TADHS11, for a request that sets `maxRequestBytes` (`uploadImage`
   only). Every other body stays at 262,144 bytes.
9. `setFakeWire` answers a request only after all checks of the door: a simulated request must pass the second look
   (`transport/accounts.ts`).
10. `managerOf`, `sendManager`, `sendWireAsPage` were not exported yet (TADHS15); `signedInAccounts({ db, connectionId })` answers
    `string[]`.
11. Kernel: `GuardItem.since` has `endDayMoved?: true`; `LiveObject` has `platform`; `largestDaily`, `largestMovableDaily`,
    `largestBudget`, `fundedUntil`, `createSimPlatform` and `test/kad1/` were not built yet (TADKS14 to TADKS17).
12. `itemAfter(item, action, { sentAt, confirmedAt, platform, timeZone })` throws `RangeError` for a broken instant, zone or amount.
13. The guard: an account whose `from` lies after the 1st of the month, or with a figure twice for one day and item, is not
    computable; a figure row whose `itemId` is no listed item is counted as a paused item; more than 256 combinations for one item
    refuse every raise.
14. `total_cap` also refuses while the tenant's accounts stand in two months (TADKS13A): waiting, not a failure.
15. Every `commitChange` needs an event (`packages/db`): topics `advertising.<subject>.changed` beside the four events of Q41.1181.

The plan's own additions, each for a rule that had no place: `ads_changes.wait_reason` (with `month_turn`),
`ads_objects.end_day_moved`, `ads_accounts.booked_through`, the third argument of `ads_exposure_put`, the function
`ads_breaker_open`, `registerManagedAccount(db, actor, input)` instead of `(tx, input)` (a function inside another's transaction
cannot see its rollback), and Q41.1198 as step TADSS18c after the switch, the stops and the figures it needs.

## Done when

- `node autobuild/steps/tads-checks.mjs contract` and `free` pass
- `contract-copy.test.ts`: equal, and a planted copy with one other byte fails
- `funds-port.test.ts`: the text; register, replace, null
- `clock.test.ts`: the two clock changes of Europe/Amsterdam and America/New_York, Pacific/Kiritimati and Pacific/Pago_Pago (26
  hours apart), 29 February; refused outside `APP_ENV=test`; the grep and its planted text
- `pages.test.ts`: empty page with a cursor, same cursor back, 200 pages, 5,000 pages, a page never taken twice, `take` throwing
  leaves the old cursor
- docs/DECISIONS.md holds the fifteen differences and the additions
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/contract-copy.test.ts
  packages/server/test/advertising/funds-port.test.ts packages/server/test/advertising/clock.test.ts
  packages/server/test/advertising/pages.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS07a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- `binding.ts`, `core/alarm.ts`, package lines (TADSS05d, TADSS07b); a caller of any file here.

## Review

By an agent that did not see the work, on Opus at high effort. Compare the port with the design word by word; try to make
`readPages` lose or repeat a page. A reviewer does not run the full `pnpm verify` (contract section 1).
