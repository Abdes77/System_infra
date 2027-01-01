VERDICT: APPROVED

Second independent review (docs/REQUIREMENTS.md section 12) of track TS6D: the repairs of
`autobuild/reports/TS6D-merge-main-7.review.md`, commit a8ca83b199 (`git diff cd66031adf a8ca83b199`,
17 files). Read only, in a detached worktree at that commit. Nothing was run but `git` and reading:
no test, typecheck, lint, database or server. The builder's numbers (252 test files, 7,213 tests,
typecheck, lint, check) are its claims and were not repeated.

## Findings

No MUST and no SHOULD. Three remarks, none of which holds the landing back.

- R1 (remark). S2: that a refused unit is tried once and not three times
  (`packages/server/src/automations/with-version.ts`, the `catch` in `#store`) is proven by no test;
  the builder says so itself, and its new case passes without the change. The line is one condition
  and reads right. No test is asked for.
- R2 (remark). `docs/RUNBOOK.md`, "A restored database ...", step 3: two sentences were added to a
  paragraph that came from main. Nothing of main's text was changed or removed, so it is within
  "added lines", but a later change of that paragraph on main will meet it in a merge.
- R3 (remark). The fault of main that the first review named by area only (the same tool, a
  workspace beside a deletion; low, not proven) is untouched by these repairs. It is main's, not this
  track's; it should stand on the board so that it is not lost.

## M1: repaired

`tools/portal/end-links.mjs:206-212`: each workspace is ended inside `withToolLocks(vars, { refusing:
WINDOW_STATES, lockMs })`, as `tools/db/feed-reset.mjs` does. Read against
`packages/db/src/move-guard.ts:140-194` and `packages/db/src/copy/{move,window,rows}.ts`:

- The shared lock is taken before the move is looked up, and a move takes it exclusively while it
  stores `copying` or `read_only`. So a workspace seen in `scheduled`, `copying` or `ready` cannot
  enter its window until the tool's transaction has ended, and what was written is carried by the
  final round and the verification. One seen in `read_only`, `verifying` or `switching` is refused.
- A refused workspace and a lock held for the whole limit both give `refused`, count as failed and
  give exit 1 (`:216-220`, `:238-241`); the last line says that links may still open.
- `requireStillIn` (`:109-117`) is asked under the lock: a workspace whose move ended after the list
  was read is not written in the database it left, and counts as failed. Under the lock no switch can
  happen between this question and the write.
- The count (no `--staff`) only reads and stays outside the lock; the lock's connection is then never
  opened. Right: a read cannot be lost by a move.
- `withToolLocks` takes the platform address from the tool's own `vars`, which hold the two named
  addresses only; nothing else of the shell reaches it. No address is printed.
- `WINDOW_STATES` and not `MOVING_STATES` is right here: the tool changes rows, not the shape of
  tables, and every row is compared in the window.
- A workspace that is `incoming` in the named database is not in the list (the platform still names
  the source), so it is not written there either; step 4 of the runbook says what to do.

Tests, read and found honest:

- `tools/portal/test/end-links.test.ts`: three window states (exit 1, the exact `refused` line, links
  and audit of the workspace unchanged, the other two workspaces ended, the count still exit 0, and
  the same command ends them once the move is gone); four other states (ended); the lock held by a
  move (`a move of it is beginning`); a workspace moved meanwhile. The old case "ends the links of a
  workspace that takes no writes now too" is unchanged. The case "moved away since the list was read"
  relies on `first` sorting before `second` by id; if it did not, the case would fail, not pass
  falsely.
- `packages/db/test/copy/window.test.ts`, "an owner tool in the window": at `hooks beforeSwitch` the
  guard refuses (`verifying`), and a migrator write past it stays in the source only (link, audit
  row, outbox row: 1 and 0). It asserts the hazard itself and needed no change of the engine.

Documents (`move-guard.ts` head, `docs/ARCHITECTURE.md` 763-768, `docs/RUNBOOK.md` step 3, the
decision) say what the code does.

## S1: repaired

- `packages/server/src/middleware/hosting.ts`: `refusalIn` returns the error itself, `hostingRefusal`
  is now `refusalIn(error) ? {...} : null`. Same chain of causes, same three classes, same return
  type: its other callers (request path, portal, jobs, staff app) see no difference.
