# Review of TADQS03a · The facts

One fault in the street of an address was mended, and one missing test was added. Everything else agrees with the table "Facts".

## Found and changed

1. **Low to medium, a wrong street.** `addressOf` cut each address line to 200 and then cut the joined street to 200 again. A line that was cut to less than 200 (a space at the limit, or a whole character that did not fit) left room, and the next line was joined to the cut one: 199 letters and more, then `Suite 4`, gave a street ending in `,`; 192 letters and a family emoji gave `…aaa, Suite`. That is a street Google never sent. Now the lines are cleaned whole and only the joined street is cut, as the table says. New test: "a street over its limit is cut once, as a whole"; it fails without the change.
2. **Low, a rule without a test.** The refusal of a website with a user name but no password, and of one with half of a surrogate pair (which `jsonb` refuses), could each be taken out with every test still green. The code was right; one test now covers both, and fails when either is taken out.

Changed after the full run: packages/server/src/advertising/business-profile/facts.ts, packages/server/test/advertising/business-profile/facts.test.ts

## Found and left

- **Low.** A `TimeOfDay` whose `hours` is of another type (`"8"`) is read as 0, so the period starts at 00:00 instead of being left out. That is the table's rule for other types, and the builder recorded it in `docs/DECISIONS.md`. Google documents a number.
- **Low.** The flags of England, Scotland and Wales lose their `Cf` tag characters and become a black flag. The rule on text says so.

## Checked

- **Each line of the table** against the code: order, limits, what is left out, what is refused, exact `verified` and `closed`.
- **The cut.** Only the head of a text is segmented. 100,000 random texts (marks, joiners, emoji, flags, Indic, Hangul, half surrogates) gave the same as a cut of the whole text, and cleaning a cleaned text changed nothing.
- **The size.** A profile with every text over its limit, in three-byte characters: 29,695 bytes, 23 services left, 33 ms.
- **The tests bite.** Of nine rules changed one at a time, six turned a test red. Two of the other three are point 2. The third is a limit of 30,001 bytes instead of 30,000, which no case lands on; it is left. All changes were taken back.
- **Refusals** carry a code only; the file imports nothing; no secret, tenant data or permission is touched.
- **The two files of `packages/records/test`** are the same as in commit 9bd16328a, as TADQ-common 1.4 allows: the waits moved into hooks, no limit raised.
- No frozen contract file, no path the builder may not change and no copied file (`THIRD_PARTY.md`) is touched, by the builder or by me.

Run after the change: `tadq-checks.mjs tests TADQS03a packages/server/test/advertising/business-profile` exit 0 (86 passed, 41 cases); `tadq-checks.mjs scope TADQS03a` exit 0; typecheck, lint and check exit 0. The full `pnpm verify` was **not** run again: the next step's full run covers the two files (TADQ-common, rule 10).
