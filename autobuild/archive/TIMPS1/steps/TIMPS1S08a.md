# TIMPS1S08a · The rules propose a plan, in a job

> **Needs the packages.** This step imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

One call starts a run that proposes a complete plan from the tables by fixed rules, saved and ready to correct, however wide the
files are. A run that fails or is cut leaves the earlier plan as it was.

## Read

- **autobuild/CORRECTIONS.md lines 5, 6 (amended) and 7**; autobuild/SPEC.md Q40.108; docs/design/part-40-core.md 4.3 (`plan.propose`), 4.5, 5.2 (what it says on the
  request is replaced by line 6); docs/design/part-40.md 14.3 "The proposal by rules"; autobuild/specs/TIMPP/SPEC.md
- packages/intake/src/{propose,plan,dictionary}.ts; autobuild/reports/TIMPS1S06a.md, TIMPS1S07.md, TIMPS1S10a.md
- packages/server/src/jobs/{intake-collect,intake-sweep}.ts, packages/server/src/intake/{store,collect,jobs,plan,targets}.ts

## Owns

- packages/db/migrations/tenant/4005_*.sql, packages/db/src/schema/tenant.ts and packages/db/test/intake-tables.test.ts (the list of kinds, the column)
- packages/server/src/intake/{propose,plan,store,jobs}.ts, packages/server/src/jobs/intake-propose.ts (new)
- packages/api-contract/src/contract/intake/{plan,projects}.ts, packages/server/src/procedures/intake/plan.ts
- packages/server/test/intake/{propose-job.test.ts,propose.slow.test.ts} (new), isolation-inputs/intake.ts, isolation-jobs/intake.ts,
  docs/ARCHITECTURE.md section 10 (row), autobuild/FINDINGS.md (only the case named below)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/test/isolation/intake-cases/**`; `packages/server/src/ai/**`, `packages/server/src/adapters/model.ts` (TIMPA's ground).

## Interfaces

- **From the chain session, 22 December 2026.** `proposePlan` of `@erp/intake` gets an optional input `types?:
  Readonly<Record<string, string>>` (table name to `typeKey` of a target; step TIMPKS09E, read it in the package): a table named there is not ranked,
  the rest is proposed as if the rules had found that type; an unknown `typeKey` gives no object and an `open` entry
  `{ kind: 'type_unknown', table, given }`. When a person corrects the type of a table, the fields are proposed again through
  it, never by code of our own.
- The rules alone leave about half of the columns open and one table in three without a type on tables nobody had seen
  (measured by TIMPK). Open columns and tables without a type are the ordinary case: the answers say clearly what is
  open, and the tests use such tables, not only clean ones.
- **From the review of S06b** (autobuild/reports/TIMPS1S06b.review.md, note 1; read it): `planSchema` refuses an unknown member at every depth and has limits the
  design does not name (`from.columns` 1 to 20, `join` 20, `separator` 1 to 10, `label` and `newOption` 1 to 200). `format.currency` of a profile may be a sign (`kr`), while
  `currency: { fixed }` needs a code; a number profile may have no `decimal`. In `packages/api-contract` write `import type` from `@erp/intake`: no check enforces it.
- **TIMPK as merged (chain session, 23 December 2026)**: a known kind fills a field only when the column has no header; a named, unknown header
  comes back `column_unmatched`. A two-digit birthday year and a number column with an unproven thousands or decimal sign come back open.
  `applyPlan` reads a plan as fixed after its first call: change a copy, never the plan itself.
- **From S07** (autobuild/reports/TIMPS1S07.md and .review.md): `savePlan` judges no plan, so call `checkPlan` first; it refuses while a run is active, and the job saves inside its own active
  run: except exactly that run, and test that any other active run still refuses.
- **TIMPA's repaired `proposePlan` is in the tree** (merge of cd799445b; `packages/intake/src/{propose,shapes}.ts`). A money column can come back `column_unmatched` for its header alone (a currency
  in doubt, or a scale such as thousands); a header of over 10,000 signs gives no field; a plan may hold `currency: { fixed }` that is **not** the workspace's.
  Test through the job: a foreign fixed currency stays in the plan as proposed, through `plan.save` and `plan.get`, with nothing converted; a money column with such a header
  stays an open question and is in no field of the plan.

**Migration 4005** widens `intake_runs_kind_check` by `propose` (drop and add, as the comment in 4000 foresees) and adds `intake_projects.plan_checks jsonb not null default '[]'` (what S08 fills; a new proposal
and a new collect empty it, like `plan_to_ask`). `RunKind`, the contract's list,
the schema and `RUN_JOBS` follow, so that cancel, the sweep's question to a stuck run and the restore hook know the new kind. Test each of the three.

**`intake.plan.propose`** `{ projectId, expectedVersion }` → `{ runId }`. Preview refused, `ownProject`, `run_active`, `version`, `nothing_staged` (no `ready`
object). While a `propose` run of the project is active, a second call answers **the same run**, never a second one and never `run_active`; two calls at once too.
S08 adds `useAi` and `goOn`; leave room for its other answer, a plan. The run is made by `startIntakeRun`, as `collect.start` does; `plan_to_ask` is emptied then.

**The job `intake.propose`** `{ runId }`, built like `intake.collect` (rights of the owner read anew in every slice, `commitInSlice`, cancel, pause on a workspace that cannot
write, one bounded slice, `again`, never a sleep). A profile that matches (TIMPP; if `templates/crm/intake/` is not in the tree, one line marked `// TIMPP: …`), else `proposePlan({ tables,
targets, dictionary, hints, types? })` over the `ready` objects with their stored profiles, the project's options and `allowNewFields: true`, so that no column disappears unseen.

- **A small input**, up to a bound you measure (tables x headers x target fields; one call well under 20 s on this machine): one slice, one call.
- **A wider one**: table by table, as many as fit a slice under 20 s, the type of each found by a call with that table alone (`plan.objects[0]?.typeKey`); only table
  names and type keys are kept in `progress` (correction 5). Then **one last call** with all tables and `types` filled in, in a slice of its own. Calls per table are never put together
  to a plan: references between tables, keys of new fields, repeated names and the limits of a plan are decided across all tables of one call.
- **A table name that occurs twice stays out of `types`** (measured: `types` goes by name, so with it the plan differs from that of one call; without it they are equal). Test it.
- Measured by the orchestrating session on 23 December 2026 (50 types x 200 fields x 5 labels, 4 CPUs under load, so rough): typing one table 0.3 to 0.8 s. The last call is cheap for tables
  that got a type (50 x 200 headers: 0.3 s, one call 9.7 s) and slow for open ones, which are ranked again, when headers nearly match labels (misspelt): 20 tables x 500 headers 10 s,
  35 x 500 16 s, 200 x 100 19 s; 200 x 500 did not end within 280 s. Headers unlike any label: 200 x 500 in 5 s. So take the bound from misspelt labels, over the headers of tables
  **left without a type** times the labels, and decide on the refusal after the typing, not before it.
- `proposePlan` cannot be stopped half-way, so a last call that may pass 20 s is not begun, by the measured bound: the run ends `failed` with `too_wide`, its counts (tables,
  headers, target fields) in `counts`, so that the person chooses fewer tables; the case goes into autobuild/FINDINGS.md with its figures.
- **The end is one commit**: the plan (through `savePlan`), `plan_open`, `plan_to_ask` = every table of the plan's input as `{ table, from: 0, type: true }` ("nothing asked yet" for TIMPA; `[]`
  when nothing is open), the run `done`. Before it nothing of the project changes: a failed, cancelled or cut run leaves the earlier plan, version and `plan_open`.
- The plan it saves passes `checkPlan` with the rights of then. No cell, header or label goes into an audit entry, an event or an error.

**Rule 14.** Rules and dictionary are `@erp/intake`'s (`loadDictionary` for the workspace's languages); the run machinery is S04's and S06a's. Build no second one.

## Done when

- `pnpm test packages/server/test/intake/propose-job.test.ts packages/db/test/intake-tables.test.ts` passes: several tables; a second call and two at once answer the same run;
  slices cut with the clock and `sliceMs`, never by waiting; **the sliced plan equals the plan of one call** on a set with references between tables and new fields shared by two
  tables of one type, one table left open among them (assert that the plan has references: tables get a type only with enough known columns; see O7 in packages/intake/test/propose.test.ts),
  and with a repeated table name; cancel, a cut run and a member who leaves midway keep the earlier plan; `too_wide` (with a lowered bound); a role with hidden and
  read-only fields; the sweep and the cancel know the kind; a request never calls `proposePlan` (asserted)
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/propose.slow.test.ts` passes: 200 tables of 500 headers against 50 types of 200 fields, once with unknown headers and once with misspelt labels: seconds of each slice, all under 20,
  of the last call too, or the refusal; the figures under `Slices:` in the report
- `pnpm test packages/server-admin/test/restore/intake.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/isolation/jobs.test.ts
  packages/server/test/isolation/procedures.test.ts packages/api-contract` passes; `node autobuild/steps/timps1-gate.mjs cases 1 3 16` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `TIMPP:`, `Slices:`, `For the chain session:` (the answer's exact form, for TIMPA and the screens) and the `Verify:` line

## Out of scope

- The model, `goOn`, `useAi`, `ai.sends` (S08); profiles (TIMPP); screens.

## Note for the reviewer

A review runs the step's own tests and tries to break them: take a condition out, see a test fail, put it back. Follow each new procedure and function to all its callers.
The review report lists what you ran, what you tried and what you only read, also when you change no code.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes about 2,100 s here since the merges of 24 December 2026; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end, with nothing else running beside it.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S08a.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S08a` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S08a` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
