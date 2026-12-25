# TIMPPS09b · Harden: hostile input

**Waits for: TIMPKS10 (the hardened surface of `packages/intake`; its steps up to 09 are in the tree) and TIMPRS08 (the hardened readers), merged into this branch by the orchestrator.** **Both are in the tree** (merge 6dbd4b537: TIMPK finished, TIMPR 08b481945 with its repairs). If `packages/intake/test/surface.test.ts` is missing: `STATUS: BLOCKED`. Never merge.

## Outcome

You did not see this work. You attack the three functions with the worst input a file or a stored profile can hold, and repair what you find, with a test for each. (Q40.40 to Q40.45)

## Read

- `autobuild/SPEC.md` Q40.40, Q40.41; `autobuild/steps/TIMPP-DETAILS.md` A to C
- `packages/intake/src/profile.ts`, `profile-match.ts`, `profile-plan.ts` and their tests; `packages/intake/test/surface.test.ts`
- `docs/design/part-40.md` 14.3; the rules in `autobuild/steps/TIMPPS02b.md`

## Owns

- packages/intake/src/profile*.ts; packages/intake/test/profile-edge.test.ts (new); packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows; docs/DECISIONS.md (added lines)

## Do not change

- Existing tests, the fixtures, the profiles, `tools/**`, every other file of `packages/**`. What is wrong there goes under `Test findings:` or `## Fault for the chain session`; your reviewer decides the first.

## Interfaces

- Attack, each a test in `profile-edge.test.ts` or a line under `Probed:` with what happened:
  1. every size of B8 at and over its limit; names `__proto__`, `constructor`, `toString` as header, alias, id, key, option and word of an override;
  2. headers that become equal or empty after `normalizeHeader`; 500 columns named alike; two tables named alike;
  3. a profile whose references form a circle; one whose tables are all left out; targets with no field, no type, the same key twice; hints that are nonsense; a reference by the source's id to a table whose object has none, an empty override map, two words of a map that are one after `normalizeHeader` (the schema lets all three pass);
  4. the override: cells that hold the join text ` | `, are empty on either side, are 100,000 characters long, or make one key of two combinations; 500 and 501 combinations; a plan near 524,288 bytes. **No row may end as won or lost wrongly**: check with a generated table of 2,000 rows against a plain reading of the rule;
  5. frozen input (nothing is changed); a part of the answer changed by the caller changes nothing in the profile;
  6. the time of `planFromProfile` on 50 tables of 500 columns and 1,000 rows (over 10 s: repair);
  7. an exception, an open item or an issue text that carries a cell's content.
- The three functions stay the whole surface. `Figures before:` and `Figures after:`: the `READINGS` line of `pnpm exec tsx tools/kpi/crm-exports.ts --print`. No figure may fall.

**Reviewer:** if you change `packages/intake/src`, run the full verify as TIMPP-DETAILS A describes and write its line in your report too; for any other change the step's checks are enough.

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `profile-edge.test.ts` passes with at least 12 titles `edge: …`; every earlier test of the track passes unchanged; `surface.test.ts` passes with our names
- `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate` exits 0
- the report has `Probed:`, `Repaired:`, `Test findings:`, `Figures before:`, `Figures after:` and the diff of `surface.test.ts` since the merge

## Out of scope

- Vendor facts (TIMPPS09a); documents (TIMPPS10).
