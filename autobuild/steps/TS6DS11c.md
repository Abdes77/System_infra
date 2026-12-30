# TS6DS11c · Two alert rules: a move that failed, a database that is full

Group 2.

## Outcome

Staff are told when a move needs them and when a database takes no more tenants (Q30.62; design 2.12, 4.4).
`packages/server-admin/src/databases/alert-rules.ts` with `DATABASE_RULES` (the folder exists: `capacity.ts` of TS6C, whose
`fullness` is the 90 % rule), added to `rulesPart([...])` in `packages/server-admin/src/fleet/tick.ts`. The engine
compares conditions, so nothing calls `raiseAlert` by hand, and rule codes hold no dot.

| Rule | Severity, subject, seconds | True while | Key and params |
| --- | --- | --- | --- |
| `database_move_failed` | `critical`, `database`, 300 | a move is `failed` (for 7 days), or open with an `error`; or is in `read_only`, `verifying` or `switching`, or `switched` without `stats.sourceMoved` and `stats.queueRebuilt`, with `updated_at` older than 5 minutes: its runner died (code `runner_gone`) | key by move id; `moveId`, `tenantId`, `fromId`, `toId`, `code` from a closed list of the engine's codes, else `other` |
| `database_capacity` | `warning`, `database`, 3,600 | a shared, active database does not accept new tenants and is at 90 % or more of `max_tenants` or `max_bytes` | key by database id; `databaseId`, `tenants`, `limit` |

`database_capacity` reads `platform.databases` and `platform.tenants` only, so it is right whether staff or the
tick of track TS6C closed the database. Main's `database_last_open` (`fleet/alert-rules.ts`) speaks of a database that
stays open and is not changed. The texts go into `packages/server-admin/src/fleet/locales/en.json`; the
text of `runner_gone` says that the workspace cannot save and which command goes on (`pnpm db:move run --id`).
So does the text of `route_differs` and `not_hosted` in `read_only`, `verifying` or `switching`, which no run ends
by itself: a person has to look at where the tenant is served. These two, and `verify_failed`, are in the closed
list, and an `error` may hold several codes, split by `, `: the first one known is shown.
A cleaning stopped by a code of `MoveSafetyError` is an open move with an `error`: its text says that nothing was
deleted and that a person has to look.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). The closed list of codes also needs `window_missed` and `notice_missing`; their text says that the
  move needs a new time.
- Main's `deletion_stuck` (`lifecycle/alert-rules.ts`) also fires for an automatic deletion that waits more than a day for
  a move (`progress.waiting` `move_open`), but its text speaks of posted documents only: add a sentence on the move to the text.
- **Both waits at once** (review of the merge of 18e051dd6, finding 5): a deletion can hold `waiting: 'move_open'` and `waitingFor:
  'refunds'` in its progress. `deletion_stuck` leaves out every one with `waitingFor`, so nobody would hear of the move. It leaves
  out only one that waits for refunds alone; `deletion_refunds` stays as it is, so with both waits both alerts may be open, each
  true. For a deletion that waits for refunds alone nothing changes.
- `tenant_closed` (TS6DS11b) ends a move `aborted`: no alert.

## Read

- `docs/HOWTO.md` "Add an alert rule"
- `packages/server-admin/src/lifecycle/alert-rules.ts` and
  `packages/server-admin/test/lifecycle/alert-rules.test.ts` (the pattern),
  `packages/server-admin/src/fleet/tick.ts` (`rulesPart`)
- `packages/db/migrations/platform/3030_tenant_moves.sql`; the table of states in `autobuild/steps/TS6DS07b.md`; the
  error codes: `grep -rnE "code|error"
  packages/db/src/copy/{preflight,generated,hosting,window,switch,turn,hooks,purge,clean}.ts`

## Owns

- `packages/server-admin/src/databases/alert-rules.ts`, the line in `fleet/tick.ts` (235: `rulesPart([...FLEET_RULES,
  ...LIFECYCLE_RULES])`), the texts, `packages/server-admin/test/databases/alert-rules.test.ts`;
  the condition of `deletion_stuck` in `packages/server-admin/src/lifecycle/alert-rules.ts`;
  `packages/server-admin/test/lifecycle/alert-rules.test.ts`: line 424, which counts the rules of the default part, 24
  become 26, with its comment, and the case of both waits

## Done when

- `pnpm test packages/server-admin/test/databases/alert-rules.test.ts packages/server-admin/test/fleet
  packages/server-admin/test/lifecycle/alert-rules.test.ts` passes:
  each condition at its threshold and just below or before it, its key and params, the filled text without a
  placeholder, one mail per address, and that it resolves when the move is rescheduled, cancelled or goes on;
  the test's own tenants and databases only
- a deletion more than a day late that waits for a move and for refunds raises `deletion_stuck`; one that waits for refunds alone
  does not; `pnpm test packages/server-admin/test/lifecycle/refunds.test.ts` passes unchanged
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator)

## Out of scope

- TS6C's capacity tick; a page for alerts.

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- **Builder**: after your last change run typecheck, lint, check and the step's own tests, each exit 0, and report each with its
  exit code. The full verify is NOT run or awaited by you: the coordinator runs it once on your final tree (all parts of
  `tools/verify.mjs` with the eight test shards here, or every job green on GitHub on the track's draft pull request) and adds the
  line `Verify: exit 0` to your report. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** never runs or awaits a full verify. Who changed nothing outside `autobuild/` writes the line `No changes needed.`
  alone on its line, then what was checked. Who changed something runs typecheck, lint, check and the tests of what changed, and
  says that the coordinator runs the full verify and adds `Verify: exit 0`. The gate looks for one of the two lines.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
