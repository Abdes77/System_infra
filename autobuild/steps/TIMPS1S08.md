# TIMPS1S08 · The proposal

> **Needs the packages.** This step imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

One call proposes a complete plan from the tables by fixed rules, saved and ready to correct. Where the workspace
allows it, a model settles what the rules left open, a few tables a call, and a person who stops half-way keeps a
complete plan. What may leave for the provider is what the administrator set, never more.

## Read

- **autobuild/CORRECTIONS.md lines 6 and 8**; autobuild/SPEC.md Q40.108, Q40.109; docs/design/part-40-core.md 4.3
  (`plan.propose`), 4.4 (the setting), 5.2
- docs/design/part-40.md 14.3 "The proposal by rules"; autobuild/specs/TIMPA/SPEC.md Q40.61 to Q40.64; autobuild/specs/TIMPP/SPEC.md
- packages/server/src/intake/{plan,settings,store,targets}.ts, packages/server/src/settings-module/resolver.ts
  (`moduleSettingsFor`), packages/server/src/adapters/model.ts (`setMockFixtures`), tools/build/functions.mjs lines 50 to 62

## Owns

- packages/server/src/intake/{plan,store}.ts, packages/api-contract/src/contract/intake/plan.ts,
  packages/server/src/procedures/intake/plan.ts
- packages/server/test/intake/propose.test.ts, isolation-inputs/intake.ts, docs/ARCHITECTURE.md section 10 (row)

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
- **TIMPK as merged (chain session, 23 December 2026)**: a known kind fills a field only when the column has no header; a named, unknown header
  comes back `column_unmatched`. A two-digit birthday year and a number column with an unproven thousands or decimal sign come back open.
  `applyPlan` reads a plan as fixed after its first call: change a copy, never the plan itself.
- **Open, settled by the orchestrating session before this step starts**: 200 tables of 500 unknown headers against 50 large types take
  `proposePlan` about a minute, so the chain session (23 December 2026) says it belongs in a job, never in a request.
  autobuild/CORRECTIONS.md line 6 keeps `plan.propose` in the request. If this line still stands when you read it, report BLOCKED.
**`intake.plan.propose`** `{ projectId, expectedVersion, useAi, goOn? }` → as `plan.get` plus `source: 'profile' | 'rules' |
'rules+ai'` and `stillToAsk`. Preview refused, `ownProject`, `run_active`, `version`, `nothing_staged` (no `ready` object).

*Without `goOn`*: a profile that matches (TIMPP), else `proposePlan({ tables, targets, dictionary, hints })` over the `ready`
objects with their stored profiles, the project's options and `allowNewFields: true`, so that no column disappears unseen;
`plan_to_ask` starts anew. Then, when `useAi`, the feature `intake.ai` and the setting allow it, one model turn.
*With `goOn: true`*: plan and `plan_to_ask` come from the project, the rules are skipped, the next tables are asked. Nothing left to
ask, or `useAi` false: nothing changes, not the version either, and the answer is `plan.get`'s.

**The model.** One turn a call, in the request: `timeLimitMs` 20,000, because the hosted functions end after 30 s. **No
database transaction is open while it waits**: read, let go, ask, then `savePlan` with `expectedVersion`; a plan somebody saved
meanwhile is `CONFLICT` `version`, and the answer is dropped. The 20 s include the rules. A failure of the model leaves the plan
as it was and is never an error to the person. **A table whose turn failed counts as asked and is not put back** into
`plan_to_ask` (else a client repeats for ever): it is reported in `dropped` (code `not_finished`), and asking again is a new
`plan.propose` by the person. When the whole call throws, the tables of that call are likewise not asked again.
`plan.propose` answers `taken` and `dropped` of this one call; nothing of them is stored, the client adds them up.

**What may leave.** This step decides the level, once: the caller's `useAi: false`, then `ai.sends` through
`moduleSettingsFor(ctx)` and `mayLeave`. `off`: the model side is not called at all. Otherwise it is called with `samples`
`none` (setting `names`), `examples` or `rows`. The caller's input has no way to raise it. **Withholding by level is
TIMPA's alone** (chain session, 22 December 2026): pass tables and profiles whole and strip nothing, because stripped input loses
choices, references and ids the merge needs. The rows handed over are a bounded read from staging, never the whole table,
and none are read unless the level is `rows`. The input is built by one pure function, tested for each level.

**TIMPP and TIMPA.** Look whether `templates/crm/intake/` and `proposeWithModel` (`packages/server/src/intake/` or `src/ai/`) are in the tree. What is there is
used. What is not is one marked line, `// TIMPP: …` or `// TIMPA: …`, in `intake/plan.ts`, for whoever comes second. For TIMPA that line
is the null default of a port, `proposeModel: ProposeModel | null`, set by tests, with the signature agreed with TIMPA:
`proposeWithModel({ tenantId, userId, tables: { table, profiles }[], targets, hints?, dictionary, samples: 'none' | 'examples' |
'rows', route?, signal?, timeLimitMs?, counters?, goOn? }) => Promise<{ plan, open, source, usage, stillToAsk, taken, dropped }>`
(planned for `packages/server/src/intake/ai-map.ts` on `origin/claude/final-build-timpa`; read it there if it exists, the code wins
over this text). With null, `useAi` answers the rules' plan, `source: 'rules'`, `stillToAsk` empty.
- `stillToAsk` is `{ table: string; from: number }[]`, **opaque here**: saved in `plan_to_ask` as it comes, passed back as it is;
  look only at whether it is empty, and when it is, do not call.
- First call after the rules or a profile made the plan: `goOn: { plan, open }` with their open list (`[]` if none) and no
  `stillToAsk`. Without `open` the model may change a date order, a kept new field or a left-out column a person confirmed.
- Going on: `goOn: { plan, stillToAsk }` from the project. Between two calls only the plan and `plan_to_ask` are kept.

**Rule 14.** Rules and dictionary are `@erp/intake`'s (`loadDictionary` for the workspace's languages); usage and prices are the
`ai` folder's. The fake model in the tests uses the port; where TIMPA is in the tree, `setMockFixtures`.

## Done when

- `pnpm test packages/server/test/intake/propose.test.ts` passes: rules alone on several tables; each `ai.sends` level with the
  exact input asserted (`off`: never called); `useAi: false` under each; a file that needs three calls asks each open column once; `goOn` with nothing
  left changes nothing; a model that throws, times out, refuses, answers rubbish: the plan stays and its tables are not asked again; a save during the turn; no transaction open
  during it (asserted on the pool); a new collect empties `plan_to_ask`
- The plan it saves always passes `checkPlan` without an error, also for a role with hidden and read-only fields
- `node autobuild/steps/timps1-gate.mjs cases 1 3 16` exits 0; `pnpm test packages/server/test/isolation/procedures.test.ts
  packages/api-contract` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `TIMPP:`, `TIMPA:`, `For the chain session:` and the `Verify:` line

## Out of scope

- The prompt, the tool and merging the answer (TIMPA); profiles (TIMPP); the evaluation; a screen for the setting.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S08.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S08` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S08` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
