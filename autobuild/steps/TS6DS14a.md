# TS6DS14a · Harden, first brief: what the application does beside a move

Group 2. **The step TS6DS14 builds two briefs, one after the other** (as TS6DS13c did, order 1031: one review, one full verify): this one,
then `autobuild/steps/TS6DS14.md`. Each has an agent of its own and a report of its own; this one writes `autobuild/reports/TS6DS14a.md`,
first line `STATUS: DONE`. The coordinator starts this agent itself, before the one that `next` names, and commits its work once with the
subject `TS6DS14: 14a built`.

## Outcome

One pass over what the application, its jobs and its lifecycle work do to a tenant's data while the tenant moves, by someone who looks for
what the steps did not think of. Every finding is repaired with a test, or written down with its reason (Q30.52 to Q30.57, Q30.63).
The engine, the commands and the region rule are the second brief's.

**How to read the points.** "Prove first" marks a suspicion: read in the code, never run. Write the failing test before any repair. If the
test passes at once, keep it when it guards something, say so in the report and change no code. "Settled" marks a decision you build.

**What a refusal is.** In its window a tenant is `read_only`: every write of an app role is refused with `TenantMovingError`; before and after
it `TenantMovedError` and `TenantNotHostedError` can come. `hostingRefusal(error)` (`packages/server/src/middleware/hosting.ts`) knows all
three, also as a `cause`. The runner (`packages/jobs/src/run.ts`, `waitOf`) queues a job again after 30 s without using an attempt, but
only when the handler throws the refusal on.

### 1. A member change and its audit row are one thing (settled)

Today there are three transactions: `assertTenantWritable` (`hosting/writable.ts`) asks and lets its lock go; the sign-in library writes in the
platform database; `recordChange` (`auth/changes.ts`) writes the audit row and the event in the tenant's. When a window opens between the
first and the third, the change stays without its row and its event (for an invitation the event is the mail), and the caller is told
`TENANT_MOVING` or gets a 500. An audit row must not be missing (REQUIREMENTS section 9).

**Build it so: the library's change runs inside the tenant's write transaction that writes its row.** One `commitChange` whose `apply` calls the
library. `hosting.enter` takes the tenant's shared hosting lock at its start and keeps it to its end, and a move takes that lock exclusively
before it closes the tenant (`copy/hosting.ts`): so either the window waits for the change and its row, or the change is refused before
the library was called. The pattern is there: `cancelInvitation` in `auth/changes.ts`, with its undo.

Why this way: it closes the gap at its cause, needs no job, no table and no migration, and the row is there at once. Not chosen: a note first
and a repair later (`scim/provision.ts`, `noteRemoval` and `recordLost`), because the row comes late and each caller needs its own
repair; an undo after a refusal, because a person who left or joined cannot be put back quietly; leaving it, because section 9 forbids it.

- The library's hooks (`organizationHooks` and the leave path in `auth/instance.ts`) write their rows **into the open transaction**, found
  through an `AsyncLocalStorage`, with `writeAuditEntry` and `writeEvent`. A `recordChange` in a second transaction would wait behind a
  move that waits for the lock, and take a second place of the tenant. Without an open transaction `recordChange` stays as it is.
- The rows are today's: same action, object, actor, detail, event, and none beside them. An acceptance has two (`invitation.accept`, `member.add`).
- The transaction is short: nothing outside the two databases is called in it, and its time limit stays.
- What is left: the library has committed and the tenant's commit then fails (a lost connection, no longer a move). An invitation made or
  cancelled is undone as in `cancelInvitation`; for the others the answer is the reported 500 of today (`refusedTooLate`), never
  `TENANT_MOVING`. Say it in the report and in the decision line.
- Should it not work for one place (prove it by a test, for example a wait of the library for the same tenant), use the note of
  `scim/provision.ts` for that place only and say why.
- **Places**: `members.invite` and `members.revokeInvitation` (`procedures/members.ts`, 372 and 397); the later part of `members.remove` (440 and
  the removal after it); leaving, `beforeAcceptInvitation`, accepting and rejecting (`auth/instance.ts`, 733 to 797 and 906 to 1000);
  `addOrganizationMember` (`auth/index.ts`, 325 to 350); `addMembership` (`sso/membership.ts`, 164); the directory feed (`scim/users.ts` 516,
  `scim/provision.ts`); `routes/sso.ts` 219; and every other caller of `recordChange` you find.
