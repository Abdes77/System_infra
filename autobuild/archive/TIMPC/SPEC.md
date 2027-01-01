# Spec of track TIMPC: the set-up of a project

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This track proposes what the workspace lacks, shows it, hands out
the draft operations and brings the plan in line after publishing. Step ids are `TIMPCS01` to
`TIMPCS09`. Migration `4010`; `4013` to `4019` are free for repairs. No online step. Branch
`claude/final-build-timpc`. Needs: TIMPS1 and TIMPCB in `main`. Not TIMPS, and no connected
platform. The chain rules are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/server/src/intake-setup/` (TIMPCB) makes proposals and operations.
- TIMPS1 has projects, staging, the plan with `needs`, `savePlan`, `checkPlan` and `ownProject`.
- `tenant.intake_source_info` (TIMPS1) holds `fields` and `pipelines` of a connected platform once TIMPVW
  is merged. This track reads it and fills it in its tests (P25).
- `builder.draftApply`, `builder.publish`, `builder.rollback` and `builder.draftDiscard` exist and check
  feature and grants in the request path. They are called by the client only (P2). `builder.ts` is
  changed by T12D and T13E: this track does not touch it.

## Requirements

- **Q40.516 Table.** `tenant.intake_setup` as section 3.
- **Q40.517 Wishes from the plan.** Every `newType`, `newField` and `newOption` of the plan becomes a
  wish; the samples of staging are not stored in it. `needs` and the wishes count the same things.
- **Q40.518 Propose, get, save.** `intake.setup.propose`, `.get`, `.save` as 4.3. A new proposal keeps ids
  and choices of equal items. What the person cannot see is not named.
- **Q40.519 Operations.** `intake.setup.ops` as 4.3; nothing while a draft is open (P3) or without the
  feature `builder` and the grants (`customize` for a new type; for a look also the feature
  `builder.theme`). It changes nothing. Keys are chosen from the whole published configuration (5.1,
  step 4).
- **Q40.520 Settle.** `intake.setup.settle` as 5.1, step 5: every object checked by id, kind and type;
  then the plan names keys and option ids; repeating it is harmless.
- **Q40.521 Leaving out.** Without the builder, items can be mapped or left out (P11); the load still
  works with `leaveOut`.
- **Q40.522 Taking back.** `undo` in the view and `intake.setup.revert` as P12.
- **Q40.523 Look and project options.** Name shown and logo as an item of kind `look`; the logo must be a
  file the builder's `themeUpload` gave. Country, currency and time zone through
  `intake.projects.update`. Other settings are listed as `no_setting_yet` (P24).
- **Q40.524 Isolation.** K1 rows for table and procedures; attack cases 53 to 58.
- **Q40.525 The whole way.** A test drives the real procedures as a client would: plan, propose, ops,
  `draftApply`, `publish`, `settle`, preview-ready plan; then `rollback` and `revert`.
- **Q40.526 A cut anywhere.** The same test stopped after each call and started again ends the same.
- **Q40.574 Wishes from a platform.** `fields` and `pipelines` of source info are joined with the plan's
  wishes as 5.1, step 1; a field with the same source key is one item; an item of a wrong shape is
  passed over and counted.
- **Q40.527 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1, K2 | whole; cases 53 to 58 refused | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| The whole way | products, jobs and properties with 3 fields each, two pipelines and 12 stages: published and settled, 0 open `needs`, 0 doubles after a second round | `pnpm test packages/server/test/intake/setup.test.ts` |

## What changes for people using the app

Nothing until `intake.core` is on. Then the procedures answer; there is no screen. New fields and
stages appear for the workspace only when a person with the right publishes them.

## Independent review

Step TIMPCS08, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPC points of section 6. It also reads Q40.513 of TIMPCB. The track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Reading a platform (TIMPVW fills source info). People (TIMPCP).
- Address, language, fiscal year (TIMPCW). Pages for new types, and any screen: the lines of section 7a
  marked [TIMPC] go to `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

P2 to P5, P9, P11, P12, P24 and P25 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPCS01 | What exists | build | A report: `savePlan`, `needs`, the builder procedures, how grants are read in a handler; differences to the design | sonnet, medium | opus, medium | Q40.517 |
| TIMPCS02 | Table | build | `4010_intake_setup.sql`, `tenant-tables.ts`, `schema/tenant.ts`, the lists of core step TIMPS1S02 | sonnet, medium | opus, medium | Q40.516 |
| TIMPCS03 | Attack cases first | test | `test/isolation/intake-setup.test.ts`, inputs; they fail until S04 to S06 | opus, high | opus, high | Q40.524 |
| TIMPCS04 | Propose, get, save | build | `intake/setup.ts`, contract and procedures; wishes from plan and source info | opus, high | opus, high | Q40.517, Q40.518, Q40.521, Q40.574 |
| TIMPCS05 | Operations | build | `setup.ops` | opus, high | opus, high | Q40.519, Q40.523 |
| TIMPCS06 | Settle and revert | build | `setup.settle`, `setup.revert`, the `undo` part of the view | opus, high | opus, high | Q40.520, Q40.522 |
| TIMPCS07 | The whole way | test | The tests of Q40.525 and Q40.526 against the real builder procedures | opus, high | opus, high | Q40.525, Q40.526 |
| TIMPCS08 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.516 to Q40.526, Q40.574 |
| TIMPCS09 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, UI_DEFERRED, DECISIONS; the "ready" message with its `Deploy:` line (one additive migration, no variable) and the deleted-files reading | sonnet, medium | opus, medium | Q40.527 |

Order: as numbered.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
