# Plan review of track TS9M (17 December 2026)

Three read-only critics read `autobuild/PLANNING.md`, the spec, `docs/design/part-32.md`, the plan
and the briefs: completeness and architecture, step design, model/effort/cost. All three ran on
Opus at high: Fable reviews wait for the owner (autobuild/CHAIN.md), so the completeness critic
that would have run on Fable is owed (autobuild/FABLE_OWED.md, row "TS9M | plan review").

## Round 1: 14 MUST, 21 SHOULD, all applied

- Exactness: a generated test of the plan translation (bucket and dims against
  `holds(intersect(read, filter))`, missing date = -infinity) in TS9MS02; coverage floors per
  node kind x field class x outcome and boundary hits for KM1; a test-local type with every
  field type (orgUnit, multiReference, attachment).
- Reuse before port: `dateToDays`, `daysToDate`, `addDays` of `@erp/formula/eval` instead of
  date arithmetic; `typeOfRecord` exported instead of a second lookup; the seeded generator in an
  importable `test/rollup/gen.ts`. Lines in docs/DECISIONS.md, TS9M section.
- Safety: dimensions must be groupable and not `id` (extractors, scope fields, match);
  `matchRollup` re-validates every candidate against the current type, staff rows included;
  `RollupPlan.empty` for contradictions; rules 1 and 2 on `intersect(read, filter)` as design 2.4
  says; role rules arrive after `expandRoleVars` with placeholders.
- Checks fail when the work is missing (own test files by path, tsx export checks); chunked
  generated cases under Vitest's 5 s; KM1 row named by step TS9MS06 (KPI_LOG already had a KM1 of
  T14P); K5-K7 compared with the start readings; review reports of the permission steps must
  exist before acceptance; constants protected and checked against design 2.16.
- Browser safety: two dependency-cruiser rules with fixtures, and a permanent esbuild bundle test.
- Models: the generator test split into its own step TS9MS08 (opus high) whose review is the
  section-12 independent review of TS9MS01 and TS9MS08 together; TS9MS04 sonnet high reviewed by
  opus high; TS9MS05 opus medium reviewed by opus high; TS9MS06 haiku medium; TS9MS07 reviewed by
  opus medium. "For the reviewer" sections from design 5.2 in the permission steps.
- Fable: the track session writes the owed rows itself as each review passes; TS9MS07 copies all
  TS9M rows into BUILD_REPORT. Retries the ladder would send to fable run on opus at high.

The step id `TS9MS01b` made by the split was renamed `TS9MS08` (CHAIN.md rule 2).

## Round 2

Not run: round 1's findings were applied point by point and validated; the plan's checks were
tried on fake input by the planning agent.

## Validate warnings, answered

- "the last step should be kind accept": CHAIN.md step 3 puts the acceptance run first, then the
  documents; TS9MS06 is the acceptance step.
- "no step of kind harden": pure functions, no data path, no table or job; design 5.2's review
  list is carried by the independent reviews of TS9MS08, TS9MS02 and TS9MS03.
