STATUS: DONE

Step TUI02S02a: the condition functions as types, cases and tests, before the functions. New: `packages/builder/src/condition/{types.ts,model.ts,words.ts,words-entry.ts}` (every function throws "built by TUI02S02b"), `packages/builder/test/condition/{cases.ts,cases.test.ts,model.test.ts,words.test.ts,entries.test.ts}`; `packages/config/src/index.ts` re-exports `ROLE_VARIABLES`, `parseRoleCondition` and the type `RoleVariable`.

This step ran no full verify, as the brief says: 861 tests are red by plan until TUI02S02b.

## Done when

1. `pnpm test packages/builder/test/condition/cases.test.ts packages/config/test/access-rules.test.ts`: Test Files 2 passed (2), Tests 360 passed (360). The cases: 118 kept conditions (75 shown as lines, 43 kept in words), 16 whole rules, 48 unfinished edits, 23 refused conditions.
2. `pnpm exec vitest list packages/builder/test/condition | grep -c ' > '`: 165, from all four files. This Vitest reads the source without running it, so an `it.each` counts once whatever its table holds; with `--no-static-parse` the list has 1,158 tests. My first version, with the hand-written tables as `it.each`, listed 72 by the gate's command although it ran 1,180 tests. I wrote those tables out as tests of their own to reach 150; what is asserted stayed the same.
   A run of the folder with the JSON reporter: `cases.test.ts` 288 passed, `entries.test.ts` 9 passed, `model.test.ts` 293 failed and `words.test.ts` 568 failed, each of the 861 with "Error: built by TUI02S02b" and no other message.
   `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0. `--only check`: exit 0 (its first run failed on `no-eval`, which read the word `import()` in a comment of `entries.test.ts`; the comment was reworded).
3. Each expectation names its sentence or line in the test, or is listed under `Settled:`.

Proof that the red tests can be met: I wrote both functions files and their texts as a throwaway outside the repository, ran the tests against them, and removed them again (`en.json` is unchanged). All tests of the folder, `test/forms` and `test/roles-editor` passed with `TZ` set to UTC and America/New_York. Of 28 deliberate faults put into the throwaway, 27 were caught; the one that was not (no own check for more than 200 entries) changes nothing, because the engine's check behind it refuses the same lines. Every kept condition and rule also went through `applyOps` of the draft unchanged, as TUI02S07a will need.

Settled: what the interface left open, each fixed in a test (the choices are also in `docs/DECISIONS.md`)
- Line values: a variable is `{ var }`; `in` holds a list; `hasAny` and `hasAll` take a list or ids joined by commas (as `ExprEditor` holds them); react-querybuilder's own members (`id`, `path`, `valueSource`) never reach the condition.
- `toLines(undefined)` is no line; anything else that is no condition is `null`. A stored `and` or `or` of one member, or of none, is `null`, because a group of one line is that line.
- `ne` with a variable that is never empty (`user.id`) is shown as lines; with one that may be empty it is `null` from `toLines` and unfinished in `fromLines`. `hasAny` with `user.id` is kept in words, since that variable fits person fields only.
- `fromLines` is `incomplete` also for an empty group beside a finished line (counted as one), for a list with one wrong entry (`idsOf` of `expr-rules.ts` would drop it, and would cut at 200), for a day that does not exist (`literalOf` lets 2026-02-30 through, the record store refuses it), and for lines the engine refuses for size or depth.
- Variables only the caller's server knows go both ways, although `parseExpr` refuses their names.
- `treeOf`: a comparison without a field on its left has `field: null` and all operands as values, as `access.explain` answers; "is not empty" stays `not` over `empty`. `treeOfLines` of no line, or of an unreadable path, is `unknown`, never "always".
- `idsIn` gives ids only, each once; nothing for files, options, texts and fields without a name.
- `mayReachAll` is also true for `user.groups` under `not`. A variable under `ne` counts whatever stands around it, so it may warn too often, never too seldom.
- `sentenceOf`: `t` gets keys with their namespace; operators are the texts of `records:list.op.*`, a list reads "is one of"; an option or a variable without words is said neutrally; names appear as written; two conditions of different meaning never read the same (12 pairs).
- `entries.test.ts`: type-only imports and modules loaded later do not count. For "no React", workspace packages are named and not followed: `literalOf` needs the money conversions of `@erp/blocks`, whose index loads React. For `words-entry.ts` they are followed.

Deviations:
- `OPEN_CASES` has one member more than the interface: `open`, the number of unfinished lines (0: `empty`).
- "Every `KEPT_CASES` entry marked as readable": there is no mark, all of them are readable; unreadable ones are in `REFUSED_CASES`. The draft refuses a role with a broken condition, so TUI02S07a could not open one.
- The line of a date and time holds the whole stored instant and not what `rawOf` gives. `rawOf` cuts the UTC text and `literalOf` reads it in the browser's zone, so outside UTC no such condition could be shown as lines. TUI02S03 shows the instant in the input's local form.
- `mayReachAll` is also true for `empty` of a variable that may be empty, which the interface does not name: `expandEmpty` in `vars.ts` makes it true for somebody without a primary unit, so every record is reached.

Review items:
- The gate's count of tests (item 2) is a count of written `it` calls. `--no-static-parse` in that command would count what runs.
- `ExprEditor` keeps today's fault outside UTC: a stored date and time in a block filter opens as JSON there. It loses nothing; `expr-rules.ts` was not changed.

Existing code: nothing outside was searched (platform code only, rule 14). Used: `parseRoleCondition`, `evaluate`, the test helpers of `test/forms`, the approach of `packages/formula/test/imports.test.ts`.

Skipped: none.
