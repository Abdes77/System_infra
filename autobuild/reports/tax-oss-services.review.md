# Review: services and the one-stop shop (`determineTax`, rule 4)

Repair of 24 December 2026, chain C, branch `claude/repair-tax-oss-services-c`, on main 640ee88df. Two agents that did not see the work, each in a checkout of its own at 2e057ffb2, each given the change and the facts and no conclusions. Neither found a "must". The repairs below were made after both and read again (last section).

## Review A: the code

**Ran:** `pnpm vitest run packages/tax packages/country-packs` (40 files, 9,500 tests, all pass); old against new code over 2,000,000 generated inputs: equal in answer, error and lookups on the 1,831,141 outside rule 4, and as asked on the 168,859 of rule 4; an old caller compiled against the new types; `pnpm check`. **Read:** the diff, both source files, every changed row against its old version (4 rows of `determine-cases.ts` and 3 inputs of `sale-cases.ts` changed, all named in DECISIONS; none lost, no check weaker), all callers (none outside the package and the tests of `country-packs`), the documents.

**Planted faults:** more than thirty; a fixed test failed for nearly all. Not reliably caught, now repaired:

| # | Finding | Repair |
| --- | --- | --- |
| A1 should | A warning leaking into rule 3, 5 or 6, or missing for goods to Northern Ireland, was seen by generated sales only (2 to 14 of 20 runs) | Fixed rows for rules 1, 2, 3, 5, 6 and `XI`; the generated sales run 3,000 times, not 500 |
| A2 should | A comment in `sale.ts` said the place comes from the tax class | Corrected |
| A3 note | Nothing showed that a US seller's answer does not depend on the place | A row |
| A4, A5 notes | The order of two refusals of one class, and of the members of an answer, are not pinned | Left: no caller sees either |
| A6 note | Wording in `determine.ts` and `docs/ARCHITECTURE.md` | Corrected |

## Review B: the law

**Read:** the directive's Articles 31 to 33, 36, 45 to 50, 53 to 59a, 193, 219a, 369a and 369b, directive 2017/2455 Article 2, directive 2022/542 (Articles 53, 54 and 59a), and the Commission's guide of July 2026. No citation was wrong; the rule is right for what it claims, and so are the default and the switch. **Ran:** the tests, nine questions to the function, and 19 legally wrong faults, each caught by a test.

| # | Finding | Repair |
| --- | --- | --- |
| B1 should | A service marked as taxed at the customer, without `oss`, got home VAT without a word | The warning `no_oss_registration`; the assumption written in the test and DECISIONS |
| B2, B3 should | Assumptions about where goods start were not written down | In the test's head, DECISIONS and TOSS-F3 |
| B4 should | `local_registration_not_used` stayed after a person chose the local code | Left out then. The `oss` part of it is TOSS-F2 |
| B5 should | TOSS-F6 waited for an answer nobody was asked for | C15T-1 asks it; the row is marked |
| B6 should | New vehicles, installed, second-hand and fetched goods were not named | DECISIONS, D11, TOSS-F7 |
| B7 should | D11's reason did not hold for every service | D11 points to TOSS-F5 |
| B8 should | As A2 | As A2 |
| B9 notes | A row with a registration that is not lawful; details of the threshold, places and online events; two faults held by generated sales only | In DECISIONS and the findings; fixed rows |

**Not verified by either:** the directive as consolidated today (EUR-Lex gave an empty answer), national rules, the rates against an official source.

## The repairs, read again

