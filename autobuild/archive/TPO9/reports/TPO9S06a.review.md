# TPO9S06a: review

Six problems found and fixed, each with a test. No frozen contract file changed.

| # | Problem | How serious | Change |
| --- | --- | --- | --- |
| 1 | `phonesIn` missed numbers of definition 6: after a house number (`Storgatan 12 070 123 45 67`), two with a slash between, `Tel/+46 ...`, `(555) 123-4567` beside another number or before one (`555-123-4567 24/7`), `1-555-123-4567` | High: a foreign number would pass TPO9S06b | `signs.ts`: where a number may begin and end inside a run of digits |
| 2 | `phonesIn` took amounts and dates for numbers: `10 000-12 000 kr`, `2 000 000-3 000 000 kr`, `01.02-05.02.2027`, `03/31/2027`, `0.125-0.250` | High: a post with a price range or a period would be stopped | `signs.ts`: spans, dates with the month first, and amounts are left out first |
| 3 | A number ran on into the next sentence (`08-123 456 78. 10 left`) or into `24/7`, so its last eight digits were not ours | High: our own number judged foreign | `signs.ts`: after 8 digits, a full stop and a space, or a space and a bracket, end it; `24/7` is no part of one |
| 4 | `readDoc`: a channel that is itself a getter or not enumerable refused the whole document, with `channelId` null | Medium: the brief leaves out only that channel | `read-doc.ts`: the fault belongs to the channel |
| 5 | `readDoc` named a wish of a wrong type twice | Low | `read-doc.ts`: one fault for one value |
| 6 | `hiddenSigns` let a joiner pass behind U+FE0F after a plain letter | Low | `signs.ts`: FE0F counts with the sign before it |

`docs/DECISIONS.md` has one new line with the changed phone rule and what it still misses:
- digits that read as an amount (`12 070 123 456`) are taken as one;
- only the signs of definition 6 may stand between digits, so a number with U+2011 or an en dash is missed.

Also still missed: a number whose first four digits read as a time before a space (`08.12 345 678`).

## Checked without a finding

- `readDoc`: byte count against `JSON.stringify`, limits, proxies, prototype keys, no getter run, each value read once.
- No duplicate of existing code (`mailsIn` is that of `finders.ts`), nothing copied, no secret, entry `src/index.ts` unchanged.
- No test removed or loosened.

## Commands

- `npx vitest run packages/posts`: 13 files, 1018 tests passed. Package tests: 3.4 s.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S06a`: `tpo9 step TPO9S06a: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify` (full): `verify: ok in 2093.7 s`, 79,791 tests passed, 51 skipped. It took 35 minutes here, not the usual four.
- Scratch run, not kept: 400,000 random texts through `phonesIn`, every hit 6 to 15 digits, untouched by letter or digit, in order; 13 more repeated patterns at 20,000 and 200,000 signs, at most 18 times the time.