- **Tests**, one case per place, on two databases: (a) `setHosting(…, 'read_only')` starts after the question and before the library's
  change; (b) it starts between the library's change and the row. Expected: the window waits and exactly one row and one event exist, or nothing
  changed at all and the answer is `TENANT_MOVING`. Every existing case of `packages/server/test/{auth,sso,scim}` and of
  `procedures/members*.test.ts` stays as it is.

### 2. The opening of a shared screen (settled)

`screens.sharedGet` shows the screen in a window and loses the note of the opening (`noteOpening`, `procedures/screens-shared.ts`), so the
audit row "opened" of that day can be missing (review of the merge of 18e051dd6, finding 4).

- Whoever has a noted opening of this day sees the screen in the window too: ask by a read before the write. Without one the note
  comes first, and a hosting refusal is thrown on: `TENANT_MOVING`, as `records.exportCsv` answers. Any other failure of the note stays logged.
- Cases in `packages/server/test/share/shared-get.test.ts` or beside it: first opening in the window, second opening of the day in the window,
  first opening after it.
- The mails of a copy claim their recipient before they send: prove that a window which opens at any point of the run repeats none.

### 3. A refusal is not the job's own failure (prove first)

These handlers act on `ctx.lastAttempt` before they throw, and spare at most `TenantBusyError`. When the window closes between the refusal and
their closing write, work that only had to wait is marked as failed for good; otherwise the closing write is refused too and the job
comes again. `packages/server/src/`:

`share/send.ts` (224, 244, 369, 446) · `jobs/intake-run.ts` 152 · `import-schedules/fire.ts` 290 and 300 · `tenant-payments/look.ts` (`isTheRuns`, 81; 340, 424, 467) ·
`jobs/print-render.ts` 205 · `jobs/reports-export.ts` 219 · `jobs/workflows-step.ts` 353 · `jobs/formula-recalc.ts` 104 · `inbox/send/job.ts` 840 (swallows it) ·
`inbox/ai/reply/job.ts` 283 (`giveUp`) · `inbox/media.ts` 258 · `knowledge/crawl-job.ts` 273 and `knowledge/extract.ts` 592 (they write "failed" at the START of the last
attempt: a refusal later in that run brings the job back to a row that is closed already)

- Repair with one shared question in `packages/server/src/hosting/`: does this error pass by itself (busy, or a hosting refusal)? Then it is
  thrown on at once, before any closing write, on the last attempt too. No handler gets a rule of its own.
- Search `lastAttempt` in all of `packages/*/src` again, and the staff job `packages/server-admin/src/jobs/tenant-restore.ts` 109. The report lists
  every place with its verdict.
- Tests: a table-driven file beside `packages/server/test/hosting/jobs-moving.test.ts`: a queue of one attempt, the write refused, the
  window over before the closing write. Expected: `again`, no attempt used, nothing marked failed, done after the window.

### 4. An outside call is made and its record refused (prove first)

The rule (settled): **ask right before** a call that cannot be taken back (`assertTenantWritable`, or a write that is there anyway); a call
with **a key of its own** throws the refusal on and is made again with the same key; a call that **cannot be repeated** keeps what the
outside answered and goes on storing it.

