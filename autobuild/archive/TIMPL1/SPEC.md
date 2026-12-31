# Spec of track TIMPL1: the shelf of learned profiles

Part 40 (`docs/design/part-40.md`, M11). The detailed design is `docs/design/part-40-changes.md`
("the design" below), L3 to L9 and section 7. This track builds what lies between two workspaces:
the closed format, the two platform tables, the four functions a workspace's server may call, and
the staff side. Nothing calls the functions until TIMPL. Step ids are `TIMPL1S01` to `TIMPL1S07`.
Platform migration `4030`; `4031` is free for a repair. No online step. Branch
`claude/final-build-timpl1`. Needs in `main`: TIMPK (`normalizeHeader`, the dictionary). The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- Staff side pattern: `packages/server-admin/src/procedures/setting-presets.ts`, its contract and
  migration `3791`; permissions in `packages/api-contract-admin/src/roles.ts`.
- Definer functions: `docs/HOWTO.md` "How to add a definer function", `packages/db/src/platform-api.ts`,
  `packages/server/test/isolation-inputs/platform-api.ts` (`ACROSS_TENANTS`).
- Unmerged branches change `packages/api-contract-admin/src/contract.ts`,
  `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/restore/outside.ts` and
  `packages/server/src/index.ts`: one added line in each; and `packages/db/src/schema/platform.ts` and
  `packages/db/src/platform-api.ts`, lists too: one added block in each.
- `packages/server-admin/src/audit.ts` keeps the input of every procedure that is not in
  `READ_ONLY_PROCEDURES`, lists of up to 20 texts word for word, unless `REDACTED_INPUT` names the member.
- `part-40.md` 14.3 has no list of date formats and none of pairs of words (formats there are free `date-fns`
  patterns). The two fixed lists are this track's own; a test proves that `planSchema` of `@erp/intake`
  takes each entry.

## Requirements

- **Q40.660 The format.** `learnedBodySchema` and `readLearnedBody` in
  `packages/server/src/intake/learned/format.ts` as L3: strict, every limit, references only to a
  table of the same body; exported from `@erp/server` with one line.
- **Q40.661 The shape is closed.** A test walks the schema and fails when a text member is neither a
  header, a key (`^[a-z][a-z0-9_]{0,39}$`), a signature nor a member of a fixed list (L6 point 1); headers are at most 60
  characters, in the normalized form, and refused when they read as an e-mail address, a web
  address, a phone number or a date or hold five digits or more (L4 rule 1). The check of a header
  is one exported function, so that TIMPL can use it on the header as the file has it.
- **Q40.662 Tables.** `4030` as section 7; `platform.intake_profiles` names no tenant in any column,
  comment or foreign key; the checks on state and body.
- **Q40.663 Functions.** The four of section 7 for the client roles only; each with its tenant,
  `intake_profiles_by_signature` with nothing that tells of one; the limits (50 open offers, 65,536
  bytes, 20 answers); the same offer twice is one.
- **Q40.664 Withdrawing.** L9, in one statement: text gone at once; a profile taken back unless
  another workspace's standing offer **with the same body** is behind it, the others going back to
  `offered`; a withdrawal and a publishing at the same moment never leave
  a published profile without a standing offer.
- **Q40.665 Staff permission.** `intake.profiles`: `owner` has it, no other role gets it by default; its label and description stand in the catalog,
  namespace `admin`, in every language (`docs/HOWTO.md`, "Add a staff permission").
- **Q40.666 Staff procedures.** `staff.intakeProfiles.*` as section 7; staff see no workspace of an
  offer; `publish` only with exactly the unfamiliar headers confirmed (the offer's list joined with the one
  the staff side works out from the body), a body that passes the
  format, and keys that the published template has; each change with its audit row, in which `confirmHeaders` is redacted; the four reading procedures are
  in `READ_ONLY_PROCEDURES`.
- **Q40.667 Leaving.** Deleting a workspace deletes its offers and leaves profiles; a restore of a
  workspace changes neither (`RESTORE_OUTSIDE`).
- **Q40.668 Staff code stays with staff.** Nothing outside the four staff packages imports the staff
  part (the existing dependency check passes unedited).
- **Q40.669 Isolation.** The functions in the K1 inputs; attack cases 18, 20, 22, 24, 25 (platform
  half), 26, 37 and 38 (what the format lets through) of section 9.
- **Q40.670 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP54 no value, the shape | L6 point 1; 5,000 seeded wrong bodies all refused by the schema and by `publish` | `pnpm test packages/server/test/intake/learned/format.test.ts` |
| K1, K2 | whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing. Staff with the permission can call the procedures; there is nothing to review yet.

## Independent review

Step TIMPL1S06, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPL1 points of section 9: a platform table is fed from
workspaces and read by all of them, so the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Making an offer from a plan, the setting, using a profile (TIMPL). Profiles in the repository
  (TIMPP). Any screen (builder rule 16): the line of section 8 marked [TIMPL1] goes to
  the closing report as `Screens owed:` (board order 79 of 23 December 2026; no row in `autobuild/UI_DEFERRED.md`).

## Decisions taken by default

L3 to L7 and L9 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPL1S01 | The format | build | A report of what is reused; `learned/format.ts`, its tests | sonnet, medium | opus, high | Q40.660, Q40.661 |
| TIMPL1S02 | Attack cases first | test | `test/isolation/intake-profiles.test.ts` (platform half), function inputs, staff cases; they fail | opus, high | opus, high | Q40.669 |
| TIMPL1S03 | Tables and functions | build | Migration 4030, `schema/platform.ts`, `platform-api.ts`, `contract.ts` of the database package, counts | opus, high | opus, high | Q40.662 to Q40.664 |
| TIMPL1S04 | Staff permission and procedures | build | `roles.ts` with its catalog texts, `intake-profiles.ts` in both staff packages, one line in `contract.ts`, the lines in `audit.ts` | opus, high | opus, high | Q40.665, Q40.666, Q40.668 |
| TIMPL1S05 | Leaving and restoring | build | One line in `delete.ts`, one in `outside.ts`, their tests | sonnet, medium | opus, high | Q40.667 |
| TIMPL1S06 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.660 to Q40.669 |
| TIMPL1S07 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPI; ARCHITECTURE (platform tables), RUNBOOK ("Review an offered profile"), DECISIONS, BUILD_REPORT (with the screen owed); the "ready" message with its `Deploy:` line (one additive platform migration, no variable) and the deleted-files reading | sonnet, medium | opus, high | all |

Build and Review are the plan's (`autobuild/plan.json`), set by the owner's rule of 22 December 2026: a build in
one package after a written spec on Sonnet at medium, across packages or in the database on Opus at high, every
review on Opus at high, no Fable.

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `pnpm test T/intake/learned/format.test.ts`; case 38 |
| S02 | the cases run and fail, listed in the report |
| S03 | `pnpm db:migrate`; `pnpm test packages/db`; cases 18, 22 and 26 |
| S04 | `pnpm test packages/server-admin packages/api-contract-admin`; cases 20, 24 and 37 |
| S05 | the tests of deleting and restoring a workspace in `packages/server-admin`; case 25 |
| S06 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S07 | the commands in its row |

Order: as numbered. The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).
