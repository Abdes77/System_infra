STATUS: DONE

Done when:

- The format command was run once, after the last answer:
  `pnpm exec biome format --write packages/server/test/ai-eval/ads-text/recorded/round-2`
  Output: `Formatted 21 files in 8ms. Fixed 20 files.` The folder held one file besides the twenty answers; it was
  not opened and the formatter did not change it.
- The shape check exits 0:
  `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts check --round 2 --from 001 --to 020`
  Output: `round 2: all answers asked for are there`, exit code 0.
- The two lists below.

Files opened: none (only this brief besides the twenty requests)

Shape repairs: none

How it was done: the requests were read in order, one at a time, and each answer was written before the next request
was opened. No answer was counted, tested or changed after it was written, apart from the white space of the formatter.
One `git status --short` ran together with reading the brief, before its rule against git commands was known; it
showed only `autobuild/state.json` as changed, and no history was looked at.

Deviations: `pnpm verify` was not run, as the brief says.

Skipped: none.
