STATUS: DONE

# TADCS09b: When a sale became good or won, and where the scan goes on

The full `pnpm verify` was not run (TADC-common section 1); the track session makes it.

## Done when

- Tables of `moment.test.ts` (qualified and won between two scans; won, lost, won again; by hand after an import; qualified
  before the start and won after; an entry without the field; two changes in one entry; creation as `won`) and of
  `cursor.test.ts` (overflow twice, 5,000 rows in one transaction, raised epoch, above the horizon, 13 days and one second,
  a standing cursor, `nextScan`, the emptied people cursor, the pass at both ends, the 120-day sale, a second gap in a pass
  and in a `binding` pass, 1,000 generated feeds with counts of stuck, whole and filled):
  `node autobuild/steps/tadc-checks.mjs tests .../moment.test.ts .../cursor.test.ts` ->
  `Test Files 2 passed (2)`, `Tests 68 passed (68)`, `tadc-checks tests: ok`.
- `node autobuild/steps/tadc-checks.mjs free` -> `tadc-checks free: ok`.
- `node autobuild/steps/tadc-checks.mjs attacks TADCS09b` -> `tadc-checks attacks: ok`.
- `node autobuild/steps/tadc-checks.mjs scope TADCS09b` -> `tadc-checks scope: ok`.
- `node tools/verify.mjs --only typecheck` -> `verify: ok`; `--only lint` -> `verify: ok`; `--only check` -> `check ok: ...`,
  `verify: ok` (each exit 0).

Rule 14: nothing searched or added. The step is this product's own rules over the record history and `readChanges` of
`main` (types `HistoryEntry` of `@erp/records`); there is no generic piece a library would cover.

Provides:
- `results/moment.ts`
  - `resultMoments(input: MomentsInput): Moments`
  - `MomentsInput { history: readonly HistoryEntry[] (newest first, whole); fieldId: string; wonOptionId: string; qualifiedOptionIds: readonly string[] | null; optionNow: string | null; startedAt: string; imports: readonly ImportWindow[] }`
  - `ImportWindow { importedBy: string; beganAt: string; endedAt: string | null }` (of the sale type only)
  - `Moments { results: ResultMoment[] ('qualified' first); counted: Withheld | null }`, `ResultMoment { kind: ResultKind; at: string; madeUp: boolean }`, `Withheld = 'imported' | 'no_time' | 'before_start' | 'restored'`
  - `counted` can stand beside a result, when the other kind was withheld; the reason of `won` wins. A caller that counts
    sales must look at `results` too.
  - `madeUpInstant(wonAt: string, originAt: string): string`
  - `msOf(instant: string): number` (throws on text that is no instant)
- `results/cursor.ts`
  - `startOf(state: FeedState, now: string): Start`; `FeedState { feed_cursor: string | null; feed_epoch: number | null; checked_at: string | null; epoch: number; horizon: string | bigint }`
  - `Start = { kind: 'first' } | { kind: 'go'; from: string } | { kind: 'gap'; why: GapCause }`, `GapCause = 'expired' | 'epoch' | 'above'`
  - `afterRead(read: ReadShape, from: string | bigint): { next: string; more: boolean; stuck: boolean }`; a `FeedRead` fits
    `ReadShape`. Ask `stuck` before `more` (`more` stays true when stuck).
  - `onGap(state: FeedState & { pass_cursor: PassCursor | null }, why: GapCause | 'stuck', now: string): GapSettings`
    (`feed_cursor`, `feed_epoch`, `checked_at` = now, `people_done: false`, `people_cursor: null`, `pass_cursor`)
  - `beginPass(cause: 'gap' | 'binding', since: string, unfinished: PassCursor | null): PassCursor` (for a new binding, 09d)
  - `nextScan(waitS: number | null, sawChange: boolean): number`
  - `afterPass(pass: PassCursor, page: PassPage): { look: string[]; next: PassCursor | null; end: 'all' | 'cut' | null }`;
    `PassCursor { cause; since: string; cursor: string | null; count: number }`; `PassPage { records: { id; createdAt; updatedAt }[]; nextCursor?: string | null }`
  - `PASS_LIMIT = 10000`

Deviations:
- A sale that the history shows as won before `startedAt` gets no `qualified` result, neither a real one (opened again as
  qualified after the switch) nor a made-up one (lost and won again). The brief names the first change to a qualified
  option only, which would report a customer from before the switch. A new win after the switch still gives `won`.
- `beginPass`, `msOf` and `PASS_LIMIT` are exported beside the names of the brief.
- `onGap` also stores `checked_at` = now: left old, the next run would see the same `expired` gap again.
- A stored cursor without `checked_at` is `expired`; an overflow without any row is `stuck`.

Lines for docs/DECISIONS.md:
- TADCS09b: a change to `won` before `started_at` anywhere in the history withholds `qualified` (counted `before_start`) (Q41.1705, nothing from before the switch); `won` still follows its newest entry.
- TADCS09b: a gap also sets `checked_at` to now, so it is found once; a cursor without `checked_at` counts as expired.
- TADCS09b: `counted` is also set beside a result when the other kind was withheld, the reason of `won` first.

Skipped: none.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
