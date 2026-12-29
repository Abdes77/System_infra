# TIMPCS03 · The attack cases first

## Outcome

Before any procedure of the set-up exists, tests say what must be refused: cases 53 to 58 of the design. They are the specification TIMPCS04
to TIMPCS06a are built to. The isolation world has a set-up in every workspace.

## Read

- autobuild/SPEC.md (Q40.524); docs/design/part-40-settings.md section 6 (K1, 53 to 58), 4.3, P2, P3, P10; autobuild/steps/DIFFERENCES.md (D9 to D18)
- autobuild/steps/TIMPCS04.md, TIMPCS04a.md, TIMPCS05.md, TIMPCS06.md, their "Interfaces": the names and answers the cases use
- packages/server/test/isolation/{intake.test.ts,api.ts,world.ts (`seedIntake`)}, isolation/intake-cases/{support,plan}.ts
- packages/server/test/intake-setup/gen.ts (`setupCase`), packages/server/test/permissions/builder-grants.test.ts (roles with single grants)

## Owns

- packages/server/test/isolation/intake-setup.test.ts (the mount list) and packages/server/test/isolation/intake-setup-cases/{support,propose,save,ops,settle}.ts (new)
- packages/server/test/isolation/world.ts, in `seedIntake`: one row of `intake_setup` with the sentinel in a label, and the table in the list it deletes before it writes (a second
  seeding conflicts otherwise). The row's `revision` is the project's own id, so no id type changes. `INTAKE_TABLES` has the table since TIMPCS02
- .env.example: `INTAKE_SETUP_CASES=` with a comment "tests only" (`env-example` asks for it); TIMPCS06 removes it

## Do not change

- `packages/server/src/procedures/builder.ts` and `publishing.ts`, `packages/config/**`, `packages/permissions/**`, `packages/records/**`,
  `packages/intake/**`, `packages/server/src/intake-setup/**` (a defect there: report it, do not repair it), `docs/contracts/**`,
  every `test/contract/**`, every screen. No row in `autobuild/UI_DEFERRED.md`.
- Files of tracks TIMPS and TIMPS2, built now on other branches: `intake/{load,rows,undo}.ts`, `contract/intake/{load,undo}.ts`,
  `intake/settle.ts`, the jobs of a load and an undo.
- Every other isolation test; all of `packages/*/src`.

## Interfaces

**Why the suite stays green.** As in `isolation/intake.test.ts` of TIMPS1: each case file exports `cases(at)`, which declares its tests;
`intake-setup.test.ts` imports each (`import { cases as propose } from './intake-setup-cases/propose.ts';`), mounts what stands in `const BUILT = [...]`, empty now, and all of
them with `INTAKE_SETUP_CASES=all`. TIMPCS04 puts `propose` into `BUILT`, TIMPCS04a `save`, TIMPCS05 `ops`, TIMPCS06 `settle` and takes the switch out. It never filters and declares no case
of its own; the gate reads that form. **The name of the switch stands only there and in `.env.example`**, not even in a comment of a case file or of world.ts: those are protected later and
TIMPCS06 must find the name nowhere. At least one plain test proves in both modes that the world's row is there.

**Every test** is titled `TIMPC case <n>: ...` and calls by path with `callAs(app, place, 'intake.setup.propose', input)`, so it compiles before the
procedures exist. An unknown procedure answers 404 as a refusal does: **first the owner's own valid call with its answer asserted**, inside the
test and not in a `beforeAll`, by one helper of `support.ts` that fails with `the owner's valid call <path> was answered 404 NOT_FOUND` (status and code as they came). With the switch on
every one fails now with that message and no other: a broken helper or seed is no red case.

