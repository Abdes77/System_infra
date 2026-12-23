# TADCS09b · When a sale became good or won, and where the scan goes on

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside one of TADCS04, 05a, 06, 10a; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines stand in
  the report).
- Requirements: Q41.1705, Q41.1709. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1705 Q41.1709`

## Outcome

Given a record's history, the imports of its type and the instant the feature began, it is certain which results the sale gets
and with which instants; given a read of the change feed, it is certain where the next one starts and whether something was
missed.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4.2 4.5 4.7 4.27 4.28 4.29 5.wire-shape`
  (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1705, Q41.1709
- `packages/db/src/change-feed.ts` lines 1 to 110 (`readChanges`, `FeedRead`)
- `packages/records/src/contract.ts` lines 476 to 512 (`HistoryEntry`)
- `packages/db/migrations/tenant/0621_imports.sql`

## Owns

- `packages/server/src/advertising/results/moment.ts`
- `packages/server/src/advertising/results/cursor.ts`
- `packages/server/test/advertising/results/moment.test.ts`
- `packages/server/test/advertising/results/cursor.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `moment.ts`: `resultMoments(input): { results: { kind: 'qualified' | 'won'; at: string; madeUp: boolean }[]; counted:
  'imported' | 'no_time' | 'before_start' | 'restored' | null }`. Input: the whole `history` (newest first), the choice field,
  the won option, the qualified options or null, the option now, `startedAt`, the import windows of the type (`importedBy`,
  `beganAt`, `endedAt` or null: default 28).
  - `won`: the newest entry that changed the field **to** `won`, or the creation with that value. `qualified`: the first entry
    that changed it to one of the options. No such entry: `no_time`, no result.
  - An instant before `startedAt`: no result. An entry made by the user of an import of the type, not before its `beganAt` nor
    after its `endedAt` (null: still running): no result of that kind, `imported`; qualified by import and won by hand gives
    `won`.
  - Now `won`: `won` and, by default 7, the `qualified` one. Never qualified by its history: `qualified` one second before
    `won`, `madeUp`. Now a qualified option: `qualified` only. Now anything else: none.
  - A `delete` in the history: no result, `restored`.
- `madeUpInstant(wonAt, originAt)`: one second before `wonAt`, never before the origin; when both fall together, the origin's
  instant.
- `cursor.ts`, no I/O: `startOf(state, now)` → `{ kind: 'first' } | { kind: 'go', from } | { kind: 'gap', why: 'expired' |
  'epoch' | 'above' }`: expired is `now - checkedAt` over 13 days (default 5); `epoch` another than the one stored; above, a
  cursor over the horizon. `afterRead(read, from)` → `{ next, more, stuck }`: with `overflow` the `txid` of the last row, read
  again; without it the horizon; `stuck` when with `overflow` the last `txid` equals `from` (one transaction fills the read): a
  gap too. `onGap(state, why, now)` → the settings to store in one piece: cursor and epoch now, `people_done` false,
  `people_cursor` null, `pass_cursor` begun with `since` = the old `checked_at` (default 5), **or the earlier `since` of a pass
  that has not ended, whose cause `binding` stays too** (default 27).
- `nextScan(waitS, sawChange)` = `sawChange ? 3600 : min(21600, max(3600, 2 * (waitS ?? 0)))`.
- `afterPass(pass, page)` (default 27): by `createdAt`, newest first, 200 a page, at most 10,000; answers which records of the
  page are looked at (`updatedAt` not before `since`; all of them with the cause `binding`, default 35), the next `pass_cursor`,
  and the end: `all` or `cut`. **The age of a record ends nothing.**
- Transaction numbers are `bigint`, in and out as text; never a JavaScript number.

## Done when

- `moment.test.ts`: a table of histories: qualified and won between two scans; won, lost, won again; set by hand after an
  import; qualified before the start and won after; an entry without the field; two changes in one entry; a creation as `won`
- `cursor.test.ts`: overflow twice in a row, one transaction of 5,000 rows, a raised epoch, a cursor above the horizon, 13 days
  and one second, a cursor that stood while runs went on; `nextScan` with null, 0, 3600 and 21600; every gap empties the people
  cursor; the pass at both ends; a sale made 120 days ago and won in the gap is looked at; a second gap in the middle of a pass,
  and one in a pass with the cause `binding`
- over 1,000 generated feeds cut into reads of any size, with and without a transaction that fills a read: none is skipped, or
  `stuck` was reported at that very read; the generator makes both, and the test counts them
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/moment.test.ts packages/server/test/advertising/results/cursor.test.ts`, `node
  autobuild/steps/tadc-checks.mjs attacks TADCS09b`, `node autobuild/steps/tadc-checks.mjs scope TADCS09b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Reading the feed, the records and the imports, and writing rows (TADCS09d).

## Review

By an agent that did not see the work, on Opus at high effort. Find a history that gives a customer from before the switch a
result, and one that takes a result away from a real sale. Find a sequence of reads that skips a row. Do not run the full `pnpm
verify` (section 1).