- `connectors/oauth/refresh.ts` (`storeSurely`, with `callback.ts`, `store.ts`, `ensureRefreshLease`): the vendor has rotated the token and the store
  is given up after about four seconds; a window is longer. Recommended: for a hosting refusal the store goes on past the window (with the lease
  renewed or judged by its owner after it, a bound of its own, the process's stop respected), and the caller gets the passing answer
  `oauth_refresh_busy` meanwhile. After the switch it must land in the new database. If a process can still die in between, say so.
- `advertising/funds`, called by procedures (the jobs were repaired in the merge): `setBudget` and `settleVoids` (`set-budget.ts`), `attemptCharge` and
  `endTry` (`attempt.ts`), `payInvoice` (`invoice.ts`), `continueRefund` (`refund.ts`, has a key, stays `sending`): no charge twice, none lost, and what
  the person is told. Money: every case asserts the sums and the number of calls.
- `webhooks/deliver.ts` `recordOutcome` (518): the attempt is counted, its outcome is not; the POST may go out twice. Decide with the
  delivery id the receiver gets, and write it down.
- `schedule/calendly-sync.ts` (164): a subscription is made at the provider and `store` is refused; the next run must not leave it orphaned.
- Then the rest: a payment call, a mail without a key. The report lists each call, its key and its verdict.

### 5. Jobs

- **The `@settle` loop** (`autobuild/reports/TS6D-merge-main-5.review.md`, finding 2; `-6.review.md`, finding 8). A job `@settle` of a tenant whose
  deletion failed past its line is queued again every 30 s without an end: `waitOf` (`packages/jobs/src/run.ts`) takes the mark for a
  move's window, and `overtaken` knows only jobs with a definition. End it there too, with a case; a `@settle` in a real window still
  waits, for an active and for a closed tenant.
- **TS6DS07e, findings 2 and 3**: a scheduled job without `loop` leaves one waiting job per interval of a window. Measure how many runs of the mail
  poll follow a window of 5 minutes, and whether a repeated run does harm; repair only what does.
- A closed tenant's jobs that `settles` and its payment events in a window and after the switch (`settlesNow`, `overtaken`).

### 6. Deletion, export, restore and archive beside a move

- Also through main's newer ways: `staffTenantDb` (refused while a deletion has begun, `deletionRunning`), a deletion past its line
  beside a move (`beginRemoval`, `openOperations`, `letWrite` of `copy/window.ts`: a window given up never opens such a tenant), the experiments part of the
  fleet tick (`experiments/walk.ts`). Every platform transaction that names a tenant takes the tenant's row first (`tenant-lock.ts`). Every cursor
  that keeps a database id or an address.
- **Three waits at once** (new: advertising money, `waitingFor: 'advertising'`): a deletion that waits for refunds, for advertising money and for a
  move, in every order in which they end. Prove `progress.waiting`, `waitingFor`, cancel and reopen, `pastCheckSql`, `keyLostSql`, the alerts
  `deletion_refunds`, `deletion_advertising` and `deletion_stuck`. `holdForFunds` of `lifecycle/delete.ts` asks Stripe in `check` and again in `objects`: prove
  that neither call is made for nothing beside a move, or that it does no harm.
- `lifecycle/delete.ts` and `retained.ts` were not read in full by the reviews of the last merge: read them in full.
- `personal/forget.ts`: an erasure in batches that a window stops halfway. `forgetPersonal` has no caller in production yet: its comment says that
  the caller repeats it after a refusal, and a case proves that the repetition ends it.
- An owner tool beside a deletion (`autobuild/reports/TS6D-merge-main-7.review.md`, "A fault that is also in main"; low, not proven): not this
  track's. It stays on the board; write nothing about it but its number, area and severity.
- **The four findings of T11F** are in main. One look each that they still hold, a line each in the report: `sourceOf` (`lifecycle/branch.ts`) takes a
  branch only when the environment names the database; `logLink` (`procedures/lifecycle.ts`) before `exportLink` and `archiveLink`; `purgeTenantBatch` in
  `DIRECT` and `OPENER` of `logged.test.ts`; `unreachedArchiveRuns` and its line of `pnpm db:parts`.
- **From TS6DS11d and its review** (`autobuild/reports/TS6DS11d.md`, "What is not closed" and "For the reviewer"; `TS6DS11d.review.md`, "Left as it
  is"). The proofs are in `packages/db/test/copy/archive-beside-move.test.ts`: look for what they do not hold. For each point: repair it with a
  case, or say in the report why it stays; no row may be lost or deleted twice in any of them.
  - Two ways in which a run still ends `failed` `unexpected_rows` and is run again by hand (`--retry-archive`): a tenant without a move when the
    slice looks, whose whole move goes through to its cleaning while that tenant is copied; and a cleaning of a tenant the run does not name
    that ends between the count of the drop and its second look at the moves (`archive-drop.ts`).
  - Two moves given up towards each other, each with a run of its target that names its tenant, would wait for each other without an end.
    `archived_month` at the start of a move is all that excludes it (`copy/preflight.ts`): try to get past it (a run made or put back by
    `--retry-archive` between the preflight and the copy, a move that goes on after an abort of the runner).
  - A run that ended beside a switched move leaves the month in the retained file and in the target's live table until the target's own run.
    When the tenant is deleted before that, the month is in the archive's and in the deletion's file: prove that none is missing and that both
    files are kept and removed by their own rules.
  - A run that a move waits for is held as long as another move of its database, before its switch, needs a person. Prove that it goes on when
    that move is ended, and that staff see both moves.
  - `database_move_failed` is critical for `archive_run_open` at once, though that wait ends by itself. Decided: it stays as built, the runbook says
    what to do (TS6DS16).

### 7. The rest

- What the track's review reports left open about the application, jobs, deletion and archive is closed
  (`grep -n "open\|not fixed\|Findings\|Left as" autobuild/reports/TS6DS*.review.md`).
- Proofs take id order or direct sums, no pages sorted by a time.
- `docs/THREAT_MODEL.md`: lines for what this brief guards (audit row, outside call), added only.

## Read

- `docs/design/part-30.md` 2.4, 2.20, 2.21 and 5.4; `docs/REQUIREMENTS.md` section 9; `docs/THREAT_MODEL.md` (the lines of TS6A)
- the files named above; `packages/server/src/hosting/**`, `packages/server/src/auth/{instance,index,changes,unavailable,seats}.ts`,
  `packages/server/src/share/{store,send}.ts`, `packages/jobs/src/run.ts`
- `packages/server-admin/src/lifecycle/{delete,archive,export,branch,open-funds,open-refunds,operations,retained}.ts`,
  `packages/server-admin/src/procedures/{delete,reopen,lifecycle}.ts`, `packages/server-admin/src/restore/{engine,replay}.ts`,
  `packages/server-admin/src/{tenant-access,tenant-lock}.ts`, `packages/server-admin/src/experiments/walk.ts`
- `packages/db/src/{archive-drop,archive-moves,snapshot,write-path}.ts`, `packages/db/src/copy/{hosting,window,preflight,clean}.ts`
- `packages/server/test/hosting/**` (`support.ts` makes a tenant that moves) and `packages/db/test/copy/{kit,archive-beside-move.test}.ts`

## Owns

- repairs in `packages/server/src/**`, `packages/jobs/src/**`, `packages/server-admin/src/{lifecycle,restore,experiments,jobs}/**`,
  `packages/server-admin/src/procedures/{delete,reopen,lifecycle}.ts`, `packages/server-admin/src/{tenant-access,tenant-lock}.ts`,
  `packages/db/src/{archive-drop,archive-moves,snapshot}.ts`, each with cases in the tests beside them
- of the engine only what an archive run needs: `archived_month` in `copy/preflight.ts` and the wait for it in `copy/clean.ts`
- `docs/THREAT_MODEL.md`, `docs/DECISIONS.md` (added lines); the sentences of `docs/ARCHITECTURE.md` a repair makes untrue

Another fault of the engine, of a command of `tools/` or of `procedures/moves.ts`: do not repair it, write it under `For TS6DS14:` in the report.

## Do not change

- Applied migrations (a repair is a new file with the next free number of `303<n>_…`), frozen files without a record line, KPI targets, existing isolation cases.

## Done when

- `pnpm test` with each path of the second brief's "application" list (`autobuild/steps/TS6DS14.md`, "Done when") passes; `pnpm kpi:k1 --gate` exits 0
- each place of point 1 has its two cases, and no way is left in which a member or an invitation changes without its row beside a move
- points 2 to 5 each have a case that failed before the repair, or the report says that the suspicion did not hold and shows the test
- when `packages/db/src/copy` changed: `pnpm kpi:move --gate --records 20000` exits 0 and `autobuild/kpi.json` is put back after it. The full size is
  the second brief's, at its end
- `node tools/checks/frozen.mjs` exits 0
- the report has a line per point above: what was tried, what was found, the test; and the tables of points 3 and 4
- typecheck, lint and check pass

## Out of scope

- The region rule, `pnpm db:move`, the owner tools, the cost of the window, the state table of the runner, the standby (second brief).
- New features; documents other than those under "Owns" (TS6DS16).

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

One review reads both briefs of the step: `autobuild/steps/TS6DS14.md`, "For the reviewer".
