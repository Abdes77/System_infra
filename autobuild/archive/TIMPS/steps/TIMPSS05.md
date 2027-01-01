# TIMPSS05 · The preview procedures

## Outcome

The owner of an import starts a preview and reads it: counts, sums, what has no home, what would be emptied, the quota, and twenty examples as they will look, with the rights of this moment.

## Read

- autobuild/steps/_common.md, "The procedures, exactly"; autobuild/SPEC.md, the lines Q40.133 and Q40.145; the design 4.3, 5.3 last part, 6 cases 7, 13, 16; reports/TIMPSS04.md
- packages/api-contract/src/contract/intake/index.ts, projects.ts, tables.ts; packages/server/src/procedures/intake/index.ts, projects.ts, tables.ts; packages/server/src/intake/preview.ts, unused.ts
- packages/server/test/isolation/intake-cases/preview.ts, ready.ts

## Owns

- packages/server/src/intake/preview-read.ts, packages/api-contract/src/contract/intake/preview.ts, packages/server/src/procedures/intake/preview.ts (new); one line each in the contract's index.ts and the procedures' index.ts
- lines in packages/server/src/assistant/rules/intake.ts, test/isolation-inputs/intake.ts, test/billing-stage/matrix.test.ts
- packages/server/test/intake/preview-procedures.test.ts; isolation/intake-cases/ready/preview.json (`["preview:7","preview:13","preview:16"]`); packages/permissions/test/matrix/part-40-load-ready/preview.json (`["preview"]`) (all new)

## Do not change

- The cases and the oracle; `intake/preview.ts` and the other files of S03 to S07.

## Interfaces

- Inputs, outputs and refusals: `_common.md`. `unusedColumns` and `unusedTables` come from `unusedOf`. `foreignCurrencies`: a plan's fixed currency that is not the workspace's (TIMPS1-F2).
- Examples are built when asked, from staged rows, through the person's store and policy of **now**: a field hidden since the run is not there, a record gone or unreadable gives `record_gone` and nothing that tells the two apart. No value is stored with a run.
- `estimatedSeconds` comes from one named constant in `preview-read.ts` that S10 measures.

## Done when

- `pnpm test packages/server/test/intake/preview-procedures.test.ts` passes: each refusal; filters and cursor; examples of all four outcomes with `clears`; an unused column and an unused table before and after the person settles them; a foreign currency; rights taken away between run and answer
- `node autobuild/steps/timps-gate.mjs cases preview:7 preview:13 preview:16` and `… matrix preview` pass
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract` passes
- typecheck, lint and check pass; `… owns TIMPSS05` passes
- **This step holds the full run of S02 to S05**: report first, then `node autobuild/steps/timps-gate.mjs run-verify TIMPSS05 --detach`, and end
- Reviewer's faults, each red: examples built with a system store; `ownProject` asked after the first read; `changing` left out; an unused table missing; `record_gone` told apart from deleted. A reviewer never runs the full verify; a changed code file asks for the two lines of `_common.md`, Reviews

## Out of scope

- `load.start` and `report.*` (S09b).
