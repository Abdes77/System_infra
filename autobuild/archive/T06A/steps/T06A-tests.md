# T06A · Tests beside the whole suite (after track TVSP)

Not a step: the rules every T06A step that adds or changes a test follows. Track TVSP ("verify
speed") merged into this branch after the briefs were written and changed how Vitest runs the
node test files (`vitest.config.ts`, `tools/db/global-setup.mjs`, `tools/verify.mjs` and
`tools/verify-run.mjs`; `docs/HOWTO.md` "Write a test that runs beside the whole suite" and "Keep
pnpm verify under its limit"; `docs/DECISIONS.md`, the `TVSP` lines). What a brief requires is
unchanged; this is how its tests are written so that they pass inside `pnpm verify`.

## Where a new test file runs (nothing to register)

- `vitest.config.ts` finds every `*.test.ts(x)` by itself. No new test file is registered
  anywhere: there is no project list, shard list, list of database-using files, time-budget file
  or count baseline to add it to (`tools/test/count-baseline.json` is TVSP's record; added tests
  are allowed, it is not edited).
- A file under `packages/{db,jobs,records,permissions,config,api-contract*,server*,egress}/` or
  `tools/` runs in project `node`: it shares its worker's modules with the files that ran before it
  in that worker (`isolate: false`). It runs in `node-isolated` (a fresh module context) when it,
  or a local file it imports, shows a reason (`nodeIsolationReasons`): `vi.mock`/`vi.doMock`, an
  env or global stub, a `process.env` write, a working-directory change, a global write, fake
  timers, `vi.spyOn`, a module-state seam call (`register…(`, `reset…(`, `clear…(`, `define…(`,
  `set…ForTests(`, `…ForTests(`, `setDbRole(`, …), its own process listeners; and always when it is
  in `packages/server/test/isolation/`, `packages/server/test/permissions/` or
  `packages/permissions/test/`. That choice is automatic and either project is fine.
- A file under `packages/runtime/`, `packages/blocks/` or `apps/` runs in project `browser`
  (happy-dom, a fresh module context per file, no database); the node rules below about module
  state and the shared database do not apply to it.
- `vitest.config.ts` (with `MODULE_STATE_FILES`, `KEEP_ISOLATED_FILES`, `ALONE_FILES`), the verify
  runner, the global setup, `tools/test/**`, `packages/db/test/held-conn.ts`, `.env.test*` and
  `turbo.json` are protected in every T06A step: a test is written to fit them.

## Rules for a node test file

1. **Module state.** A shared file leaves module state as it found it. A stub, spy or fake timer it
   uses is undone in a top-level `afterEach` or `afterAll` of the test file itself
   (`vi.unstubAllEnvs()`, `vi.unstubAllGlobals()`, `vi.restoreAllMocks()`, `vi.useRealTimers()`),
   or the file is simply isolated by its reason. Pass an `env` object to a function that takes one
   instead of writing `process.env`. The feed's process memories (the shared `FeedHeads`, the
   remembered versions, the totals memory, the expire job's memory) may already hold entries from
   files that ran before in the same worker: a test takes a fresh instance from the factory
   (`createFeedHeads`, `createTotalsMemory`, an injected memory) or asserts only on its own
   tenants' entries; a reset of the process's one instance is a call named `reset…` or `…ForTests`,
   which isolates the file by itself. A file that would need `MODULE_STATE_FILES` is written
   another way (the list is protected).
2. **Shared database.** Every file of the run uses the same test databases at the same time, in an
   order that differs between runs (slowest first, shared files before isolated ones; on CI, with
   no durations, larger files first). A file never counts on another having run before it, nor on
   rows other files wrote: it reads and counts only its own tenants' rows, never walks every
   active tenant, reads mail only with `readFakeInboxSince`. A tenant with `changes.feed` gets it
   through `overrideFeatures` of `packages/server/test/permissions/support.ts` (it inserts the
   key's `platform.features` row first) or inserts that row itself in `beforeAll` before an
   override (`ensureFeatures` of `packages/server-admin/test/overrides/support.ts`): no migration
   or plan fills it (`docs/DECISIONS.md`, "TVSP close"). `feed.ticks`, the change-log parts and
   `feed.expire()` are shared by every tenant of a database: any file may empty the two slots
   ahead at any moment, so a test asserts on rows it put there only right after its own
   `feed.expire()` call, and only on its own tenant's rows.
3. **The 5 s case limit.** Vitest's default of 5 s per case holds (`vitest.config.ts` sets no
   `testTimeout`), and `pnpm verify` runs every file beside the others with one worker per CPU but
   one, beside the typecheck, lint and check lane. A case that waits with `waitForHorizonPast` or
   `pollUntil` (deadline at most 10 s), or holds a transaction on purpose, names its own limit
   above that deadline as its last argument (for example `}, 15_000);`), as many existing files do;
   say which cases do in the report. A time that decides a result is read through an injected
   clock, never by sleeping on the wall clock (a 5-second wait is a moved clock, not a sleep).
   Starting a `tsx` process or a server entry costs 2.6 to 4.4 s under load: test a tool through
   its exported `main` and argument parser in-process (as `tools/db/storage.test.ts` does), and
   start a process at most once per file, in `beforeAll`.
4. **Connections.** A fresh connection costs about 70 ms (TVSPS05): statements a file repeats go
   on one connection per role and database (one `withConn` around a case's work, or `heldConn` of
   `packages/db/test/held-conn.ts` per describe, closed in `afterAll`), never one connection per
   statement. A held connection ends every transaction it opens (an open transaction holds the
   feed's horizon back for the whole database). A database of a test's own is a copy of the scratch
   template (`createFromScratchTemplate` of `@erp/db/testing`); T06AS01's migration renames the
   template (its name hashes `packages/db/migrations`), and the global setup builds the new one
   once on the next run.
5. **Nothing loosened.** No `retry`, no `.skip`, `.only`, `.todo`, `.skipIf`, `.runIf` or `.fails`
   in a new file. An existing case is never renamed, removed, skipped, weakened or given a timeout
   or retry, and no loop bound, round or `numRuns` is lowered (`docs/HOWTO.md` "Keep pnpm verify
   under its limit", Forbidden): add cases and assertions only. To prove it, `node
   tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` after `pnpm verify`
   lists the added tests and names a lost, renamed or newly skipped one.
6. **Slow or flaky under load.** `node tools/test/count.mjs --slowest 20 .tmp/verify` names the
   slowest files of the last verify; `node tools/test/under-load.mjs --runs 20 --file <file>
   --name '<test name>'` runs one case 20 times beside the whole suite. Repair by cause as the
   HOWTO's "Allowed repairs" list says.
