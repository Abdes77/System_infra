# TADA: what every step shares

Written by the planning agent. Every brief lists this file under "Read". Order when texts disagree: the merged code; then
`autobuild/specs/part-41/NOTES.md` section 8; then `autobuild/SPEC.md`; then `docs/design/part-41.md`. A brief that says "settled"
has decided the point: follow the brief. `node autobuild/steps/tada-checks.mjs req Q41.1404 …` prints requirements; read the ones
your brief names in full, not the whole spec.

`P/` in a brief is `packages/server/src/advertising/planner/`, `PT/` is `packages/server/test/advertising/planner/`, `T` is
`pnpm test packages/server/test/advertising`. In reports write full paths.

## 1. The gate, and what you run

A full `pnpm verify` takes 1,150 to 1,900 s here, longer than a gate may. So the gate runs the step's own checks, then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for proof of one full run the **builder** made:

- `pg_ctlcluster 16 main start` first; `pnpm install --frozen-lockfile` when `node_modules` is missing. **Once, last**, when every
  other "Done when" item holds: `mkdir -p .tmp; nohup node autobuild/steps/tada-checks.mjs save <step id> > .tmp/save.log 2>&1 &`.
  Wait for it in calls of under ten minutes; never end your turn while it runs. It writes `autobuild/reports/<step id>.verify.json`
  (never edit it) and prints `Verify: exit 0 in <s> s (…)`: copy that line to the start of a line of your report. A code change after
  it makes it void; a change of a document does not.
- A run with a failing test is not `exit 0`. A failing test of this track is fixed at its cause. One the track does not touch: run
  that file alone; when it passes alone, write it at the end of `autobuild/FINDINGS.md` (id `TADA-F<n>`, file, test, how many runs)
  and in the report, and run `save` again. A step never closes on a red run.
- A full run has the container to itself: no second test run, server, browser or agent beside it.
- Never raise a limit, loosen, skip or remove a test, or add a retry or a timeout. A test ends in under 5 s.

**A reviewer never runs the full `pnpm verify`**: it runs the step's own checks and the three `--only` phases. When it changed code,
its report has the line `Changed after the full run:` naming every changed file by full path; the next step's full run covers it.

A review the plan gives to Fable is run on Opus while the account's Fable usage of the week is 70 % or more; then the reviewer adds
`| TADA | <step id> | second look at <what> (review done on Opus at high) | git log --oneline --grep '^<step id>' |` at the end of
`autobuild/FABLE_OWED.md`. The orchestrator says which case it is. No build attempt ever runs on Fable.

## 2. Free steps and waiting steps

- **A free step** (`[free]`) uses only what `main` had on 22 December 2026 (`7cdb2546`). It imports no `@erp/ads*` package and
  nothing of `advertising/` outside `planner/`, names no feature key `advertising.*`, reads no budget, and never copies, stubs or
  guesses a type or function of a missing track: a piece that needs one is not in the step. The gate runs `free` over all the track
  changed. Values the kernel will type later are plain `string` or a union derived from our own data file.
- **A waiting step** (`[after …]`) starts when the named tracks are in `origin/main` and `main` is merged in here; the gate runs
  `needs`. TADAS01 compares every name of the waiting briefs with the merged code and writes differences to `docs/DECISIONS.md`,
  "TADA: names that differ from the specs". **Read those lines first; the merged code wins over a brief.**
- **The budget list of part 39.** Lead finding takes a share of the budget, and Q41.1409, Q41.1410 and Q41.1424 will use the budget
  less that share. Until the chain session has sent the corrected list no step that reads the budget is built. The track session
  writes it, word for word, to `autobuild/steps/TADA-budget.md` with a line `Source:`, corrects the briefs and replans. Where that
  file and a brief or the spec differ, the file wins.

## 3. Rules of the track

- **The AI gives words, never a number that moves money.** `P/` imports none of `sendWire`, `applyChange`, `callWire`,
  `proposeChanges`, a wire package or a funds function.
- No call to an advertising platform or an AI provider, no real credential, no spending, no deploy, no hosted migration, no screen
  (builder rule 16: one line in the report for `autobuild/UI_DEFERRED.md`), no feature key switched on, no missing variable that
  stops the app.
- **Time.** Only `adsNow()` (TADS, `core/clock.ts`) reads the clock. Every function takes `now: string`, a UTC instant in ISO form.
  No `Date.now()`, no `new Date()` without an argument, no SQL `now()` but in column defaults and `updated_at = now()`.
