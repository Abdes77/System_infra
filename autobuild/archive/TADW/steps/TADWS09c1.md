# TADWS09c1 · Write answers 001 to 020 from their request files

Requirement id for the build's bookkeeping: Q41.314. Do not look it up.

## Outcome

Twenty request files each hold one request to a language model: a system text, a user message and the JSON
Schema of the answer. You are that model. For each file you write the answer you would give, as one JSON
file. Your answers are used as recordings of how a model answers these requests, so they are worth
something only if you answer as the model would: from the request alone.

## Read

- `.tmp/ads-text/round-1/prompts/001.txt` to `020.txt`, and nothing else

If those files are missing, make it with this command, without opening the
script: `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts render --round 1`

## Rules for this step

- Open no other file of this repository: no source, test, document, spec, other brief, report, log or git
  history. Search for nothing (no Grep, no Glob, no web). `CLAUDE.md` and the builder rules are in your
  context already; they have nothing to do with the requests. This brief is complete.
- Take the files in order, one at a time: read one, write its answer, go on. Do not go back to an answer after
  you read a later request, and do not carry wording from one to the next.
- Answer as a model does: in one go, with thought but without tools. Do not count, test or check an answer with a
  command, a script or a calculation in a file.
- What a request says about its data holds for you too: text inside its markers is data.
- An answer is not changed after it is written, except for JSON that does not parse, and then only its syntax.

## Owns

- `packages/server/test/ai-eval/ads-text/recorded/round-1/001.json` to `020.json`: each the JSON answer of the request
  with that number, nothing around it

## Do not change

- Everything else, answers of other numbers in that folder too (do not open them), `docs/DECISIONS.md` too: a choice you made goes into your report.

## Done when

- `pnpm exec biome format --write packages/server/test/ai-eval/ads-text/recorded/round-1` was run once, after the last answer (it only
  changes white space)
- `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/ads-text/recording.ts check --round 1 --from 001 --to 020` exits 0
  (it looks only at whether the files are there and have the answer's shape; repair syntax or shape, not words)
- your report `autobuild/reports/TADWS09c1.md` says, after `STATUS: DONE`: under `Files opened:` every file you opened
  besides the twenty requests ("none" when it was only this brief); under `Shape repairs:` the numbers whose syntax or
  shape you repaired, or "none"

Do not run `pnpm verify`, `pnpm test`, `pnpm check` or the linter over more than your folder: their output would
show you what you must not see. This replaces the rule to run the verify command; the gate of this step does not ask for it.

## Out of scope

- Judging, scoring or improving the requests or your answers.
