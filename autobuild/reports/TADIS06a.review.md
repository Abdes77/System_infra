# Review of TADIS06a

Three problems found, all fixed.

1. **MUST, wrong field and lost answer.** Where no question is known by name (LinkedIn `question_<id>`), a date, hours or an amount was taken for a phone number: `2026-12-20` with country SE gave phone and name `+4620261220`, `left` empty; `5000-10000`, `3500000`, `08.00-17.00` likewise, in many countries. A real number beside such an answer was then not chosen either (two of a kind). Now `guessPhone` in `map-fields.ts` asks more under an unnamed question: no date, hours or range of grouped amounts, and a national number only with all its digits (`070…`, not `70…`). Tests: 9 values that are no phone (alone and beside a real number), 6 that are.
2. **SHOULD, two numbers joined.** `030 123456 / 654321` (DE) became `+4930123456654321`; `08-123 456 / 57` and `+49 30 123456 / 7` likewise. A value with a whole valid number before the `/` now goes to `left`; `030/123456` is still read. Tests for both.
3. **SHOULD, a test that proved less than it said.** The 2,000 generated leads claimed a value of its own per field, but only two of 14 values were unique; the check used `includes` and allowed up to two answers over, so a dropped duplicate passed. Values are now unique within a lead, every answer is matched to exactly one member or `left`, and the rest has to be exactly the name. Dates are among the values. The mapping passes it.

Left as it is, written in `docs/DECISIONS.md`: an amount with exactly the digits of a national number, where numbers have no leading 0 (`2000-3000` in Denmark), is still taken for a phone under an unnamed question.

## Checked

- `LEAD_RULES` and the test's table against Q41.1601, row by row; `HOOKED`, `leadRule`, `submissionKey`; the scan for platform names in conditions.
- The words of Q41.1626 are all in `field-names.json`. Blanks-only answers, repeated meanings, `__proto__`, a lone first or last name.
- Recomputed from the rules by reading, against `expect`: `meta-names-written-otherwise`, `meta-joined-answers`, `meta-email-no-address`, `linkedin-question-two-emails`, `linkedin-named-and-own`. All agree.
- No lead value in an error or log, no clock, no database, no file copied, no new dependency. No frozen file changed.

## Commands

- `pnpm test packages/server/test/advertising/leads` (holds both commanded files): 4 files, 130 tests passed.
- `tadi-checks.mjs free`, `attacks TADIS06a`, `scope TADIS06a`, `report TADIS06a 'Rule 14:' 'Provides:'`: ok.
- `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. They ran at the same time as the tests; the machine reported that a process was killed for lack of memory during that call, but each command ended with its own success line.
- Full verify not run (brief and prompt).

Changed after the full run:
- `packages/server/src/advertising/leads/map-fields.ts`
- `packages/server/test/advertising/leads/map-fields.test.ts`
- `docs/DECISIONS.md` (one line at the end)
