STATUS: DONE

`settleTypes` is in `packages/server/src/intake/ai-map-types.ts`, with 29 tests titled `type:` in `packages/server/test/intake/ai-map-types.test.ts`. In `ai-map-answer.ts` only the four new codes of `DropCode` and the export of `newFieldFor` changed.

Verify: exit 0

## Done when

1. `pnpm verify` exits 0: `.tmp/timpas03b-verify.log` ends `verify: pnpm test ok in 1476.0 s`, `verify: ok in 1476.1 s`, `exit 0`; `Test Files 1606 passed | 26 skipped (1632)`, `Tests 64465 passed | 48 skipped (64513)`. **The orchestrator ran it, not this builder**: a container restart cut the builder's own run, and the orchestrator ran the same command again on the working tree as it was left. No file under "Owns" is newer than the log.
2. At least 20 tests `type:` and every earlier test: `pnpm test packages/server/test/intake/` gives `Test Files 5 passed (5)`, `Tests 155 passed (155)`; 29 of them are `type:`.
3. What the tests hold, none with a share or limit of TIMPK's rules:
   - every open fixture table with an expected type, taken out by hand, gives the plan and `open` of `proposePlan` with `types`, alone and between two other tables, whose objects stay the same objects;
   - a type the rules would not have found; each code; good beside bad; first entry of a table stands;
   - `sourceId` set, and unset with one repeat in the last row;
   - `Email` stays mapped by the rules after `mergeProposal` although the answer says `note`;
   - a key taken by another object of the type (`_2`, shared when type and label are equal);
   - `__proto__` as a table; 50 objects; the byte limit; a new type and its key; a reference between two settled tables, to a table that did not get in, and to one outside the run;
   - `proposePlan` called once with the settled tables only, and not at all without a settled type;
   - every result: inputs unchanged, `planSchema` passes, no more errors of `planIssues` than before.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok` on the final code (and again inside the full verify).

Codes:

| Code | Meaning |
|---|---|
| `unknown_type` | the type is no target: nonsense, empty or hidden from the caller |
| `type_unclear` | `typeKey` and `newType` both, or neither, for a table asked for its type |
| `new_type_not_allowed` | `newType` without `hints.allowNewFields` |
| `type_settled` | the table has an object already |
| `unknown_table` | (existing) the file has no such table; `table` is null |
| `not_asked` | (existing) the table was not asked for its type |
| `too_large` | (existing) 50 objects or the plan's bytes; the table stays open |
| `invalid_plan` | (existing) the object would bring a new error, or the table has no name |

Time:

12 tables of 500 columns with 1,000 rows, all settled as `person`, profiles read before the clock started: 182 ms (12 objects, 376,215 characters of plan, 3,600 open items, nothing dropped). Measured once with a temporary test that was removed afterwards.

Deviations:

- The brief speaks of 40 open fixture tables with an expected type. `FIXTURES` without `HELD_OUT` has 40 tables, 34 of them with an expected type; the tests run those 34 (from `tables/*.ts`, so no held-out file is loaded).
- Objects go in in the rules' load order (a referenced object first), each at its table's place in the file. In file order, a table that refers to a later one would bring `unknown_reference_object` and lose its type. When a referenced object does not fit, the one that refers to it keeps its type without that field, and the column is `reference_unresolved` (docs/DECISIONS.md).
- A new type's key is also unlike every `referenceTo` of the targets, so a reference to a hidden type never lands in it.

Verify notes: none.

Use existing code: no search was made; the step is specific to this product (rule 14). It uses `proposePlan`, `planSchema`, `planIssues` and `loadOrder` of `@erp/intake` and `newFieldFor` of `ai-map-answer.ts`.

UI: none was due.

Skipped: none. The step has no live check.
