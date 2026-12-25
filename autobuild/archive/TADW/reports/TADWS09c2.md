STATUS: DONE

Twenty answers written, 021 to 040, in number order. Each was written before the next request was shown, and none was changed afterwards.

Done when:

- `pnpm exec biome format --write packages/server/test/ai-eval/ads-text/recorded/round-1`, run once after the last answer:
  `Formatted 41 files in 9ms. Fixed 20 files.` exit 0. `git status` shows only 021.json to 040.json as new in that folder and no other file there changed.
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts check --round 1 --from 021 --to 040`:
  `round 1: all answers asked for are there` exit 0.

Files opened: none besides this brief and the twenty requests.

Shape repairs: none

Deviations:

- Request 021 was read whole. For 022 to 040 a small shell script outside the repository printed the part between `=== USER ===` and `=== ANSWER` and compared the rest (system text and schema) with 021 by `diff`; it was the same every time, so that text was not printed again.
- Before the first request, one command also printed `git status`, the last five commit titles (`git log --oneline`) and the names of the TADWS09 reports. The brief rules out git history. No commit, report or other answer was opened, and the titles held nothing about the briefs or the expected answers beyond naming the earlier steps.
- Line lengths were estimated while writing, not counted with a tool, as the brief asks.
- `pnpm verify` was not run, as the brief says. No search for existing code: nothing here is code.

Skipped: none
