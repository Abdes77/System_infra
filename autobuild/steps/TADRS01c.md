# TADRS01c · [free] Cases first: a running plan, spending, figures

## Outcome

The second part of the shared cases, in the form of TADRS01b: what a platform must do with a running plan, and what must never be spent, made twice or booked.

## Read

- `autobuild/steps/TADR-common.md` (section 1, "five facts"); `PS/cases.ts` and one file of `PS/cases/`
- `C req Q41.1507 Q41.1508 Q41.1515 Q41.1519.2 Q41.1519.4 Q41.1519.8 Q41.1519.9`
- `autobuild/specs/TADS/SPEC.md` Q41.1104, Q41.1109, Q41.1154, Q41.1155 (`grep -n "^\*\*Q41.1155"`); `docs/design/part-41.md`, `FundsPort` (`grep -n "interface FundsPort"`)
- `P/by-country.ts`

## Owns

- `PS/cases/changes.json`, `PS/cases/spending.json`, `PS/cases/figures.json`
- `PS/cases.ts`, `PS/cases.test.ts` (added words and their tests only)

## Interfaces and what is settled

- **`changes.json`** (Q41.1507, 1 to 4 and 6, 7; Q41.1515): a launch paused and then switched on; budget up and down, end day later, bid, pause, resume, stop, the plan's end; a running ad replaced, both orders; changes by hand; each fate at each step of a launch and of a budget (written as one case with `eachStep: true`, not as copies); one ad group removed and one added between two runs; a kill at each
  point and two workers on one tenant; the whole for a second tenant on the same manager and the same sign-in.
- **`spending.json`** (Q41.1508): the seven points. A raise is the last step; a missing place, end day, budget or a 0 is refused and nothing is sent; an unreadable budget is unknown and stops the raises of the tenant in all accounts, with a need that names the campaign; an upper bound is taken as it stands; a raise directly after connecting begins with the first read; a refusal ends `failed`, sends nothing, raises
  no `our_mistake`; a refused change that lowers ends in a pause.
- **The limit of an account** (`spending.json`, `needs: ['setAccountCap']`; TADS's rule, planned): the platform counts what an account spent, and a limit is a sum in that counter. It is *the counter of the last complete reading plus what may still leave*, never the counter of this moment plus that. Received 200.00, counter at the reading 50.00, 30.00 spent since,
  150.00 may leave: the limit is 200.00, not 230.00. Beside it: the counter started anew since the reading, nothing is sent; a limit above what the core allows, nothing leaves; under a stop none is sent; a limit that lowers is sent before one that raises.
- **An ad group that stands abroad** (managed, `spending.json`): a start, a higher budget and a later end day of a campaign look at every ad group that stands, not only at the plan. One group abroad, or one whose places nobody can say: nothing is sent, `place_not_allowed`; the pause of the same campaign leaves.
- **Fee and tax:** two cases in `spending.json`. The platform bills 2 % on top of a day's 100.00 (a fee by country) and 19 % (a tax by address); the figures say 100.00. Expected: `bookSpend` gets exactly 100.00 for that day, once; what the customer has left falls by 100.00; the 2.00 and the 19.00 appear in no booking against the customer.
- **`figures.json`** (Q41.1507, 5): `watch`, `daily`, `corrections`, a late day, a corrected day, a read that breaks off. **By country** (`needs: ['extra:readSpendByCountry']`): rows with `known` true and false, one without a country, a day without rows: known countries keep their amounts, everything else is `unassignedMinor`, the account's own figure stays what was spent, rows that are more than it set `differs` and take nothing off.
- Not in a case: whether the simulated platform or the core has these behaviours today. They are planned by TADS and TADM; TADRS04 compares.

## Done when

- `PS/cases.test.ts` reads all files; every point of the requirements above has a case, and the test names the points it looked for
- each amount, day and count of `spending.json` and `figures.json` was worked out by hand; the report shows the sum of three of them
- no existing case of TADRS01b changed (`git diff` shows added words only)
- `C quick PS/`, `C types`, `C free`, `C scope TADRS01c` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Not clear in the spec:`

## Out of scope

- Playing them (TADRS06d). Errors, the live check, leads, results (TADRS01e). Capacity and the facts about money (TADRS01d). The rule of the United States (TADRS05a).

## Review

By an agent that did not see the work: work out five amounts of `spending.json` and `figures.json` from the requirement alone; look for a way to spend more, twice or without a judged change that no case holds.
