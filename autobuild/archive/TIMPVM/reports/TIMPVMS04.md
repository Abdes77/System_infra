STATUS: DONE

# TIMPVMS04: columns, cells, the walk of folders, cursor and mark

This is attempt 2: attempt 1 was refused because of the orchestrator's own commit (a change to `autobuild/steps/TIMPVMS07.md` after the step was opened), not because of the step's work.

Built `packages/server/src/intake/sources/microsoft-contacts-parts.ts` (pure, registers nothing) and `packages/server/test/intake/sources/microsoft-contacts-parts.test.ts`. On this attempt both were read against the brief again and needed no change.

## Done when (all run on attempt 2)

`pnpm exec vitest run packages/server/test/intake/sources/microsoft-contacts-parts.test.ts` with the JSON reporter added: `Tests  69 passed (69)`; the JSON says success, 0 failed, 0 pending, 0 todo, with tests in `columns | person cells | main address | birthdays | whole rows | group cells | folder walk | cursor and mark | limits` (and the one privacy test outside a describe).

- `person cells` shows every column from a whole row, empty rows and a wrong kind at every member; `main address`, `birthdays`, `whole rows` and `group cells` are tables of input and result.
- `folder walk`: three levels, a loop, 201 folders, 100 ids of 500 characters, hostile ids, `home` known, unknown, learned late and while in the list, `up` with a root that names the default folder and with more than 5.
- `cursor and mark` and `limits`: every stage written and read, damaged forms and `__proto__` give `null`, `next` over a growing tree for both reads, `queue`, 200 folders with tokens of 300 and of 2,000 characters, the largest place without tokens (at most 59,096 characters), `lost` stays.
- No name, address or folder name in a place or a mark: the last test of the file.
- Type check of the test file (`pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS04.json`): exit 0, no output.
- `node tools/verify.mjs --only typecheck` and `--only lint` side by side: exit 0 both, `pnpm typecheck ok in 0.4 s` (cached, no file changed), `pnpm lint ok in 4.9 s`.
- `node tools/verify.mjs --only check`: exit 0, `verify: pnpm check ok in 94.2 s`.
- Also compared: `PEOPLE_MEMBERS` (37) equals the connector's `PEOPLE_SELECT`, in order.
- No full `pnpm verify`, as the gate note says.

## For TIMPVMS05 and TIMPVMS06

- A new place: `{ v: 1, s: 'first', home: null, token: null, folders: [] }` for a whole read, `s: 'top'` (with the mark's `home`, `me`, `token`) for a read of changes.
- `addFolders(place, rows)` gives `{ place, cut }` or `null`; `learnHome(place, rows)` gives a place; `next(place, changes, stop)` gives a place; `queue(place, ids)` gives a place or `null`; `writePlace(place)` gives `{ text, lost }`; `writeGroupPlace(place)` gives the text or `null`.
- `markOf(place)` gives a `Mark` value. The caller writes `const mark = markOf(place); const text = JSON.stringify(mark);`, and `'none' in mark` tells it that no start for changes was kept (the `changes_not_kept` notice). This covers lost tokens, a folder without a token and a mark too long, which the caller cannot all see from `lost`.
- `w`: the caller never sets or reads it. Keep it by changing a place by spreading it (`{ ...place, ... }`), never by rebuilding it member by member.
- While a list goes on, stay on the step and set `p` (and `last` with a number); with a token, take `last` out, else `readPlace` refuses the cursor. `next` removes `p` and `last`.
- In `s: 'sub'`, `n` 0 is `home`, `n` above 0 is `folders[n - 1]`, `n` below 0 is `up[-n - 1]`. For an `up` folder that answers 400, 403 or 404, call `next`.
- `personCells(row, value)` takes the folder name as it came (it applies `folderName` itself), `null` for the default folder.

## Deviations

- The place has one member more than the brief names: `w` (optional, 0 to 200, accepted only with `s: 'sub'` and `up`). The brief's walk goes to the end of the list, then through `up`, then through the folders `up` brought. Those are appended behind the folders already walked, and a pure function with no state cannot tell from the brief's members where they begin: `n` is negative while `up` is walked, and `p` and `last` belong to the list's paging. `w` holds the list's length at the turn to `up`, so the walk goes on at `w + 1` and asks no folder twice. It is a number, so the rule on what a cursor holds stays, and it adds at most 8 characters (docs/DECISIONS.md).
- `markOf` gives the mark as a value, not as text. The brief describes its result as the object `{ v, none: true }` or the tokens (it gives `writePlace`, by contrast, a `text`), and as a value the caller can see `none` without reading its own text back. It also gives `none` for a mark over 60,000 characters (the last place may never have been written, so nothing else held its size under the runner's 65,536) and with neither `home` nor `me`.
- A birthday of year 0 means none, as year 1 does. `queue` passes over what is no id, since such a cursor could not be read back.
- The id and token patterns are written again, since `connectors/types/microsoft.ts` exports none and is not owned by this step.

## Existing code (rule 14)

Nothing searched: platform-specific code and small glue. Reused `cellOf`, `choiceCell`, `cleanText`, `isoTime` and `zod`.

## Skipped

None.
