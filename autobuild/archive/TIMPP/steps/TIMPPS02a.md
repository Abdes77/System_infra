# TIMPPS02a · Recognising a system's export

## Outcome

Given the names and headers of the tables a customer uploaded, `matchProfile` says which profile they belong to and which table is which, or `null`. A wrong guess would load records into wrong fields, so doubt is always `null`. (Q40.41, first half)

## Read

- `autobuild/SPEC.md` Q40.41; `autobuild/steps/TIMPP-DETAILS.md` A, B, C
- `packages/intake/src/profile.ts`, `packages/intake/test/profile-samples.ts`, `packages/intake/src/headers.ts` (`normalizeHeader`)

## Owns

- packages/intake/src/profile-match.ts, packages/intake/test/profile-match.test.ts (new); added samples in packages/intake/test/profile-samples.ts
- packages/intake/src/index.ts (one export line for the function, one for `ProfileMatch`); packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows, if it is there; docs/DECISIONS.md (added lines)

## Do not change

- Every other file of `packages/intake`; `tools/**`, `templates/**`.

## Interfaces

- `matchProfile(tables: { name: string; columns: readonly string[] }[], profiles: readonly Profile[]): ProfileMatch | null` with `ProfileMatch = { profileId: string; score: number; tables: { table: string; profileTable: string }[] }`, rules C1 to C3. `tables` in the order given. A left-out table is recognised like any other.
- Export from `profile-match.ts` (not from `index.ts`) the function that says which header of a table each group has (C3): `planFromProfile` uses the same one.
- Pure: no input is changed, no clock, the same answer whatever the order of `profiles`. Two tables of one name: neither is recognised, since a plan names tables by name.
- **Speed.** 100 tables of 500 columns against 40 profiles, each generated to just under 262,144 bytes and accepted by `profileSchema`, answer within 2 s (the parsing is not counted). Asking every alias of every profile for every table is too slow: go from a table's headers to the groups that have them. Write `Time:` in the report; in the
  test allow 2 s, measured once after a warm-up.

**Decisions to write:** C1's order of deciding, C2's denominator, the two tables of one name.

## Done when

- `pnpm verify` exits 0 (run by you as TIMPP-DETAILS A says; the report has `Verify: exit 0`)
- `profile-match.test.ts` passes with 13 titles `match: …`: the right one of two; a renamed header out of a group's aliases; one required column missing; extra columns; a header in other case, accents and signs; a tie between profiles is `null`; one table of four recognised; none; no tables and tables without columns; two tables of one profile that both fit (more groups,
  then file name, then undecided); a split export; equal table names; a left-out table counts; 2 titles `order: …` (profiles and tables in another order give the same choice) and 1 title `speed: …`
- the package still builds for the browser

## Out of scope

- Making a plan (TIMPPS02b); real profiles.
