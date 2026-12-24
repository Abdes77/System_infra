# Review: services and the one-stop shop (`determineTax`, rule 4)

Repair of 24 December 2026, chain C, branch `claude/repair-tax-oss-services-c`, on main 640ee88df. Two agents that did not see the work, each in a checkout of its own at 2e057ffb2, each given the change and the facts and no conclusions. Neither found a "must". The repairs below were made after both and read again (last section).

## Review A: the code

**Ran:** `pnpm vitest run packages/tax packages/country-packs` (40 files, 9,500 tests, all pass); old against new code over 2,000,000 generated inputs: equal in answer, error and lookups on the 1,831,141 outside rule 4, and as asked on the 168,859 of rule 4; an old caller compiled against the new types; `pnpm check`. **Read:** the diff, both source files, every changed row against its old version (4 rows of `determine-cases.ts` and 3 inputs of `sale-cases.ts` changed, all named in DECISIONS; none lost, no check weaker), all callers (none outside the package and the tests of `country-packs`), the documents.

**Planted faults:** more than thirty; a test failed for nearly all, for some only a generated one. Not reliably caught, now repaired:

| # | Finding | Repair |
| --- | --- | --- |
| A1 should | A warning leaking into rule 3, 5 or 6, or missing for goods to Northern Ireland, was seen by generated sales only (2 to 14 of 20 runs) | Fixed rows for rules 1, 2, 3, 5, 6 and `XI`; the generated sales run 3,000 times, not 500 |
| A2 should | A comment in `sale.ts` said the place comes from the tax class | Corrected |
| A3 note | Nothing showed that a US seller's answer does not depend on the place | A row |
| A4, A5 notes | The order of two refusals of one class, and of the members of an answer, are not pinned | Left: there is no caller yet |
| A6 note | Wording in `determine.ts` and `docs/ARCHITECTURE.md` | Corrected |

## Review B: the law

**Read:** the directive's Articles 31 to 33, 36, 45 to 50, 53 to 59a, 193, 219a, 369a and 369b, directive 2017/2455 Article 2, directive 2022/542 (Articles 53, 54 and 59a), and parts of the Commission's guide of July 2026 (pages 1 to 12, 28, 29 and 36 to 38). No citation was wrong; the rule is right for what it claims, and the default is the better one. The switch (an `oss` registration) is right with it and under EUR 10,000; over EUR 10,000 without it the answer is wrong and silent for goods (TOSS-F4). **Ran:** the tests, nine questions to the function, and 19 legally wrong faults, each caught by a test.

| # | Finding | Repair |
| --- | --- | --- |
| B1 should | A service marked as taxed at the customer, without `oss`, got home VAT without a word | The warning `no_oss_registration`, for services only (the reviewer asked for goods too; not taken, the reason is in DECISIONS); the assumption written in the test and DECISIONS |
| B2, B3 should | Assumptions about where goods start were not written down | In the test's head, DECISIONS and TOSS-F3 |
| B4 should | `local_registration_not_used` stayed after a person chose the local code | Left out then, in a `domestic` answer; with `oss` it stays (TOSS-F2) |
| B5 should | TOSS-F6 waited for an answer nobody was asked for | C15T-1 asks it; the row is marked |
| B6 should | New vehicles, installed, second-hand and fetched goods were not named | DECISIONS, D11, TOSS-F7 |
| B7 should | D11's reason did not hold for every service | D11 points to TOSS-F5 |
| B8 should | As A2 | As A2 |
| B9 notes | A row with a registration that is not lawful; details of the threshold, places and online events; two faults held by generated sales only | In DECISIONS and the findings; fixed rows |

**Not verified by either:** the directive as consolidated today (EUR-Lex gave an empty answer), national rules, the rates against an official source.

## The repairs, read again

Both reviewers read dbe5cb166. Again no "must". Reviewer A planted 13 of the earlier faults again and 16 new ones: a fixed row failed for all but three (a leak into a service for a business outside the EU, a chosen code of a third state, the exception reaching `oss` answers), and compared old and new code over another 2,000,000 generated inputs (the 1,830,855 outside rule 4 equal). Reviewer B compared the changed statements with the sources again. What they found, and the repair:

- **Both, should:** five texts said the warnings go away for a line with a code of the buyer's country; with `oss` they stay. The texts say so now, and a row holds it.
- **B, should (A, note):** the exception also held for a seller with no registration in that country, who could declare that VAT nowhere. It now asks for the registration; two rows.
- **B, should:** TOSS-F2 said a person can choose such a code; T15K as specified does not offer it. Corrected, as work for T15K or T15I.
- **A, note:** the three faults without a fixed row have one now.
- **Both:** sentences of this report that claimed too much, corrected; small gaps in the law (pleasure boats, agents, registering in place of joining).

Reviewer A then read that last repair (019924a55): no "must", no "should". The three faults have a fixed row each; of two new faults one stayed green (the exception refused for a general service of a seller that also has `oss`), so a row was added, and four sentences about `oss` answers were made exact. These last changes are one test row and words, and no code.

Neither reviewer ran `pnpm verify`, database tests or browser tests; the builder ran the first on the final head.
