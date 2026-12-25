# TIMPS1S08 · The model settles what the rules left open

> **Needs the packages.** This step imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

After the rules' plan (S08a) a model settles what they left open, where the workspace allows it: a few tables a call, in the
request, and a person who stops half-way keeps a complete plan. What may leave for the provider is what the administrator
set, never more.

## Read

- **autobuild/CORRECTIONS.md lines 6 and 8**; autobuild/SPEC.md Q40.108, Q40.109; docs/design/part-40-core.md 4.3
  (`plan.propose`), 4.4 (the setting), 5.2
- autobuild/reports/TIMPS1S08a.md; packages/server/src/intake/ai-map.ts (its first comment, `ProposeInput`, `ProposeResult`); autobuild/archive/TIMPA/steps/TIMPAS04.md; autobuild/specs/TIMPA/SPEC.md Q40.61 to Q40.64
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
- **From the review of S06b** (autobuild/reports/TIMPS1S06b.review.md, note 1; read it): `planSchema` refuses an unknown member at every depth and has limits the
  design does not name (`from.columns` 1 to 20, `join` 20, `separator` 1 to 10, `label` and `newOption` 1 to 200). `format.currency` of a profile may be a sign (`kr`), while
  `currency: { fixed }` needs a code; a number profile may have no `decimal`. In `packages/api-contract` write `import type` from `@erp/intake`: no check enforces it.
- **TIMPK as merged (chain session, 23 December 2026)**: a known kind fills a field only when the column has no header; a named, unknown header
  comes back `column_unmatched`. A two-digit birthday year and a number column with an unproven thousands or decimal sign come back open.
  `applyPlan` reads a plan as fixed after its first call: change a copy, never the plan itself.
- **From S07** (autobuild/reports/TIMPS1S07.md and .review.md): `savePlan` judges no plan, so call `checkPlan` first; it refuses while a run is active.
- **TIMPA's repaired `proposePlan` is in the tree** (merge of cd799445b; `packages/intake/src/{propose,shapes}.ts`). A money column can come back `column_unmatched` for its header alone (a currency
  in doubt, or a scale such as thousands); a header of over 10,000 signs gives no field; a plan may hold `currency: { fixed }` that is **not** the workspace's.

**`intake.plan.propose` with `goOn: true`** (S08a built the call without it, which answers a run and stays as it is): `{ projectId, expectedVersion,
useAi, goOn: true }` → as `plan.get` plus `source: 'rules' | 'rules+ai'`, `stillToAsk`, `taken`, `dropped`. Preview refused, `ownProject`, `run_active`,
`version`, `nothing_staged`, and `no_plan` when the project has no plan or no `propose` run has ended `done` since its last collect: then the `[]` of
`plan_to_ask` is only the column's default, and the model side is not called (test it). Plan and `plan_to_ask` come from the project; the rules never run here, whatever the
input. Nothing left to ask, or `useAi` false, or the feature `intake.ai` off: nothing changes, not the version either, and the answer is `plan.get`'s.

**The model.** One turn a call, in the request: `timeLimitMs` 20,000 less the time already spent on reading, because the hosted functions end after 30 s. **No
database transaction is open while it waits**: read, let go, ask, then `savePlan` with `expectedVersion`; a plan somebody saved
meanwhile is `CONFLICT` `version`, and the answer is dropped. A failure of the model leaves the plan
as it was and is never an error to the person. **A table whose turn failed counts as asked and is not put back** into
`plan_to_ask` (else a client repeats for ever): it is reported in `dropped` (code `not_finished`), and asking again is a new
`plan.propose` by the person. When the whole call throws, the tables of that call are likewise not asked again.
`plan.propose` answers `taken` and `dropped` of this one call; the client adds them up. Stored is one thing of them: an entry of `taken` with a `check` (`signs`: a number column whose
decimal or thousands sign the cells do not prove; `unread`: none of the first filled cells gives a value as it is read now) goes as `{ table, column, code }`, no cell, into `intake_projects.plan_checks` (S08a), in the commit that saves the plan. `plan.get`
answers it as `checks`, so that a person can confirm it. It goes away when the person changes that column's field in `plan.save`, names it in the new optional input
`checked: { table, column }[]` of `plan.save`, or the table or column is no longer in the plan. `checked` also settles the open `date_order` question of a column it names: a person who agrees with a guessed order has no other way to say so (S07). A mark never stops a save. An own column, because `planSchema` refuses a member it does not know.

