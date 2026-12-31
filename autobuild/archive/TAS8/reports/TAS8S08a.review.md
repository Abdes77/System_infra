# Review of TAS8S08a

One problem found and repaired. No row of the table was wrong. No frozen contract file changed. No product code changed, so no full `pnpm verify` was run (the brief says so).

Order of reading: I opened the builder's report together with the brief, before the diff. The brief asks for the reverse. The findings below come from the design, the files and my own measurement, but the reading was not blind.

## Problem 1 (medium, repaired): the uncomparable values missed the likeliest mistakes

`value_uncomparable` held two nested objects, `NaN` and a function. The design allows only a **finite** number, `{ amount, currency }` and a list of **texts**. `NaN` does not equal itself, so it does not show whether the code checks "finite".

I wrote faulty versions of the comparison in a scratch file and counted their wrong answers in the 12,000 cases:

| Fault | Before | After |
| --- | ---: | ---: |
| no check that a number is finite | 0 | 92 |
| money with a further member is taken as money | 0 | 79 |
| a list of anything is taken as a list of texts | 0 | 98 |
| none (strict version) | 0 | 0 |

Before the repair, TAS8S08br could have made each of these mistakes and still shown "0 wrong of 10,000".

- `packages/server/test/assistant/decide-cases.ts`: three more values in `UNCOMPARABLE`: `Infinity`, `{ amount: 500, currency: 'EUR', note: 'net' }` and `[1, 2]`. They fit the variant as the brief words it, "equal to look at and still not comparable". `coveredBy` stays `null`.
- `packages/server/test/assistant/decide-table.test.ts`: one new test, each of the three on both sides in at least 20 cases. It fails with the old `decide-cases.ts` and passes with the new one.

## Not repaired, for TAS8S08br to know

- **"First" unused entry is not measured.** A version that takes the last fitting entry also gives 0 wrong answers, because no variant of the brief has two equal unused entries. The two entries are equal, so the saved change is the same. A unit test of `permitCovers` can hold it.
- **The same field twice in one change or entry** does not occur in the cases, and the brief names no variant for it. If `permitCovers` compares only the number of fields and then looks each one up, a doubled field could hide a missing one. A unit test there should cover it.

## What I checked

- **The table against D4, D6 and 4.1, sentence by sentence:** the 13 rows and their order. A decision written separately as one condition agrees on all 12,000 cases, and so does a strict comparison with `coveredBy`.
- **The stricter readings:** an update without a record is not covered, also when the entry names none. This is right and is in `docs/DECISIONS.md`.
- **Every variant's construction** against the brief's text, and the coverage the tests assert.
- **Scope:** only the three owned files, two lines in `docs/DECISIONS.md` and the build files changed; nothing under `src`. `decide.ts` does not exist. The generator is imported, not copied, so `THIRD_PARTY.md` needs no row.

## Commands, after the repair

- `pnpm test packages/server/test/assistant/decide-table.test.ts`: exit 0, 31 tests passed. Vitest reports 5.8 s in total and the global database setup alone takes about 6 s of the whole command (8.1 s measured before the repair), so "under 5 s" holds only for the test file itself, as the builder also reports.
- The `grep` for imports: two lines, `'../../../ads-signals/test/random.ts'` and `'./decide-cases.ts'`; no `src`, no `@erp/server`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (33.9 s, 6.4 s, 120.4 s).
- The typecheck phase does not include these test files, so I also ran `tsc --noEmit --strict --noUncheckedIndexedAccess` on the test and its imports: exit 0.
