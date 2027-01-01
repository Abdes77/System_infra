# TAB1S05 · The platform home: writing a test down, starting it, new shares, stopping it

## Outcome

`packages/server-admin/src/experiments/store.ts` moves a platform test through its life. Every move is compare-and-set on `rev`, leaves exactly one event, and stands or falls with the caller's transaction, so a killed process or two staff members at once never leave a half-moved test. It passes the 20 life stories of TAB1S02, which it may not edit.

## Read

- autobuild/steps/TAB1-common.md
- packages/server-admin/test/experiments/stories/{home,life,tell}.ts and memory-home.ts (the specification of this step)
- packages/experiments/src/{types,check,state}.ts; packages/server/src/experiments/{by,errors,kinds,gates}.ts; packages/server/test/experiments/stand-in-kinds.ts
- packages/db/migrations/platform/4300_experiments.sql
- packages/server-admin/src/procedures/plans.ts lines 100 to 260 (a transaction of `authDb('admin')`, a locked row); src/audit.ts (`staffAudit`, `storableJson`); src/credits/audit.ts (`AUTO_AUDIT`)

## Owns

- packages/server-admin/src/experiments/{store,index}.ts (new); packages/server/src/experiments/moves.ts and row.ts (new, shared by both homes), with their lines in packages/server/src/experiments/index.ts
- packages/server-admin/test/experiments/{platform-home.ts,platform-stories.test.ts,store.test.ts} (new)

## Do not change

- packages/server-admin/test/experiments/stories/**, memory-home.ts and stories.test.ts (frozen: they define this step; when one is wrong report `STATUS: BLOCKED` with the story and the reason); applied migrations, contract tests
- A fault you find in a table or function of TAB1S03 or TAB1S04 is repaired here, not reported: a new migration in 4304 to 4309 (`create or replace`, grants repeated; the next free number) with its test, and the wrapper in packages/db/src when it must follow. Name it under `For later steps:`. The applied files stay as they are.

## Interfaces (design part 43, 7.4)

```ts
export function createPlatformTest(tx: SqlRunner, input: TestInput, by: By): Promise<{ testId: string }>;
export function replacePlatformDraft(tx: SqlRunner, testId: string, rev: number, input: TestInput, by: By): Promise<{ rev: number }>;
/** `confirm.rev` is the rev the caller saw and is needed for every start: without it `invalid` (path `rev`), another one `changed_since`. `codes` is empty until limits exist (track TAB3). */
export function startPlatformTest(tx: SqlRunner, testId: string, by: By, confirm?: { codes: readonly string[]; rev: number }, now?: Date): Promise<void>;
export function setPlatformShares(tx: SqlRunner, testId: string, shares: Stage['shares'], by: By, now?: Date): Promise<{ stage: number }>;
export function stopPlatformTest(tx: SqlRunner, testId: string, why: { outcome: Outcome; code: string }, by: By, now?: Date): Promise<void>;
export function readPlatformTest(conn: SqlRunner, testId: string): Promise<TestRow | null>;
```

`TestRow` (row.ts) is a stored test in camelCase with ISO times, for both homes; `openTestOf(row, scope): OpenTest | null` makes the `OpenTest` of design 7.1 from it (`returnWanted` is null in this track). `moves.ts` holds what both homes decide the same way, as pure functions of the stored row, the input and `now`, and answers the new column values and the event, or throws `ExperimentError`:
the two stores differ only in SQL and transaction. A rule written twice is a fault.

- **create**: the kind must be registered (`unknown_kind`) and of this scope (`wrong_home`); `checkTest({...input, delivery, watchedBy, state: 'running'})` with the kind's values, else `invalid` with the issues; `key` that exists answers the first test, also when two calls come at once (`on conflict do nothing`, then read). `origin` is `ai`, `staff` or `kind` from `by`; origin `watch` cannot create.
- **replace**: only a draft (`wrong_state`), only with the stored rev (`changed_since`), the whole input checked again; kind and `key` stay, everything else is replaced.
- **start**: without `confirm` or its `rev` it refuses `invalid`, whoever starts (moves.ts, so in both homes); the rev must be the stored one (`changed_since`); `checkTest` again; `startGate` inside this transaction (its code refuses; `limitsRev` and `waived` are stored); stage 1 begins at `now`; `intake_until` = `now` + `max_days` days; the unique index answers `subject_busy` (use a savepoint: the caller's transaction stays usable).
- **shares**: only while open; `checkTest` with the new shares and the test's state; `stageGate`; a challenger whose share becomes 0 is dropped (`droppedAt` = now, `dropCode` `shares`; its part must have gone to `a`), and one that was dropped gets no share again (`version_dropped`); a stage equal to the newest one is answered with its number and writes nothing.
- **stop**: `nextState(state, 'stop')`; the outcome `applied` refuses `no_apply` in this track, because no table of applies exists yet (one function `hasApply(tx, testId)` that answers false, which TAB3 fills).
- Every write is `update … where id = $1 and rev = $2`; no row: `changed_since`. One row in `platform.experiment_events` per move, `detail` with codes and numbers only (never content, ref or name). For the origins `ai` and `watch` also a row of `platform.staff_audit` without a staff id and with `source: 'auto'`; for staff the procedure writes it (TAB1S09).
- An unknown id: `not_found`. No function opens a transaction or reads the clock when `now` is given.

`platform-home.ts` connects `StoryHome` to these functions through `authDb('admin').transaction`; `killedAfterFirstWrite` wraps the runner so that its second write statement throws.

## Done when

- `node autobuild/steps/tab1-checks.mjs told platform life packages/server-admin/test/experiments/platform-stories.test.ts` passes: 20 stories, none skipped
- `store.test.ts` covers what no story tells: a start without a `rev`, by staff, the AI and a kind; each code of `create`; a savepoint that keeps the caller's transaction alive after `subject_busy`; the audit row of `ai` and `watch`; events hold no content; a stage repeated; `now` used for every stored time; `row.ts` in both directions
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes; the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (what TAB1S06 reuses from moves.ts)

## For the reviewer

Concurrency first: two starts, a start against a replace, two stages, a stop against a stage, at `read committed`. Then: is a rule only in store.ts that the tenant home will need?

## Out of scope

- The tenant home, procedures, totals, applying, limits, reading open tests with a cache.
