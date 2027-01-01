# Review of the TPO9 follow-up `marks-linear`

The change to `MANY_MARKS` is right; nothing in it had to be repaired. Both slow patterns that the builder had named in `packages/posts/src/stand-in/words.ts` are real and are repaired. One slow place of another kind is left there (see "Left").

## The change itself

- **Same yes or no for every text.** With `u` and without `m`, `^` holds only at the start, and every sign (code point, a lone half too) is either `\p{M}` or `\P{M}`.
  - If the new pattern is found, 256 marks stand in a row, so the old one is found.
  - If the old one is found, take the whole run of marks around its find. It has at least 256, and before it stands the start of the text or a sign that is no mark, so the new pattern is found there.
  - `composed()` uses only the yes or no, never the place, so the one sign more in the match changes nothing.
- **The counter is honest.** It runs the pattern's own `source`, tries every beginning as the language defines it, counts each comparison with a sign, and throws on what it does not know. It does not count a look beyond the end of the text, at most one for each beginning. It says nothing of what V8 does inside; the builder's report says so too.
- **Red with the old pattern.** Planted and undone: 5 failed, 136 passed, for example "expected 1315585 to be less than or equal to 30720". The same numbers as in the builder's report.
- Not exported from `src/index.ts`; the generated tests are awaited; no limit loosened.

## Repaired in `src/stand-in/words.ts`

| | Fault | Now | Same answer | By hand, before and after |
|---|---|---|---|---|
| (a) `isEmpty`, serious | each U+FEFF was read in two ways, so the time doubled with each | `/^[\s\u200B\u2060\u00AD]*$/` | both patterns are one unit repeated from start to end, so equal answers for each of the 65,536 units (tested) prove it for every text; also 1,000 generated texts | 24 of them and `a`: 212 ms, 0.00 ms |
| (b) end of a mail host, medium | began anew at each sign of a run of dots and hyphens | `/(?<![.-])[.-]+$/` | the first find was always the start of the last run, and that is where the new one begins; 19 fixed and 1,000 generated texts, the whole result of `split` compared | 40,000 dots: 1,233 ms, 0.21 ms |

Tests: `packages/posts/test/stand-in/words.test.ts` (new, no clock). With both old patterns planted 8 of its tests failed (163,835 reads where 15 are allowed; 501,502 where 3,006 are); with the new ones all pass. The patterns are exported from `words.ts` for the test only, as `NOTHING_SHOWN` and `HOST_END`.

`packages/posts/test/reads.ts` learned `*`, `+`, `$`, classes, `\s`, `\uXXXX`, a look behind for one sign, and patterns without `u`. The exact count of the old marks pattern is unchanged. **One example in `text.test.ts` had to change:** `/\p{M}+/u` stood among the patterns the counter refuses, and it can count that one now. In its place stand `/\p{M}+?/u` and four more that it must refuse.

## `src/check/`, `src/finders.ts`, `src/text.ts`

No pattern of kind (a) or (b); nothing changed there. I read every pattern. I also ran 13 functions of the check side, by hand and not as a test, with some 70 repeated pieces, 10 beginnings and 7 ends, at 5,000 and 20,000 signs: in none did the time grow clearly faster than the text. The check and the pretended network still share no code (`test/pure.test.ts` passes).

## Left

- `look()` in `src/stand-in/words.ts`, medium, pretended network only: for `éé.éé.éé.` and so on, without a known last label, it reads the rest of the host anew from each label, because a doubtful address may begin behind a letter with an accent. 5,000 signs take 178 ms, 20,000 take 2,452 ms. It is the loop and not a pattern, and it is not one of the two ordered repairs. Skipping to the end of a host that is no address looks right for doubtful starts, but a host that overlaps an address already taken needs care, so it should be a task of its own. The check does not have it.
- `USER_INFO`, `{0,256}`: bounded on purpose, as its comment says.

`docs/DECISIONS.md` has one more line at its end, because the builder's line says these patterns were only named. No file was copied from elsewhere, and no frozen contract file changed.

## Commands, after the last change

| Command | Exit | Result |
|---|---|---|
| `pnpm exec vitest run packages/posts` | 0 | 21 files, 3,837 tests passed |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | 0 | accepted and refused 0, exceptions 0 |
| the same with `--seed 7` | 0 | accepted and refused 0, exceptions 0 |
| `pnpm test tools/kpi/test/posts.test.ts` | 0 | 99 tests passed |
| `node tools/verify.mjs --only typecheck` | 0 | ok |
| `node tools/verify.mjs --only lint` | 0 | ok, no finding in `packages/posts` |
| `node tools/verify.mjs --only check` | 0 | ok |

The full `pnpm verify` was not run, as asked.
