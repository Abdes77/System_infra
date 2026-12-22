# Spec of track TIMPD1: deciding matches and fields (pure code)

Part 40 (`docs/design/part-40.md`), the decisions of TIMPD as functions without a database. The
detailed design is `docs/design/part-40-changes.md` ("the design" below), D3 to D8, D13, 4.2 and
5.4. Step ids are `TIMPD1S01` to `TIMPD1S06`. No migration, no feature key, no procedure. Branch
`claude/final-build-timpd1`. Needs: nothing unmerged; **it can start today**. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `normalizeEmailKey` and `normalizePhoneKey` in `packages/server/src/inbox/leads-resolve.ts`:
  import them, change nothing there (TINT changes that file on a branch).
- `FieldValue` and the equality of stored values in `@erp/records`; reuse, do not write again.
- The folder `packages/server/src/intake/` is not in `main`; TIMPV1 makes
  `intake/sources/` in it. This track makes `intake/decide/` only, imports nothing of
  `@erp/intake`, and nothing of the app imports it until TIMPD2.

## Requirements

- **Q40.605 Keys.** `matchKey`, `isMatchType`, `keyHash` as D3; the same function for both sides.
- **Q40.606 Rows to records.** `matchRows` as 4.2 and D7: none, one, several records, several rows;
  records with a link are never found; the order of rows and of holders changes nothing.
- **Q40.607 Nothing by likeness.** Two keys match only when equal; a test with 500 pairs of nearly
  equal names, addresses and numbers finds none.
- **Q40.608 The base.** `fieldHash` as D8: bound to project and field; an empty value has a hash of
  its own; the input's form does not matter, only the stored form.
- **Q40.609 Field by field.** `decideField` and `decideRecord` give every line of the table of D5; a
  table test holds each line with each `wins`, required or not, base known or not.
- **Q40.610 Nothing lost.** The property of KIMP51 over a model of both sides.
- **Q40.611 The gate.** `judgeRun` with the numbers of D13 as named constants, each edge tested on
  both sides; a small workspace (20 records) is not stopped by a share alone.
- **Q40.612 The comparison.** `compareObject` as 5.4: the groups are disjoint, `unexplained` is what
  is left, sums per currency in minor units.
- **Q40.613 Fixtures.** Made-up address books in `packages/server/test/intake/decide/fixtures`
  (English, Dutch, French, Arabic names; shared addresses; numbers with and without a country code),
  written for this track, no real person, no CRM word outside `templates/crm`.
- **Q40.614 Pure.** No database, clock, network or random source; deciding 100,000 rows takes under
  2 s.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP50, pure half | 100 % of the certain pairs of the fixtures, 0 wrong | `pnpm test packages/server/test/intake/decide` |
| KIMP51 nothing lost | 10,000 seeded histories: 0 values changed here overwritten without `source`; with nothing asking, both sides equal at the end | the same |

## What changes for people using the app

Nothing.

## Independent review

Step TIMPD1S05, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). Isolation is not touched; the review examines D5 line by line against
the code, and looks for a case where a person's value is lost or two people become one.

## Frozen clauses changed

None.

## Out of scope

Reading records, tables, holds, procedures (TIMPD2); the plan's new members in `@erp/intake`
(TIMPD2).

## Decisions taken by default

D3 to D8 and D13 of the design. The functions take their own small input types, so that a change in
`@erp/intake` before its merge cannot break them.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPD1S01 | Fixtures and the cases first | test | A report of what is reused; fixtures; the table test of D5, the pairs, the edges of the gate; they fail | opus, high | opus, high | Q40.607, Q40.613 |
| TIMPD1S02 | Keys and rows | build | `decide/keys.ts`, `decide/candidates.ts` | opus, high | opus, high | Q40.605 to Q40.607 |
| TIMPD1S03 | Fields | build | `decide/fields.ts`, the property test | opus, high | opus, high | Q40.608 to Q40.610 |
| TIMPD1S04 | Gate and comparison | build | `decide/gate.ts`, `decide/compare.ts`, the speed test | sonnet, high | opus, high | Q40.611, Q40.612, Q40.614 |
| TIMPD1S05 | Harden: independent review | harden | Findings repaired, each with a test | opus, high | opus, high | Q40.605 to Q40.614 |
| TIMPD1S06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; BUILD_REPORT, DECISIONS; the "ready" message (nothing to deploy) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | the new cases run and fail, listed in the report |
| S02 | `pnpm test T/intake/decide/keys.test.ts T/intake/decide/candidates.test.ts` |
| S03 | `pnpm test T/intake/decide/fields.test.ts` |
| S04 | `pnpm test T/intake/decide/gate.test.ts T/intake/decide/compare.test.ts` |
| S05 | `pnpm test T/intake/decide` |
| S06 | the commands in its row |

Order: S01, then S02 to S04 in any order or at once (three files, no shared one), S05, S06. The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).

## Corrections of the design review

An independent review of the design (`docs/design/part-40-changes-review.md`, section 3, on the branch
`claude/part-40-review-changes`, which is never merged here) corrects rules of this track (1 to 3), and its corrected design two more (4, 5). Where
`docs/design/part-40-changes.md` on this branch says something else, these hold:

1. **`judgeRun`, `many_cleared`** (D13) also stops at 10 or more emptied values that are more than half of
   all values to write. Both edges are tested. The counts it gets may cover the last 24 hours; its shape stays.
2. **`matchRows`** (D7, 4.2) counts the holders of a key before the taken ones are removed. Two or more
   holders with at least one free: `several_records` with the free ones. Only when all are taken: the next
   field, or `none`.
3. **`compareObject`** (5.4): the second group is "linked and not here for this person"; deleted and
   unreadable are not told apart. A row counts in the first group it fits, in the order of design 5.4.
4. **`judgeRun`** (D13) answers from counts only. `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job (TIMPD) and are
   no reasons of `judgeRun`.
5. **A match is a proposal** (D13): in an unseen run the caller holds every first match as `suggested`, whatever the field. `matchRows`
   answers `one` and its comment says so.

Added by the plan (`autobuild/PLAN_REVIEW.md`): a web address with a query has no key, a departure from D3 (contract C7.12);
step TIMPD1S01b (the cases of Q40.611 and Q40.612, split from TIMPD1S01), and in TIMPD1S06
a full `pnpm verify` run to its end in place of the acceptance suite `verify` (as T14US08; `autobuild/CHAIN_C.md`, difference 8).
