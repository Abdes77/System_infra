STATUS: DONE

Twenty answers, `packages/server/test/ai-eval/ads-text/recorded/round-1/001.json` to `020.json`, each written from its request
alone, in order. No answer was changed after it was written, apart from the white space of the formatter.

Done when:

- `pnpm exec biome format --write packages/server/test/ai-eval/ads-text/recorded/round-1`, run once after the last answer:
  `Formatted 21 files in 9ms. Fixed 20 files.` The 21st file is the `manifest.json` already in that folder; it was not
  changed (git shows no difference) and I did not open it.
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts check --round 1 --from 001 --to 020`:
  `round 1: all answers asked for are there`, exit 0.

Files opened: `autobuild/steps/TADWS09c1.md` (this brief), nothing else besides the twenty requests. I listed file names (not
contents) in the prompts folder, the answer folder and `autobuild/reports`, and ran `git status --short`.

Shape repairs: none

Deviations:

- Request 001 was printed whole. For 002 to 020 the system text was compared with that of 001 by `diff` (the same each time)
  and only the user part was printed; the answer schema was printed again for 002 and compared by `diff` from 003 on.
- Each answer was written in the same shell call that then printed the next request, so every answer was fixed before the next
  request was seen. All twenty were written in one session, so earlier requests and answers were in context for later ones.
- `pnpm verify` was not run, as the brief says.

Skipped: none