- `packages/server/src/billing/webhook.ts`, `sayWaits`: `billing.webhook_waits {tenantId, databaseId,
  code}`, ids and a code only, no payload of the event. One line per tenant and fixed minute by the
  existing `createMemoryRateLimiter` (max 1, 60 s, 1,000 keys, the clock read at each call). At 1,000
  tenants the oldest are forgotten: at worst a line too many, never a refusal of the event.
- `packages/server/src/auth/instance.ts`: the line is written only where the 503 was already
  answered, that is after the signature was verified; nothing else is caught that was not before.
- `packages/server/test/advertising/funds/moving.test.ts`: both states, two deliveries in one minute
  give exactly one line with the right code, a third a minute later a second line, and the event is
  still applied afterwards. Each case has its own tenant, so the module-wide limiter does not link
  the cases. `afterEach` restores timers and spies.
- Runbook entry says how to read the three codes.

## S2: the reason holds

- The half that was kept: a refusal of the tenant's database is thrown on at the first try.
- The half that was not (keeping the count for after the move): the only caller of `withVersion` is
  `packages/server/src/knowledge/extract.ts:611`, a job. Its last statement is a change of the tenant,
  which the same window refuses; the error leaves `withVersion` and the job unchanged
  (`extract.ts:650-652`), and the runner runs the job again without an attempt. That second run
  counts itself, so a count kept from the first would be double. Read and confirmed. The decision
  also says when it must be thought about again (an automation that is not run again).
- The log line `automations.unit_not_stored TENANT_MOVING` names the cause.
- See R1 for what the new case does and does not prove.

## S3: repaired

`packages/server-admin/src/procedures/reopen.ts:69-70` names advertising money; the head of
`tools/portal/end-links.mjs` no longer says that a moving workspace has its links ended.

## `packages/db/src/records-split.ts` cannot harm a move: confirmed

- `splitRecords` has one caller outside tests: `packages/db/online/0250_records_split.ts`.
- `packages/db/src/online.ts:101-110, 135-136`: under the exclusive lock `erp:online:meta` and before
  every step that is not done, `refuseDuringMove` throws while any move is in `copying` to
  `switching`. The row of the step (`status` default `running`) is written before the step runs.
- A move takes the same lock shared for its checks and the state `copying` (`copy/move.ts`, `start`),
  and again before `read_only` (`copy/window.ts:158` and `:201`, `copy/switch.ts:141`). While
  `db:online` holds it the move waits (`online_step_running`).
- A step whose runner lost the lock keeps its row `running`; `stepsRunning`
  (`copy/preflight.ts:509-521`) is asked in every preflight, at the start and again before the window
  (`refusalsOf(move, { resuming: true })`), so the move waits until `pnpm db:online` has ended it.
- The way back, `revertTenantRecords`, is called from `tools/db/storage.mjs:103` under
  `withToolLocks` with the default `MOVING_STATES`.

So a split and a move of the same tenant never overlap; a comment and a decision are enough.

## What the repairs could break: checked

- No frozen contract file is in the diff (`packages/*/test/contract/**`, `docs/contracts/**`).
- `docs/DECISIONS.md`: four lines added at its end, none removed or changed.
- `autobuild/reports/TS6D-merge-main-7.review.md` in the commit is byte for byte the report I wrote.
- New imports: `billing/webhook.ts` takes a type from `middleware/hosting.ts` and the limiter that
  `regions/guard.ts` already uses; `automations/with-version.ts` takes `hostingRefusal` from the
  folder it already imports from. No cycle seen.
- `move-guard.ts`: comment only; the other users of the guard (`feed:reset`, `db:logs switch`,
  `db:storage revert`, `db:online`, generated migrations) are untouched.
- No secret, no address with a password, and no payload in any new log line or message.

## Not checked

- Nothing was run. The builder states that `pnpm verify`, K1, K2, the browser suites, `pnpm
  test:split` and the slow tests were not run on the repairs: `pnpm verify` should pass on a8ca83b199
  before it lands.
- The parts named as not checked in the first review stay so (the rest of `lifecycle/delete.ts`,
  main's screens and documents).
