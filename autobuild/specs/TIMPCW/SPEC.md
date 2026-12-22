# Spec of track TIMPCW: workspace settings of the old system

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-settings.md` ("the
design" below; section numbers, P and attack-case numbers are its; "core" is
`docs/design/part-40-core.md`). This small track shows the workspace settings the person gives
beside the present ones and hands out the calls that write them. Step ids are `TIMPCWS01` to
`TIMPCWS05`. No migration. Branch `claude/final-build-timpcw`. Needs: TIMPC, T14E and TF14 in
`main`. Not before: today no setting exists for these values. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- T14E (unmerged) plans `money.entities.update` with name, legal name, country, registration number, tax
  number, address, base currency, first month of the fiscal year and time zone.
- TF14 plans `languages.settingsSet` with default language, languages, formats and time zone.
- Both may change before they merge. S01 reads what was merged; the design's section 2, P24, says why
  nothing is built now.

## Requirements

- **Q40.542 The list.** `intake.setup.settings` (read, feature `intake.core`, input `{ projectId, values }`)
  answers per value: the present one, the given one, whether they differ, and the procedure with its
  input that writes it. It changes nothing.
- **Q40.543 The client writes** with the procedures of T14E and TF14, so their grants, checks and
  `expectedVersion` hold.
- **Q40.544 Careful values.** A base currency that already has bookings, or any value the target refuses
  to change, is shown as `cannot_change`. Nothing is ticked by itself in a workspace that has data.
- **Q40.545 A value without a place** stays `no_setting_yet`.
- **Q40.546 Isolation.** K1 rows; another person's project is `NOT_FOUND`; a person who may not read a
  setting does not get its value.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 | whole | `pnpm kpi:k1 --gate` |
| The whole way | every value T14E and TF14 take arrives, a second round shows no difference | `pnpm test packages/server/test/intake/workspace-settings.test.ts` |

## What changes for people using the app

Nothing until a screen exists; the procedure answers when `intake.core` is on.

## Independent review

Not needed when the track only hands out calls of existing procedures. If S01 finds that it must write
a setting itself, it stops and reports.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- A setting of our own. Renaming the workspace. Any screen: the line of section 7a marked [TIMPCW] goes to
  `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

P24 of the design. If only one of T14E and TF14 is merged for long, the chain session may start the track with that one; the other values stay `no_setting_yet`.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPCWS01 | What exists | build | A report: the merged procedures, their inputs, grants and refusals; the table value to procedure | sonnet, medium | opus, medium | Q40.543, Q40.545 |
| TIMPCWS02 | Cases first | test | Isolation and rights cases; the test of the whole way | opus, high | opus, high | Q40.546 |
| TIMPCWS03 | The list | build | `intake/workspace-settings.ts`, contract, procedure | opus, high | opus, high | Q40.542 to Q40.545 |
| TIMPCWS04 | Harden | harden | Refusals of the two targets, workspaces with data | opus, high | opus, high | Q40.542 to Q40.546 |
| TIMPCWS05 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, UI_DEFERRED; the "ready" message with its `Deploy:` line (nothing to do) and the deleted-files reading | sonnet, medium | opus, medium | all |

Order: as numbered.
The gates of the build steps are the step's own checks plus `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and the report line `Verify: exit 0`
(`autobuild/CHAIN_C.md`, difference 8).
