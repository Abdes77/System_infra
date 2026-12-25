# TS6DS09 · Hooks, and moves to another region

Group 2.

## Outcome

Another part can add work to a move without changing the engine, and a move to another region is refused while
the tenant's stored files would stay behind (Q30.58; design 2.21 "Cross-region" and 10.1). The engine already
calls hooks at its three points (TS6DS07b); this step fills the list. `move.ts`, `window.ts` and `switch.ts` are
not changed.

- `packages/db/src/copy/hooks.ts`: `registerMoveHook({ name, crossRegion?, preflight?, beforeSwitch?,
  afterSwitch? }): () => void` (the answer removes the hook); `moveHooks()` answers them in the order they were
  registered. A second hook of the same name is a `TypeError`.
- **The region rule** is a built-in hook that `moveHooks()` always puts first (`preflight` and `beforeSwitch`,
  because a file may come during the copy): the source's and the target's `region` differ, the tenant has a row
  in `tenant.file_objects` or `tenant.files`, and no registered hook has `crossRegion: true` → it throws with
  the code `cross_region`.
- The rule's two functions live in `packages/db/src/move-rules.ts`, which imports nothing of `copy/`, and are
  exported from `@erp/db`, because the staff API needs them and may not import `@erp/db/copy`:
  `crossRegionRefusal({ from, to, hasFiles, handled })` (pure) and `tenantHasFiles(tx: SqlRunner)` (one query
  for the transaction's tenant).
- A tenant without files moves, and `platform.tenants.region` becomes the target's.

Today no hook is registered. TS7B will register one that copies stored files.

## Read

- `docs/design/part-30.md` 2.21 "Cross-region" and 10.1 "Moves across regions"
- `packages/db/src/copy/hooks.ts` and `move.ts` (how the hooks are called), `packages/db/test/copy/kit.ts`
  (`scratchMulti`)
- `packages/db/src/contract.ts` `DatabaseEntry`; `packages/db/test/write-path/exports.test.ts` (the list
  `ENTRY_FUNCTIONS`)

## Owns

- `packages/db/src/copy/hooks.ts`, exports in `packages/db/src/copy/index.ts`; `packages/db/src/move-rules.ts`,
  its two exports in `packages/db/src/index.ts` with their lines and reasons in
  `packages/db/test/write-path/exports.test.ts`; `packages/db/test/copy/hooks.test.ts`

## Interfaces

- `registerMoveHook`, `MoveHook`, `MoveHookContext` from `@erp/db/copy`, for part 31 (TS7B);
  `crossRegionRefusal`, `tenantHasFiles` from `@erp/db`, for TS6DS08b and TS6DS11a.

## Done when

- `pnpm test packages/db/test/copy packages/db/test/write-path` passes, with `hooks.test.ts` on `scratchMulti()`
  (a region is changed): the order of registered hooks, a removed one, a second name; `cross_region` with a file
  object and with an old `tenant.files` row; a file that arrives after the preflight gives up the window;
  allowed with a `crossRegion` hook; a tenant without files moves to region `ca` and its region changes; every
  hook removed at the end; no case over 5 s
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The call points and what a throw does (TS6DS07b); copying file objects (TS7B); regions of Neon projects
  (TS6B).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay (`account: 'waits' | 'drops' | 'records'` of `defineJob`) if that field
  exists; if not, its report says the wanted value.
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/totals-tenant-parallel`, `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server-admin/test/plans/billing-policies`.
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (about 2,300 s since main was merged), in the background
  with a timeout of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
