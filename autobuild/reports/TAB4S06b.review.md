# Review of TAB4S06b: `experiments.results`

One problem found and repaired. No frozen contract file changed, no path of point 5 changed, nothing copied, no duplicate implementation found.

## Found and changed

1. **Medium: outside a software test a result that cannot be told did not answer `not_known`.** `resultText` throws only under vitest; in use it answers the one line `done.unknown`. The page passed that line on with the leads beside it, so a hosted app answered another code than the contract, docs/DECISIONS.md and the tests say, and showed figures no sentence speaks of. packages/server-admin/src/experiments/results.ts, `told`: that answer is now the line `not_known` (same text, with the code of the fault) and empty `leads`, as for a report that cannot be read. New case for both homes in packages/server-admin/test/experiments/results.test.ts: "say `not_known` in use too of a test whose figures are read but cannot be told". It failed on the code as it was (`done.unknown`) and passes now.

## The questions of the brief

- **The figures that decided** (`resultReading`, packages/server/src/experiments/stored-figures.ts): every member the brief names is set (state, outcome, ends, stages, totals, `droppedAt`, `closed`, `now`). Read against `applyMove` on origin/claude/final-build-tab3-e-f-a: the stage, `droppedAt` and `watch_from` are of the same move, and `intake_until` is not touched there, so `complete` stays as it was in `waits`.
- **The page**: by id, at most 20, 90 days by `ended_at`; no draft, no running test; reports four at a time, each in its own read, none in a transaction around the page. At most one proposal can name a test (unique index in 4330 and 4331).
- **The tenant border**: `lookInto` stands before every read; each statement on a tenant's tables names `tenant_id`; a cursor of one list is refused by the others; the proposals' list answers as before with the shared check.
- **What is reported**: the kind and the code of a fault alone; no message, name, subject or id.
- **Tests**: planted rows as the brief says; exact lists grew by this entry and none was loosened. The two renamed constants and the counted words in permissions.test.ts only follow the longer list.
- **Units**: the table does not name `company` because `no-crm-code` refuses the word; the case over all families holds it. Accepted.
- **docs/DECISIONS.md**: both lines asked for are there and agree with `nextMove`.
- Speed: the measurement in the builder's report was read, not repeated.

## Run after the change

- `tab4-checks.mjs needs TAB2`, `names docs/DECISIONS.md ...`: pass
- `tab4-checks.mjs tests --count ...` of the gate: 1684 tests passed. Only the line breaks of results.ts changed after it (formatter); results.test.ts was run again: 26 of 26
- `pnpm kpi:k2 --gate`: 100% (24545 of 24545)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- The full `pnpm verify` was not run, as TAB4-common.md says for reviewers. `verified TAB4S06b` and `report TAB4S06b` were not run: autobuild/reports/TAB4S06b.verify.json is of the tree before this repair.
