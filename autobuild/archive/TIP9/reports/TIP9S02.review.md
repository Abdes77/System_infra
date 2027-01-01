No changes needed.

Checked, for step TIP9S02 (`043e41d24..aec2cfaa6`):

- **`UNIT_MOVES`**: compared row by row with the table of the brief and of design part 48, 3.2. Same targets, `person` and `order` apart, `back` for `reserved` and `sold` only, frozen to the last list.
- **`canMove`**: rules 1 to 9 read one by one, with their order. `back` follows rules 1 to 6 as they name it and rule 8 for `backTo`; the holding and a changed holder refuse it from `sold` only, which is what rule 6 says. The three readings listed under "Deviations" in the report fit the brief.
- **`backState`, `forSaleOf`, `saleOnMove`**: read against the brief, with histories that hold an earlier `back`, a second sale on the same holding, a unit brought in as `for_sale`, and an open hold.
- **Interfaces and scope**: types and signatures are those of the brief. `index.ts`, `types.ts`, `api.ts` and `surface.test.ts` are unchanged. No frozen contract file changed. The eight decisions are at the end of the TIP9 section of `docs/DECISIONS.md`.
- **Honest tests**: `test/reference-states.ts` imports nothing and is a separate calculation in text rows and `if`s. The 81 pairs run for both askers over every combination the brief names; the 20,000 moves are counted, and every refusal reason occurs among them. To see whether the tests notice errors, I made 20 single wrong edits to `states.ts`, one at a time, in a copy outside the repository: the two test files failed for each of the 20 and passed for the unchanged copy.
- **Rules of the package**: pure, one relative import with `.ts`, no `pending` left, none of `company`, `contact`, `deal`. No stub, no copied file, no new dependency.

Ran: `node tools/db/ensure.mjs && pnpm vitest run packages/units` (6 files, 162 tests pass, 490 ms), and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full `pnpm verify` was not repeated, as the brief asks; the step's report has `Verify: exit 0`.
