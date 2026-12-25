# TIMPVNS05: review

No error found in `packages/server/src/intake/sources/notion-window.ts`; it is unchanged. Three gaps in the tests, all repaired in `packages/server/test/intake/sources/notion-window.test.ts`:

1. **Minor: the test for a plain date proved nothing.** `2026-01-01` stood after a time of the same day and was refused by the order check, so the test passed with the guard for plain dates taken out. It now uses `2026-01-02`; without the guard it fails (tried).
2. **Minor: a wrong refusal could hide.** `generated` accepted a refusal when any minute of the table held the limit. It now looks at the refused minute itself.
3. **Minor: `gone` was not checked on made tables.** Now the sum of `gone` is at most the number of trashed rows. With `gone` always `held`, all eight seeds fail (tried).

## Checked

- A vendor model of my own (scratch, not committed): 240,000 tables in four seeds of 60,000. Odd minutes, times with seconds, limits 1 to 12, page sizes from 1 to past the limit, empty pages with a cursor, rows trashed, restored and made between any two pages, `capped` on every page or on the last only. No row lost, none twice, no `bad_answer`, no endless read (at most 70 questions), no refusal in a table whose minutes all stay under the limit, no `gone` in a still table. About half the tables ended `refused`.
- 13 changes to the source, one at a time, against the builder's tests: 12 were caught, the 13th is item 1. The source was put back each time.
- The code against rules 1 to 5, `bad_answer` and `gone` of the brief; the head of the file; both DECISIONS lines; files of the step inside what it owns. `autobuild/handoff/TIMPVN.md` in the same commit is the track session's.
- The builder's note holds: a vendor that answers an empty last page with `capped` while a minute is followed gets `refused`, even if that minute is under the limit. That is rule 1 as written; no row is lost or repeated. TIMPVNS01 does not state how Notion behaves here.

## Runs after the changes

- `notion-window.test.ts`: 30 passed, none skipped, the slowest 61 ms.
- `tsc --noEmit` on the test file with a temporary config, removed after: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: not run, as the brief says; TIMPVNS07 covers it.

Frozen contract files changed: none. Copied files: none.
