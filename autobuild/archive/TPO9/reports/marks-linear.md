STATUS: DONE

# TPO9 follow-up: `MANY_MARKS` begins only where a run of marks begins

## What changed

- `packages/posts/src/text.ts`: `/\p{M}{256}/u` is now `/(?:^|\P{M})\p{M}{256}/u`, with a comment why. It is exported from `text.ts` for its test, not from `src/index.ts`.
- `packages/posts/test/reads.ts` (new, test only): a small matcher that runs the pattern's own `source` and counts each sign it compares. It throws on any syntax or flag it does not know.
- `packages/posts/test/text.test.ts`: the group "a run of 256 marks": same answer, then the counted work.
- `docs/DECISIONS.md`: one line at the end.

## Counts (signs read; the limit in the test is 3 for each sign of the text)

| Text | Signs | Before | After |
|---|---|---|---|
| `a` and 255 marks, 40 times | 10,240 | 1,315,585 | 20,480 |
| the same, marks outside the basic plane | 10,240 | 1,315,585 | 20,480 |
| 255 marks and `a`, 40 times | 10,240 | 1,315,840 | 20,480 |
| `a` and 100 marks, 100 times | 10,100 | 515,000 | 20,200 |
| `a` and one mark, 5,000 times | 10,000 | 14,999 | 20,000 |
| no marks | 10,000 | 10,000 | 20,000 |

On texts with few marks the count is a little higher than before; it stays within the limit.

What the count proves: a plain backtracking search, as the language defines it, reads at most 3 signs for each sign of the tested and generated texts. In the generated texts its answer is also checked against the real pattern. One test holds the old pattern's exact count, so the counter is known to see the fault.

What it does not prove: what V8 does inside, seconds, or the work of `normalize` and of the second pattern in `composed()`. The old work was also proportional to the length, but with a factor of up to about 129 reads a sign; so the test judges the reads for each sign, not the growth.

Measured once by hand, not in a test: 1,024,000 signs in runs of 255 took about 3,500 ms before and 60 ms after.

## Same answer

51 fixed texts and 2,000 generated ones (fast-check, awaited): old and new pattern agree. Covered: 255, 256 and 257 marks alone, at the start, in the middle, at the end, outside the basic plane, behind a lone high and a lone low half and behind five line breaks; two runs of 200 with one sign between. The generated test also asks that both answers came more than 200 times.

## Red first, then green

- Old pattern, exported, with the new tests: exit 1, 5 failed and 136 passed. All 5 are the counted tests, for example "expected 1315585 to be less than or equal to 30720". The two texts with few or no marks were green with the old pattern too, as they should be.
- New pattern: all green.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm exec vitest run packages/posts` | 0 | 20 files, 3,800 tests passed |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | 0 | accepted and refused 0, exceptions 0 |
| `node tools/verify.mjs --only typecheck` | 0 | ok |
| `node tools/verify.mjs --only lint` | 0 | ok; no finding in `packages/posts` |
| `node tools/verify.mjs --only check` | 0 | ok |

The full `pnpm verify` was not run, as asked.

## Other patterns of `packages/posts/src` (point 4)

I read all of them; none was repaired. No other pattern is a counted repeat that can begin at each sign of its own run. Three in `src/stand-in/words.ts` (the pretended network) are slow for another reason and are still there:

1. `isEmpty`, `/^(?:\s|\u200B|\u2060|\uFEFF|\u00AD)*$/`: the most serious. `\s` already holds U+FEFF, so each U+FEFF matches in two ways and the time doubles with each one when another sign follows: 24 of them and an `a` took 159 ms. Taking `\uFEFF` out of the list should give the same answer (reasoned, not tested).
2. `mailsIn`, `.split(/[.-]+$/)`: an open repeat, not a counted one, that begins anew at each sign of a run of dots or hyphens inside a mail host. The time grows with the square: 10,000 dots 36 ms, 40,000 dots 538 ms. `/(?<![.-])[.-]+$/` took 0.1 ms and should give the same answer (reasoned, not tested). This is nearest to the repaired fault; I left it because the order allows a repair only for a counted repeat.
3. `USER_INFO`, `{0,256}`: begins once for each host, not at each sign, so `a.io:a.io:...` reads up to 256 signs for each host. The bound is intended by its comment; 100,000 signs took 15 ms.

Deviations: the counting matcher is a file of its own beside the test, so that `text.test.ts` stays readable.

Skipped: none.
