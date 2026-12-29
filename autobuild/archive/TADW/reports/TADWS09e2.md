STATUS: DONE

Done when:

- `pnpm exec biome format --write packages/server/test/ai-eval/ads-text/recorded/round-2` was run once, after answer 040.
  Output: `Formatted 41 files in 10ms. Fixed 20 files.`, exit 0.
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts check --round 2 --from 021 --to 040`
  Output: `round 2: all answers asked for are there`, exit 0.

Files opened: none (besides this brief and the twenty requests)

Shape repairs: none

Deviations:

- Git was used once, against the brief. The very first command, which printed the brief, also ran `git status --short` and
  `git log --oneline` cut to five lines, before the brief's ban on git had been read. It showed that `autobuild/state.json` was
  modified and five commit titles (TADWS09e1, a replan, TADWS09d review, TADWS09d, TADWS09c3). The titles name steps and
  hold no wording of an answer, a rule or a result. No git command was run after that.
- Request 021 was read whole. For 022 to 040 a small shell helper in the session's scratch folder compared the system
  text and the answer schema with those of 021, and printed only the user message when they were the same. They were the same
  in all nineteen. The helper read only the request files.
- The requests were answered in order in one session, so earlier requests and answers were still in context while later
  ones were written. No answer was changed after it was written, other than white space by the formatter.

Rule 14: nothing searched, the step has no code.

Skipped: none
