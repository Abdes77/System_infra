STATUS: DONE

# TIMPCBS05 · Harden: 200 generated set-ups

KIMP40 holds on 200 fixed seeds and is measured on every test run. The generator found real faults in `match.ts`; they are repaired. New in
`packages/server/test/intake-setup/`: `gen.ts`, `generated.test.ts` (31 tests), `edge.test.ts` (20). Changed: `match.ts`; nine new tests in
`match`, `revise` and `stages.test.ts`; seven lines in `docs/DECISIONS.md`. No existing test was changed or loosened.

KIMP40: `KIMP40 200 set-ups: 0 role changes, 0 doubled fields, 0 operations on a second run`. The file run alone takes 8.0 to 9.0 s (six runs of the final
generator; limit 10 s). That is close to the limit: this machine gave 10.0 to 10.5 s before I made the average set-up smaller (see Deviations).

## Done when

- `node autobuild/steps/timpcb-checks.mjs tests 165 'KIMP40:>=21' 'KIMP40: reading' 'generator:>=8' 'large:>=3' 'review 1:' ... 'review 7:'`
  -> `302 tests passed`, `timpcb-checks tests ok`, exit 0 (21 `KIMP40:`, 10 `generator:`, 4 `large:`)
- Rules broken on purpose: eleven, each fails the generated tests; listed under `Probed:`
- `pnpm test packages/builder/test/schema-editor/intake-type-ops.test.ts` -> `Tests 20 passed (20)`
- `... types`, `... pure`, `... expected` -> ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another -> exit 0 each. After
  them I corrected four types in the two test files; the full verify ran after that and has the same phases.
- Full `pnpm verify`, one run on the final code -> `verify: ok in 1320.8 s`, `exit 0`; 51,062 tests passed, none failed, 46 skipped

Verify: exit 0

## Repaired:

All in `match.ts`. With the old file and the new tests, 14 tests fail. In 2,000 heavier seeds the old file gave doubled fields in 32, wishes that went to
another field or option on a second run in 29, and operations on a second run in 2.

1. **Doubled field.** A phone wished before a text of the same name, from two sources, got a field of its own beside the text field that could hold it. The
   wider type is now created first. Held by `KIMP40:` and `round 5: makes the wider of two types, whichever wish comes first`.
2. **Operation on a second run.** Two wishes of one name could change places in the next run (one had used a wider field, or one found by its key), and
   their options were then missing. Held by `KIMP40:` and two tests `lets two wishes of one name not change places in the next run`.
3. **The "Known limit" of TIMPCBS03.** A column of another source could move a won stage to an added option on a second run. Held by
   `closes the records of a column that has the label of a won stage` and `makes one new option when a column has the label as an open one`.
4. **Options left out for lack of room** still decided where a stage goes. Held by `counts no options that are left out because there is no room`.
5. **Options mapped by a person to something else** took room in their field although `setupOps` refuses them, so another wish got a doubled field. Held by
   `takes no room for options that a person maps to something else`.

The first version of repair 2 made confirming an unchanged item move another one; two tests `revise: who confirms what is proposed changes nothing` hold that.

## Probed:

**Rules broken on purpose**, one at a time, each put back (compared byte for byte). Failed tests of the 31 in `generated.test.ts`:

| Rule broken | Failed |
| --- | --- |
| roles updated once per type | 22 |
| matching without round 1 | 21 |
| the rule also for roles without `customize` | 21 |
| a role's rules replaced, not added to | 21 |
| options compared with case | 21 |
| label field only for a type of this call | 20 |
| keys not taken from `live` | 20 |
| 50 options too many allowed | 15 |
| names compared by Latin letters only | 9 |
| round 5 in the order of the wishes only | 4 |
| repair 2 switched off | 1 |

**More seeds.** 12,000 further seeds on the final `match.ts`, with more CRM workspaces and more wishes than the fixed ones: no role change, no doubled field, no
operation on a second run, nothing threw. Six seeds showed something smaller, see "Known limits".

**What the generator does not reach** (`edge.test.ts`); all of these gave the right result without a repair:

1. A field the workspace removed from its template is made anew.
2. Stages get one field of their own when the template's stage field is removed.
3. A won stage is added when the closing option was removed.
4. A template field with another name is found by that name.
5. A hidden record type of the wished name: a second type with another key, and nothing tells of the hidden one.
6. Items and wishes that went through JSON, with keys such as `__proto__`: the same operations.
7. Items in reverse order: the same objects.
8. One id for two things: `id_taken`, and the first is made.
9. Another workspace language on a second run: nothing new.
10. A colleague made the same field in between: used after `reviseSetup`.
11. Unicode: "İstanbul", full-width letters, a separate accent, a Greek final sigma and a separate voice mark meet; a Cyrillic "С" does not meet a Latin "C".
12. Two labels equal only after the cut to 200 characters: two fields, one option.
13. A field with the highest order a number has: the new ones stay finite.
14. A field with 250 options is used when it has all wished ones, and none is added.
15. A role someone narrowed for the new type stays as it is.

**Large**, each whole test measured once (target 5 s; no test asserts a time):

| Case | Time |
| --- | --- |
| 5,000 fields of one label | 0.7 s |
| 500 types, 20 roles, a field per type | 0.3 s |
| 200 fields with 200 long options | 3.2 s |
| 500 types of one name whose choices have no room for each other | 3.1 s |

In the third only the first two batches are applied, not all: together they make about 47 MB, which `applyOps` reads again for every batch, and that took over 12 s.
The size limit is checked on every batch.

**Known limits.**

- In 5 of the 12,000 seeds, confirming about a third of the items unchanged altered the proposal of another item. In 1, a wish went to another field on a second
  run, without an operation. The old code did the first in 1 of 2,000 and the second in 29 of 2,000.
- The case left by the review of TIMPCBS02b (many choice fields of one name without room) is still quadratic. TIMPC should limit the number of wishes.
- A formula over a type that gets a second reference still becomes invalid (TIMPCBS04); it is a stated exception in the test.

## Rule 14:

Looked for: a seeded generator and property tests. This repository: `Rng`, `deepFreeze` and `canon` of `packages/config/test/gen.ts`, used. Installed packages:
`fast-check` is not installed, so by the brief it is not used. npm registry, one search: `@fast-check/vitest` came up. No package added, no file copied.

## Deviations:

- **Rule 3, "doubled"**: a created field does not count as doubled when some source has wishes in both fields. By the literal text ("no wish of the same source
  uses") two wishes of one source and one of another could never pass, whoever creates the first field. The line is in `docs/DECISIONS.md`.
- **Rule 1, `unsound`**: two results are exceptions. A choice without options was invalid before (the brief asks for such fields), and the formula case above. Both
  conditions are checked, not only the code.
- **A changed rule of TIMPCBS02b**: "only a field that an earlier wish creates is used again" now holds within one type only (repair 1).
- **Size of the set-ups**: to stay under 10 s, 13 of 100 workspaces are drawn on the CRM template and most set-ups have fewer than 25 wishes. The range is still 0 to 60,
  every feature the brief lists is counted by a `generator:` test, and the 12,000 seeds above used the heavier mix.
- "At least a third of the names meets something" is counted without the big set-ups, whose hundreds of tables and columns have to be new.
- More than asked: the second run must also put each wish into the same field and option.
- Cuts are compared as workspace documents without `rev`, not as effective configurations.

## Skipped:

None.
