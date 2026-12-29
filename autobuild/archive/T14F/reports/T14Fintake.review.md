# Review: T14F, the field type `legalEntity` in part 40's intake (23 December 2026)

**Approved.** Commit 509089c6e. I found no defect that needs a fix. Two low notes are below.

## Read and run

- Read: the commit; `packages/server/src/intake-setup/` (`fields.ts`, `ops.ts` and `stages.ts` in the parts that choose or check a field, `match.ts` in the parts that read existing fields and write notes); `packages/server/src/intake/decide/keys.ts`; the changed tests; the type lists in `packages/intake/src`; part 14 (4.5, D14), part 40 changes D3, part 40 settings P6 and P7, part 40 section on transforms; the T14F and intake sections of `docs/ARCHITECTURE.md`.
- Run in the separate checkout: `packages/server/test/intake-setup` and `packages/server/test/intake/decide`: 21 files, 839 tests passed, none failed. Biome on the four changed code files: clean.
- Not run: the full verify, type check, other suites.
- **Side effect of my first run.** Vitest's global setup ran against the shared local test database while the long run was going. It applied 0 migrations, closed 124 test tenants older than 5 minutes and deleted 0. It started at about 22:10 UTC, so it closed only tenants made before about 22:05. The long run I saw (`vitest run packages/server/`) started at 22:09:39, so its tenants were too new to be closed. The migration files of both checkouts are equal, so its scratch template was not replaced. All later runs used a temporary configuration without the global setup.

## Answers

1. **Treated as the design means: yes.**
   - D3 names five match types and says any other type cannot be one. `isMatchType` is a list of the allowed types, so `legalEntity` was already refused.
   - P7 does not name `orgUnit` or `legalEntity`. Text is still the right choice. The value of another system is not the id of a company here, so a kept type would refuse every value (`invalid_format` or `unknown_entity`). A kept type would also let a set-up make a field that the builder offers only with `money.entities` (D14). Text keeps the old value, and the note `became_text` tells the person.
   - An existing `legalEntity` field: a wish with the same name gives a new text field beside it, with the note `other_type_exists` (P6). I also ran this with a required field with the key `x_seller`: the new field gets a key of its own and the old one is not changed. A person's mapping to it gives `not_fitting` and no operation. The roles (stage, tags) accept only choice fields, so they give no way around this.
2. **Nothing is weakened.**
   - "keeps a type that needs nothing more": the number 12 stays, so the same twelve types are tested. The type left out is tested in the next case, with the whole result compared.
   - The two "fitting" tests: the filter takes away `legalEntity` only as the wish. As the existing field it is still tried against every other wish in "fits exactly four wider types". The new case covers the pair that is taken away, and tries all 18 wishes against both types. What a `legalEntity` wish does fit is covered too: it is equal to a text wish, and text is tested.
   - `cases/keys.ts`: one row and one entry more, none removed. The number thirteen in the comment is right (18 types, 5 match types).
3. **The tests catch the faults**: see the table.
4. **The new line in `docs/DECISIONS.md` is true.** Checked: `wantedField`, both notes, `not_fitting`, `isMatchType` not changed by the commit, `@erp/intake` may import only `@erp/money` (`.dependency-cruiser.cjs`), no transform fills the type (`FILLS` in `packages/intake/src/plan.ts`), and no package uses `@erp/intake` yet.

## Sabotage (3 faults, each restored; `git diff` is empty)

| Fault | Red |
| --- | --- |
| The `legalEntity` case removed from `wantedField` | 3: "makes text of an unknown type, an organization unit and a legal entity"; "fits no wish into an existing organization unit or legal entity field"; "leaves a field of a unit or a legal entity alone, also when a person maps to it" |
| `isMatchType` accepts `legalEntity` | 2: "legalEntity cannot be a match field"; "legalEntity: no match type" |
| `fitsField` accepts a text wish for a `legalEntity` field | 3: "fits exactly four wider types"; "fits no wish into an existing organization unit or legal entity field"; "leaves a field of a unit or a legal entity alone, also when a person maps to it" |

## Findings

1. **Low, for later:** `@erp/intake` has the list of field types three times (`types.ts`, `plan.ts`, `headers.ts`), without `legalEntity`. Whoever first builds targets from the schema must add it there with no fitting column kind, or leave such fields out. The decision line says this already.
2. **Low, wording:** P7 in `docs/design/part-40-settings.md` does not say that a wished organization unit or legal entity becomes text. Only the code and the decision line do. One sentence at the next change of that document is enough.