- **Data.** Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`, one audit row per change of state
  with ids and codes, never a fact, a text or a person. `commitChange` wants at least one event: where the spec names none, use
  `advertising.planner.changed` with `{ id }` (nothing listens; the dispatcher settles it). An id from outside is looked up in this
  tenant's rows; another tenant's reads as "not found". No model or HTTP call while a transaction is open.
- **Money** is whole minor units with a currency; what limits spending rounds against us (costs up, allowed budgets down).
- `tools/checks/no-crm-code.mjs` refuses the words deal, contact, company, companies as identifiers or in strings of
  `packages/*/src/**/*.ts`: word lists stand in `.json` files, which it does not read.
- **Builder rule 14.** For a piece not specific to this product (a parser, a format, a known algorithm) look first at installed
  packages and Node itself, then npm, then GitHub; licences MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL; a copied file
  gets its row in `THIRD_PARTY.md`; nothing from n8n or the projects of SPEC section 4. One short search. The brief names what is
  there; the report's line `Rule 14:` says what was used. No new package is expected.
- **Never edited:** `packages/ads*`, `packages/knowledge`, `packages/server/src/knowledge/`, `advertising/{transport,funds,policies,
  changes}/`, `tools/checks/`, `docs/design/`, `docs/plan/`, `autobuild/specs/`, `autobuild/steps/`, `autobuild/plan.json`, another
  track's migration, `packages/*/test/contract/**` (else `docs/HOWTO.md`, "How to change a frozen contract").
- Size: at most about 770 lines of code and tests. More is no failure when the step is whole: write `Size: <code> + <tests>`.
- `docs/DECISIONS.md`: a choice of yours is one line `- <step id>: …` at the end, under `## Final build, track TADA` (add the heading
  once). Shared documents get added lines only.

## 4. The database

- `pnpm db:migrate` and `pnpm db:migrate --target test` bring the local databases up. A migration applied once refuses a changed
  file. **Until the track is merged a mistake in our own 4140 to 4142 is corrected in the file itself**; then the local databases are
  rebuilt: drop every database listed in `tools/db/lib.mjs` under `databases`, `pnpm db:setup`, both `db:migrate` commands, then `pnpm
  test tools/seed/platform.test.ts` once before any other test.
- Tests run beside others on one database: count only your own rows (`docs/HOWTO.md`, "Write a test that runs beside the whole
  suite"). A file that changes platform rows others read (`platform.ads_planner`) does it in a rolled-back transaction or in a scratch
  database (`createFromScratchTemplate` of `@erp/db/testing`; pattern `packages/db/test/dated/scratch.ts`).
- Test tenants: `knowledgeTenant` of `packages/server/test/knowledge/support.ts`, `createTestTenant`, `purgeTenant`, `withConn` of
  `@erp/db/testing`. All names, sites and people in test data are invented; sites end in `.example`.

## 5. Names in `main`, checked for the free steps on 22 December 2026

| Name | Where |
| --- | --- |
| `listItems(db, { category? })` → `{ id, origin, category, title, content, editedBy, … }`, active facts in display order; `createItem`, `archiveItem` | `packages/server/src/knowledge/items.ts` |
| `listSources(db)` → `{ id, url, host, … }`, oldest first; a tenant has one source | `packages/server/src/knowledge/sources.ts` |
| `tenant.knowledge_crawl_pages` (`source_id`, `url`, `state`) | migration `3702` |
| `comparable`, `cleanLine`, `cleanText`, `looksLikeInstruction`, `KNOWLEDGE_CATEGORIES` | `@erp/knowledge` |
| `runtimeReader().get(tenantId)` → `{ features, … }`, cached 30 s per tenant | `packages/server/src/middleware/tenant-state.ts` |
| `listEntities(db)`, `defaultEntity(db)` → `{ name, legalName, country, address: { line1, postalCode, city, region } }` | `@erp/records/entities` |
| `tenant.file_objects` (`status`, `content_type`, `size`, `deleted_at`); `objectStore()?.readRange({ tenantId, fileId, from, to })` | `packages/server/src/adapters/object-store.ts` |
| `imageDimensionsFromData(bytes)` → `{ width, height, type }` or undefined | `image-dimensions` (in `packages/server`) |
| `commitChange(db, change)`, `Actor` `{ userId, staffId, requestId }`; `newId()` | `@erp/db`, `@erp/db/id` |

`neutral` of `packages/server/src/knowledge/model.ts` is private to that file; `playbook.trade` stands in the inbox AI settings
(`packages/server/src/inbox/ai/settings.ts`).

## 6. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; then each "Done when" item with command and result; `Verify: exit 0 in …`; `Size:`;
`Rule 14:`; `Deviations:`; `Provides:` (exported names with their signatures, for the next builders); `Skipped:`. A frozen test or
case (`protect`) that is itself wrong: `STATUS: BLOCKED` with the file, the entry and the right value.

## 7. Side by side

Steps a brief calls independent own different files and may be built at once by two agents, never more. Shared lists
(`docs/DECISIONS.md`) then get one line each. The tool gates one step at a time, and `save` needs the container alone, so the second
agent has finished before the first full run begins.
