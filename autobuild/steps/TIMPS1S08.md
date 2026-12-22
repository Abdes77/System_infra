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

**`intake.plan.propose`** `{ projectId, expectedVersion, useAi, goOn? }` → as `plan.get` plus `source: 'profile' | 'rules' |
'rules+ai'` and `stillToAsk`. Preview refused, `ownProject`, `run_active`, `version`, `nothing_staged` (no `ready` object).

*Without `goOn`*: a profile that matches (TIMPP), else `proposePlan({ tables, targets, dictionary, hints })` over the `ready`
objects with their stored profiles, the project's options and `allowNewFields: true`, so that no column disappears unseen;
`plan_to_ask` starts anew. Then, when `useAi`, the feature `intake.ai` and the setting allow it, one model turn.
*With `goOn: true`*: plan and `plan_to_ask` come from the project, the rules are skipped, the next tables are asked. Nothing left to
ask, or `useAi` false: nothing changes, not the version either, and the answer is `plan.get`'s.

**The model.** One turn a call, in the request: `timeLimitMs` 20,000, because the hosted functions end after 30 s. **No
database transaction is open while it waits**: read, let go, ask, then `savePlan` with `expectedVersion`; a plan somebody saved
meanwhile is `CONFLICT` `version`, and the answer is dropped. Every failure of the model leaves the rules' plan and the tables
in `stillToAsk`; it is never an error to the person. Each open column is asked once.

**What may leave** is decided here, once: the caller's `useAi: false`, then `ai.sends` through `moduleSettingsFor(ctx)` and
`mayLeave`: `off`: not called. `names`: `samples: 'none'`, and the profiles go without `examples` and without the values in `format`. `examples`:
at most 5 values a column, 80 characters each. `rows`: also at most 20 whole rows a table, read from staging only then. The caller's
input has no way to raise it. The input is built by one pure function, tested for each level against a fixture whose every
cell is unmistakable.

**TIMPP and TIMPA.** Look whether `templates/crm/intake/` and `proposeWithModel` (`packages/server/src/intake/` or `src/ai/`) are in the tree. What is there is
used. What is not is one marked line, `// TIMPP: …` or `// TIMPA: …`, in `intake/plan.ts`, for whoever comes second. For TIMPA that line
is the null default of a port, `proposeModel: ProposeModel | null`, set by tests: `(input: { tables, targets, plan, open, toAsk, samples, sample
rows, timeLimitMs, signal, … }) => Promise<{ plan, open, stillToAsk, source, usage }>`. With null, `useAi` answers the rules' plan, `source: 'rules'`,
`stillToAsk` empty. **TIMPA's spec still says 60 s, one call and no `stillToAsk` or `goOn`**: the core design is the later text and
wins here. Write under `For the chain session:` in the report exactly what TIMPA must take and answer.

**Rule 14.** Rules and dictionary are `@erp/intake`'s (`loadDictionary` for the workspace's languages); usage and prices are the
`ai` folder's. The fake model in the tests uses the port; where TIMPA is in the tree, `setMockFixtures`.

## Done when

- `pnpm test packages/server/test/intake/propose.test.ts` passes: rules alone on several tables; each `ai.sends` level with the
  exact input asserted; `useAi: false` under each; a file that needs three calls asks each open column once; `goOn` with nothing
  left changes nothing; a model that throws, times out, refuses, answers rubbish; a save during the turn; no transaction open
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
