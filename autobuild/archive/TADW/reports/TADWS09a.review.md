# TADWS09a: review

No changes needed.

No code, test, brief or document was changed, so the full `pnpm verify` was not run again (gate note, "For the
reviewer"). The hash of the tree is still `9e04b0d91233d298cbc0e95d64f606bbb6f7cd0f`, the one of the builder's
proof, whose test report shows 0 failed and 56603 passed tests.

## Run by the reviewer

- `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts`: 21 of 21 pass.
- `recording.ts render --round 1`, twice from an empty folder: 60 files each time with the same bytes; every file has
  the SHA-256 its manifest row names, and the hashes cited in the builder's report come out again.
- A search of the 60 files for `checkAdText`, `ads-text/`, `ads.text`, `packages/`, `.json`, `.ts`, each case id and each
  case name without its prefix: nothing found.
- `check` with a range, a range outside the round, and an unknown command: exit 1, 2 and 2; the messages hold nothing on a rule.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. Typecheck ended in 0.6 s, so it
  most likely answered from its cache.

## Read

- `case.ts`: strict at every depth and bound to `AdsTextInput`; `setup`, `seed`, `standIn` and `reason` only where the
  brief allows them; a repeated id is refused; no vitest import.
- `recording.ts`: an existing manifest is never overwritten; `assemble` checks the hashes and all answers before it writes
  the first case, and writes the answer as it was recorded. It fits what TADWS09b, TADWS09c1 and TADWS09d ask of it: cases with
  `firstTry: false` do not move the numbers, and recorded but not yet assembled answers do not fail the test.
- The test file: the counts, the hashes against today's prompt and the equality of stand-in and recording are really
  asserted, with failing examples for the schema and the commands.
- All 60 briefs: the counts of the brief hold (59 trades); the notes agree with their inputs; the code finds a business name
  for each; phone numbers are 555-0100 and addresses example.com. No answer was written for any of them.
- The six DECISIONS lines agree with the code. No frozen contract file changed, no file was copied, no secret, no
  duplicate of existing code.

## Noted, not changed

- Trivial: the second `earlier` text of `landscaper-patios` has no headline of at most 15 characters, which Performance
  Max asks for, so it could not have run as it stands. No test or later step needs an earlier text to be valid, and a
  change would alter the request and its hash.