| File | Case | What is tried |
| --- | --- | --- |
| `propose.ts` | 57 | a field hidden from the person, of the wished name and type: the item says `create`; neither view, notes, problems nor `counts` differ from a workspace without that field. A hidden type and a hidden option the same |
| | 58 | labels with control characters and bidirectional marks, of 10,000 characters, `=HYPERLINK(...)`, `{{ }}`: stored cleaned and at most 200 long, as text, in the view too; nothing is evaluated |
| `save.ts` | 57 | `save` with the id of a hidden field, a hidden type or a field the person may only read as `mapTo` answers byte for byte as for an unknown id; nothing is saved |
| `ops.ts` | 53 | over at least 20 set-ups of `gen.ts` stored as rows: the operations on roles are only the allow-all rule of a new type for roles with `customize`; every other member of the role is equal; no operation names a grant |
| | 54 | a person without the feature `builder`, one without a needed grant, one without `customize` and a new type: `not_allowed` with no operation, and **byte for byte the same answer with and without an open draft**. The same when an item has a problem and when the set-up is too large: never `not_ready` |
| | 55 | a colleague's open draft: `draft_open`, `own: false`, no operations and nothing of the draft in the answer; the draft and the published version are the same before and after |
| `settle.ts` | 56 | `settle` before publishing; with the revision of another project of the same person; with an object of the same id but another kind or type live; with an option missing, of a created and of a mapped item: refused, plan, version and set-up row unchanged |

Case 1 (a colleague, an administrator, another workspace) and 16 (previews) come by themselves for each new `intake.*` path, by
`intake-cases/every-procedure.ts` and the entries TIMPCS04 to TIMPCS06a write in `isolation-inputs/intake.ts`; write none here.

Before you finish, try whether the cases can be met, with **canned answers** in the working tree, taken out before the report: for each case one handler that answers
right (green) and one with the named check missing (red). Write no real proposal, operation or settling logic. The report lists both results a case.

## Working on this machine

- It has 4 processors and 15 GB. Split slow commands that do not depend on each other and share no database, port or output file, and run
  them side by side in one call. `node autobuild/steps/timpc-checks.mjs static` does so for typecheck, lint and check (about 90 to 180 s). Two vitest runs may not
  (one test database). Every check still runs as often as planned. A script you write to measure or check ends within about a minute.
- `pg_ctlcluster 16 main start` first. Format: `pnpm exec biome check --write <paths>`.
- A test file that changes something process-wide (environment, a registry, module mocks) undoes it at its end, as `whole-path.test.ts` does.
  Never touch `tools/test/count-baseline.json`; name a renamed test in the report under `For the chain session:`.
- **The whole `pnpm verify` comes last and you do not wait for it**: it takes 2,300 to 4,300 s here. First everything of "Done when". Then count the tenants of `erp_test` (`platform.tenants`), run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, `vacuum analyze` the database, count again; both counts go into the report.
  Then write the report, with `Log: /tmp/TIMPCS03-verify.log` and, alone on a line, `Verify: runs`. Then start the run, with nothing heavy beside it, and end:
  `setsid nohup node autobuild/steps/timpc-checks.mjs whole TIMPCS03 > /dev/null 2>&1 &`. This is your leave for one command after the report (RULES rule 13). Change no file after it.
  The track session waits, writes `Verify: exit 0` when the log says so, and runs the gate. Never write that line yourself.
- **After a red run** you are a fresh builder and get the failing part of the log. A failure this step caused is yours to repair. A time limit outside the
  step: run that file alone and say so in the report. Then end as above, with a new whole run.
- **Reviewer:** never a whole `pnpm verify`. Changed code: the tests of "Done when", then `static`, and in the review the line
  `Verify: tests of the changed parts, typecheck, lint, check exit 0` and a list `Changed after the whole run:` with the path of every file you changed or added (the next
  step's run covers them). Changed only `docs/`: `Verify: documents only, check exit 0`. Changed nothing: neither.
  For each refusal ask: would its test still pass without the check it names? Take it out once, see the test fail, put it back.
- The report has `Rule 14:` (what was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).

## Done when

- `pnpm test packages/server/test/isolation/intake-setup.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/tables.test.ts` passes
- `node autobuild/steps/timpc-checks.mjs red` exits 0: each of 53 to 58 has tests, all `failed` with the message above, none skipped, and a plain test passes
- `pnpm kpi:k1 --gate` exits 0 with the world's new row
- `node autobuild/steps/timpc-checks.mjs static` exits 0, run once, before the whole verify; the whole verify is started last and the report says `Verify: runs`
- The report lists every case with why it fails now

## Out of scope

- Making any case pass.

## Note for the reviewer

Permissions (section 12). For each case ask: would it still pass if the check it names were left out? If yes, repair it.
