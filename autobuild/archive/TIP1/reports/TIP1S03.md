STATUS: DONE

# TIP1S03 · Sections and purposes

Verify: exit 0
Verify time: 2762 s

postKinds: not built. `ls packages/posts` finds nothing: `@erp/posts` does not exist in this checkout. See "For the chain session" for the name and the keys it needs.

Rule 14: nothing generic, no search. The rules for addresses, links and schemas are this product's own; only the installed `zod` is used. No file was copied from outside.

Built: `src/path.ts`, `src/sections/{define,helpers,refs,issues,address,schema-rules,index,suppliers}.ts`, the tests `sections.test.ts`, `helpers.test.ts` and `address.test.ts`, the export lines in `src/index.ts` and `src/testing.ts`, 17 instead of 15 frozen lists in `test/lists.test.ts`, 13 DECISIONS lines.

## Done when

1. **The three test files pass, nothing skipped, labels counted.** The step's vitest command with its label counter: exit 0, "455 tests passed, every label counted". Found (wanted): `section:` 20 (14), `frozen neutral:` 3 (3), `path:` 17 (8), `own code:` 21 (9), `later parts:` 6 (6), `checked by:` 8 (5), `rules:` 16 (9), `amount:` 16 (8), `percent:` 26 (8), `link ok:` 12 (6), `link refused:` 57 (27), `address:` 75 (26), `no address:` 51 (18).
2. **Exports and browser bundle.** The `node -e "import(...)"` check of the 11 names: exit 0. The esbuild command: exit 0, no output. The check of `src/path.ts`: exit 0. The grep for `RegExp(`, `eval(`, `from '@erp/` and the others over `src` finds nothing.
3. **The line `postKinds:`** stands above. `docs/DECISIONS.md` has the lines on what counts as an address and on what `schemaRules` refuses.
4. **`pnpm verify` exits 0** on the final code. Last line of `.tmp/tip1s03-verify.log`: `TIP1S03 verify exit 0`; 2379 test files passed, 34 skipped; 97310 tests passed, 63 skipped (none of this package).

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` also exit 0.

## The full verify runs, all of them

| Run | Code | Result |
| --- | --- | --- |
| 1 | before the review's repairs | exit 1 after 2811 s, one red: TIP1-F1 |
| 2 | the same | stopped with exit 143 after 393 s ("another phase failed"); it proves nothing. I did not stop it myself; the orchestrator's message to stop came while it ran |
| 3 | final code, first run | exit 1 after 2531 s, one red: TIP1-F2 |
| 4 | final code, second and last run | exit 0 after 2762 s |

No code changed between runs 3 and 4. No test, limit or timeout was changed for a pass.

## Repairs after the independent reading

Each of the ten findings was checked. For the nine that change code there are tests, and the new test files were run against the old code: 24 tests failed there, and all pass now.

1. Runs of combining marks are cut to 30 before NFKC. 200,000 signs take 13 ms (the review measured 39 s). The two halfwidth Japanese sound marks (U+FF9E, U+FF9F) are cut too: they are no marks but become some, and `normalize` was as slow on them. Both cases are in the linear test.
2. For a number every name on the way counts in `schemaRules` (`fees.setup`, `price.value`).
3. Names of tax and vat count for numbers and texts too.
4. No code change, so its test did not fail before: it shows the way that works, a section `post_kinds` with plain keys. DECISIONS line and the line for the chain session below.
5. What follows a dotted name no longer counts. Hosts made of symbols, and names that go on with a hyphen or digit, are written down as known.
6. Six abbreviations on the short list, only when nothing goes on after them.
7. The note about a good link address is a symbol of `helpers.ts`, and a refused value with nothing said is `format` at `''`.
8. A number under a free record key is named.
9. A rest that still holds an encoded byte after decoding is refused; identifiers with separators are recorded as known.
10. Numbers written as texts in an enum or literal count as figures; a default on a helper, or one its own schema refuses, is named.

Deviations:

- **What follows a dotted name** (finding 5). The brief: it counts when only punctuation follows to the end of the word. The code: that condition is gone.
- **The short list** (finding 6) has eight names instead of two, and they are exempt only when no path, query, fragment or port goes on. So `Org.nr:556677` is an address and is written with a space.
- **`schemaRules`** (findings 2, 3, 8, 10) refuses more than the brief lists, as said above. Texts keep the nearest name, so `fees[].name` is allowed.
- **The `url` of a refused link.** The brief frees only an object `outsideLink` accepts when it walks the raw value. A link without `sv` would then also get `address_not_allowed` at its good `url`, against "every other refusal of it is one `address_not_allowed`". The schema of `outsideLink` leaves a note at that place, and a good address there is not blamed. Every other object is treated as the brief says.
- **An absent part under `checkedBy`** is `missing_member` and the check is not asked.
- **Unions.** When exactly one branch has only refinement faults, zod answers with that branch itself, before `sectionIssues` can count the issues.
- `defineSection` judges the neutral value with `sectionIssues`, so an address in it is refused too.
- `docs/design/part-48.md` writes the section `postKinds`; the form of a section key in the brief allows no capital, so it will be `post_kinds`. I searched that file for the sections and helpers only and did not compare the rest.

Skipped: none.

For the chain session:

- **TIP1-F1** (`TIP1-F03-1` in the numbering of the brief). `packages/server/test/scim/harden.test.ts` line 409, "T12E harden 10: bad tokens on one workspace's host do not delay another's deactivations". Error: `AssertionError: expected 401 to be 429`. Red in run 1. Alone: 16 of 16 for the orchestrator and again for me. Green in runs 3 and 4. It compares no ids or times, so the known cause (`id.test.ts`) does not explain it; the cause was not looked into. A test that fails now and then: for the keeper.
- **TIP1-F2** (`TIP1-F03-2`). `packages/records/test/rollup/store-answer.test.ts` line 468, "memory-separate: a stored answer is not kept, a live one is, and the memory never holds a time or an advice" (json storage). Error: `Test timed out in 5000ms`. Red in run 3. Alone: 47 of 47, the test itself in 124 ms. Green in run 4. The cause was not looked into. For the keeper.
- **For the track that builds the posts:** the section is `post_kinds`. A pack writes the plain key of a kind (`arrival`); the section's own file puts `pack.<pack>.` in front before `checkPostKind` is asked. `pack.x.y` in a pack reads as an address and is not exempt, because `pack.example.com` would then be free.
