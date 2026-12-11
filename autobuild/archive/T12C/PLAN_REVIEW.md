# Plan review, track T12C

One round, three read-only critics in parallel (10 December 2026):

- Completeness and architecture (fable, high): 4 MUST, 9 SHOULD.
- Step design (opus, high): 5 MUST, 9 SHOULD.
- Model, effort and cost (opus, high): 2 MUST, 9 SHOULD.

All findings were sent to the planning agent and applied, two of them differently:

- C8: the FINDINGS line for the index-plan deviation is written by the track session from
  T12CS11's report (builders do not write under `autobuild/`).
- C9: T12CS12's gate runs `node tools/checks/frozen.mjs` without `--reviewed`, because its own
  review report does not exist at gate time; the reviewed form runs in T12CS14.

Coordinator decisions taken where critics left a choice:

- `access.rules` is added in T12CS06, starting off; `builder.draftApply` refuses
  tenant-authored role variables, `via` entries and `orgUnit` fields without it; templates,
  upgrades and staff paths exempt. No UI.
- T12CS13 is opus/high with a Fable review (it may repair permission code); it records the
  full browser suite through `accept:run`; T12CS14 reuses that record when no code changed.
- T12CS12 no longer depends on the report-only K3 reading (T12CS11); T12CS15 depends on
  T12CS13 and writes "not measured" for missing readings.

Main repairs: API contract schemas carry `via`, role variables and `orgUnitDefault`
(T12CS06); `coverIssues` and `publishedHolder` handle variable roles (T12CS02, T12CS07);
malformed `via` fails closed (T12CS04); statement counts pinned against the plan commit
(T12CS07); bind-parameter bound (T12CS05); `or` nesting for many roles (T12CS02); POSIX checks;
redundant checks already covered by `pnpm verify` removed.

A second round was not needed: every MUST was applied and `node autobuild/ab.mjs validate`
reports no errors and no warnings.
