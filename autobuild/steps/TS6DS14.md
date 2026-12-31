# TS6DS14 · Harden: the move from end to end (second brief: the engine and its commands)

Group 2. **This step builds two briefs, one after the other** (as TS6DS13c did, order 1031: one review and one full verify, which takes over two
hours here): `autobuild/steps/TS6DS14a.md`, then this one. Each brief holds in full, has an agent of its own and a report of its own
(`TS6DS14a.md`, `TS6DS14.md`, each with `STATUS: DONE` as first line).

- **The agent of this brief** starts when `autobuild/reports/TS6DS14a.md` is there, and builds this brief only, with what that report lists under
  `For TS6DS14:`. Is it not there: write `STATUS: BLOCKED` and that the coordinator has to start that agent first.
- **The coordinator** starts the agent of 14a itself, before the agent that `next` names, commits its work once as `TS6DS14: 14a built`, and
  fills the place `measured on 31 December 2026
  (`autobuild/handoff/TS6D/window-cost.md`, with the tried change `window-cost.patch` beside it: read both, check the change, then build it).
  Cause: the comparison runs four tables at once on both sides, eight PostgreSQL processes on 4 CPUs, and the API gets too little CPU; the window's throttle never
  reaches the comparison. Repair: one table at a time (`WINDOW_LANES` 4 to 1, `copy/window.ts`), and `copy/plan.ts` reckons the tables one after the other.
  Median / slowest answer of the other tenants in the comparison: at 100,000 records 1,655 / 2,293 ms before, 15 / 177 ms after; at 1,000,000 6,755 / 10,469 ms
  before, 12 / 200 ms after, with a window of about 59 s of 300 (27 s before). Aim: that order of size at 1,000,000 in the full run with the change alone, which nobody has
  made yet. Not to be had here: a reading with a database server of its own (pinned to 2 CPUs, the median was 52 ms before and 20 ms after).
- **KDB6 stays**: at most 300 s for 1,000,000 records; the last reading was 27.2 s, so a slower and gentler comparison has room. The moving tenant cannot save
  meanwhile: name in the report what its window became. `estimateWindow` (`copy/plan.ts`) must not announce less than the window takes.
- **`pnpm kpi:move` prints it**, in KDB7's line, from every answer of the other tenants that was under way at a moment of the window:
  `other tenants inside the window: median <n> ms, slowest <n> ms of <n> answers`, then the same outside it, and the rate of the load (`KDB_RATE`). A window
  without such an answer says so and gives no number. Computed by a pure function with cases in `tools/kpi/test/move.test.ts`. No target or limit of
  KDB5 to KDB7 changes, and the numbers are shown, not judged.

### 6. The rest

- Proofs take id order or direct sums, no pages sorted by a time. `platform.tenant_moves` stays in the fingerprint of K1.
- `docs/THREAT_MODEL.md`: lines for the move (assets, threats, the protection and its test), added only.

## Read

- `docs/design/part-30.md` 2.16 to 2.23 and 5.4; `docs/THREAT_MODEL.md` (the lines of TS6A); `autobuild/reports/TS6DS14a.md`
- `packages/db/src/copy/**`, `packages/db/src/move-{rules,schedule,guard}.ts`, `packages/db/src/{regions,online,tenant-db,storage}.ts`,
  `tools/db/{move,move-watch,setup,ensure,feed-reset}.mjs`, `tools/portal/end-links.mjs`, `tools/config/storage.ts`, `tools/money/default-entities.ts`, `tools/kpi/move{.mjs,-run.ts,-load.mjs}`
- `packages/server-admin/src/procedures/moves.ts`, `packages/server-admin/src/databases/**`, `packages/server/src/hosting/**`
- `packages/db/test/copy/{kit,switch.test,hooks.test,schedule.test,window.test,tools-lock.test}.ts`, `tools/portal/test/end-links.test.ts`
- `autobuild/reports/{TS6DS13b,TS6DS13c.review,TS6D-merge-main-6.review,TS6D-merge-main-7.review,TS6D-merge-main-7.review2}.md`

## Owns

- repairs in the code named under "Read", with cases in this track's tests; the test of point 2 (`tools/db/test/migrator-writers.test.ts`)
- `docs/THREAT_MODEL.md` and `docs/DECISIONS.md` (added lines); the sentences of `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md` named above
- `autobuild/kpi.json`, `docs/KPI_LOG.md` (written by the command)

## Do not change

- Applied migrations (a repair is a new file with the next free number of `303<n>_…`), frozen files without a record line, KPI targets,
  existing isolation cases, the region of the shared database `main`.

## Done when

- `pnpm test` with these paths passes, in two runs one after the other:
  - **engine and commands**: `packages/db/test/copy packages/db/test/hosting tools/db/test/move.test.ts tools/db/test/migrator-writers.test.ts tools/portal tools/config tools/money
    tools/kpi/test packages/server-admin/test/moves.test.ts packages/server-admin/test/databases packages/server-admin/test/tenant-access packages/server/test/regions`
  - **application**: `packages/jobs packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts packages/server/test/share packages/server/test/auth
    packages/server/test/sso packages/server/test/scim packages/server/test/procedures/members packages/server/test/advertising/funds packages/server/test/automations
    packages/server/test/personal packages/server/test/connectors packages/server/test/webhooks packages/server/test/schedule packages/server/test/import-schedules
    packages/server/test/tenant-payments packages/server/test/jobs packages/server-admin/test/lifecycle/beside-move.test.ts packages/server-admin/test/lifecycle/archive.test.ts
    packages/server-admin/test/lifecycle/advertising.test.ts packages/server-admin/test/experiments/tick.test.ts`
- `pnpm kpi:k1 --gate` exits 0
- **`pnpm kpi:move --gate --log` at full size (1,000,000 records, about 21 minutes) exits 0, once, after the last change** in `packages/db/src/copy` or of what the
  command measures (`tools/kpi/move*`, the API's request path). While you work use `--records 20000` and put `autobuild/kpi.json` back. Start the full run detached and
  look at it from time to time; nothing else runs on the machine meanwhile. `node tools/checks/kpi-log.mjs KDB5`, `KDB6` and `KDB7` exit 0 after it
- the answers of the other tenants inside the window are in KDB7's line and hold what point 5 asks
- a move from `eu` to a database of region `na` or `ca`, by a tenant without files, is refused `cross_region` at the schedule, by `drain`, at the preflight
  and in the window, with nothing written to the target at the first three
- `node tools/checks/frozen.mjs` and `node tools/checks/frozen.mjs --reviewed` exit 0 (the second is red in a shallow
  clone, which lacks old merge commits: `git fetch --unshallow origin` first)
- the report has a line per point above: what was tried, what was found, the test; and the table of point 2
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator, for both briefs)

## Out of scope

- New features; what 14a owns; documents other than those under "Owns" (TS6DS16).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main` before the merge of ac70546eec, which repaired some: take the list anew from the first full verify after it. Not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9 (`packages/server/test/inbox/ai/kpi.test.ts`),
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
- **Builder and reviewer, before the report: the tests that hold reviewed lists** (exports, gates, texts, tables, checks). The full
  verify was once red for one of them after 50 minutes. `pnpm test packages/db/test/write-path packages/db/test/contract
  packages/server-admin/test/coverage.test.ts packages/i18n tools/checks tools/test` exits 0, in one run with the others of this kind
  that the step's files touch (here also `packages/server-admin/test/{gate,fleet,databases} packages/server-admin/test/lifecycle/alert-rules.test.ts
  packages/server-admin/test/tenant-access/logged.test.ts packages/api-contract-admin/test/contract.test.ts`). A list
  takes a new entry only after it was read for what the list guards.
- Since TS6DS11b the independent review runs BEFORE the coordinator's full verify, which runs once, on the reviewed code.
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

## For the reviewer

Fable, high: the independent review of this track's change to tenant isolation, sign-in included, required before the merge. It covers both briefs.
Spend the time on what no Fable review has read, or what changed since one did:
- **the member changes of 14a, point 1**, first: no way in which a person gets in, stays in or loses a role that the code before did not have; no call of the
  library while its transaction is over; one row per change; what a failure after the library's commit leaves;
- the engine, `packages/db/src/copy/**`, in the order a move runs: tenant set on every transaction; replica mode
  only in the target's writes; no statement built from table data; the replay of generated tables; lock
  protocol; switch; cleaning and abort, and on which connection each delete runs. The window, the switch, `purge.ts`
  and `clean.ts` had their own Fable reviews (TS6DS07b, 07c, 07d, 11d): read what calls them and what changed since
  (08b, 09, 13c with its brief 13b, and this step's repairs), and in full where that review ran on Opus;
- **the comparison of the window** after point 5: every row and column still compared, on both sides, after the last write;
- **deletion, export, restore and archive beside a move**, what changed since the Fable reviews of TS6DS11b and 11d:
  `lifecycle/{delete,export,branch,archive,open-funds,retained,operations}.ts`, `procedures/delete.ts`, `restore/**` with `moved_since` in
  `replay.ts`, `snapshot.ts`, `archive-drop.ts`, `archive-moves.ts` and `archived_month` in `copy/preflight.ts`; **the resolution of the merge** in export,
  deletion and purge: `git show --remerge-diff d675b8be1 -- packages/db/src/purge.ts packages/db/src/index.ts packages/server-admin/src
  packages/server-admin/test` (needs the full clone), and the same for every later merge of main (`git log --merges
  --grep '^TS6D: merge main'`; `autobuild/reports/TS6D-merge-main-5.md`, `-6.md` and `-7.md` name what to look at). The merges 6024badd3a and a26a5edab6, with
  c2f01ddd71, were reviewed in `TS6D-merge-main-7.review.md`, and the repairs a8ca83b199 in `-7.review2.md` (approved): read there what they did
  NOT look at, `lifecycle/delete.ts` in full first of all, and not again what they did;
- **jobs**: `runJob` in `packages/jobs/src/run.ts`, the handlers of 14a, point 3: a real failure still ends its work; `packages/db/src/online.ts` and the other owner tools, with
  the list of point 2;
- **who holds what**: `tools/db/setup.mjs` and `ensure.mjs` give `erp_migrator` two new rights, `SET` on
  `session_replication_role` and membership of `pg_read_all_stats` (it can read the text of every role's running
  statements): right for this role, for no other, and what the hosted databases get;
- **the refusal of a move to another serving region**: no way into a window goes around it (`run --now`, `drain`, a resumed run);
- the client functions, the notice, sign-in and the staff path only as far as they changed since their own Fable
  reviews: `git diff <commit "TS6DS01b: review", "TS6DS10b: review", "TS6DS10c: review", "TS6DS11a: review">..HEAD
  -- <their files>`, SSO and SCIM included; in full where that review ran on Opus.

Then try to break the claims of the builders' tables. Findings that are also in `main` are named by number, area, severity and place only. **If the account's Fable usage
is 70 % or more**, an Opus high review that saw none of the work covers exactly this list, and the orchestrator adds the line to `autobuild/FABLE_OWED.md`.