**What may leave.** This step decides the level, once: the caller's `useAi: false`, then `ai.sends` through
`moduleSettingsFor(ctx)` and `mayLeave`. `off`: the model side is not called at all. Otherwise it is called with `samples`
`none` (setting `names`), `examples` or `rows`. The caller's input has no way to raise it. **Withholding by level is
TIMPA's alone** (chain session, 22 December 2026): pass tables and profiles whole and strip nothing, because stripped input loses
choices, references and ids the merge needs. The rows handed over are a bounded read from staging (a fixed number a table and a limit of bytes in all), never the whole table,
**and the same at every level but `off`** (corrected on 24 December 2026: this brief said "none unless the level is `rows`", against the ruling above and against point 3 of the contract in
`ai-map.ts`; without rows the merge can prove no number, choice, yes/no or reference at the default level `examples`). The rows stay on the server: `samples` alone says what is sent. So test **what leaves**, through the
procedure and the real `proposeWithModel`: with a mark in every cell, the request the model's stand-in receives holds at `names` no value of any cell and at `examples` no row and no cell outside the examples; at `rows` the
rows. `off` and `useAi: false` read no rows. At `examples` a number column the model names is taken, with its mark `signs`. The input is built by one pure function, tested for each level.

**TIMPA is in the tree** (merge of cd799445b): use `proposeWithModel` of `packages/server/src/intake/ai-map.ts`; its first comment is the contract. No port and no stand-in. Tests use
`setMockFixtures` and its own seams (`intakeAiHooks`). Change no file `intake/ai-map*.ts`; a fault there goes under `For the chain session:`.
- Every call passes `goOn: { plan, stillToAsk }` out of the project and nothing else. The job stored every table as `{ table, from: 0, type: true }`, which
  means "nothing asked yet"; `[]` means done, so then the model side is not called.
- **Nobody could be asked** (no model, no credit, no key): the call then answers an empty list with `dropped` of code `not_asked`. That is not "done" (TIMPA, 24 December 2026): keep the stored `plan_to_ask` as it was,
  so that a later call asks. The caller still gets `stillToAsk: []` with `dropped`, so a client that repeats comes to an end. After a turn that did ask, an empty list is stored. Test both, and that a later call with a model really asks.
- The list is **opaque here**: saved in `plan_to_ask` as it comes back, with all its members, and passed on as it is; look only at whether it is empty.
- It must end: a client that repeats until the list is empty always stops, also when every turn fails.
- The plan that comes back is a new object where it changed; `checkPlan` judges it before it is saved. A plan with an error is not saved.

**Rule 14.** The dictionary is `@erp/intake`'s; usage and prices are the
`ai` folder's. The fake model in the tests is `setMockFixtures`.

## Done when

- `pnpm test packages/server/test/intake/propose.test.ts` passes: each `ai.sends` level with the
  exact input asserted (`off`: never called); `useAi: false` under each; a file that needs three calls asks each open column once; `goOn` with nothing
  left changes nothing; a model that throws, times out, refuses, answers rubbish: the plan stays and its tables are not asked again; a save during the turn; no transaction open
  during it (asserted on the pool); the first call after S08a's job really asks; `proposePlan` is never called in a
  request (asserted); a `signs` and an `unread` mark is stored, shown, confirmed, and gone after a change of its column; an agreed `date_order` is settled by `checked`
- The plan it saves always passes `checkPlan` without an error, also for a role with hidden and read-only fields
- `node autobuild/steps/timps1-gate.mjs cases 1 3 16` exits 0; `pnpm test packages/server/test/isolation/procedures.test.ts
  packages/api-contract` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `TIMPA:`, `For the chain session:` (the form of `checks` and `checked`, for the screens) and the `Verify:` line

## Out of scope

- The rules and their job, profiles (S08a, TIMPP); the prompt, the tool and merging the answer (TIMPA); the evaluation; a screen for the setting.

## Note for the reviewer

A review runs the step's own tests and tries to break them: take a condition out, see a test fail, put it back. Follow each new procedure and function to all its callers.
The review report lists what you ran, what you tried and what you only read, also when you change no code.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 2,700 to 3,000 s here since the merges of 24 December 2026; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end, with nothing else running beside it.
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
