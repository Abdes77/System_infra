# TADMS22 · Fable review 3: money

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1240, Q41.1241, Q41.1242, Q41.1243, Q41.1244. Print them in full: `node autobuild/steps/tadm-checks.mjs req
  Q41.1240 Q41.1241 Q41.1242 Q41.1243 Q41.1244`.

## Outcome

Someone who did not see the work has written own histories of money and tried to make more leave than was paid in, or money lie
somewhere unseen, and has written down what worked.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.14
  6.21 7 8`
- with `req`: Q41.1240 to Q41.1244, Q41.1202 (the deletion), Q41.1282
- `grep "^- TADM.s spec after its second check" autobuild/specs/part-41/NOTES.md`
- `packages/server/src/advertising/managed/deposit-*.ts`, `packages/server/src/advertising/managed/held.ts`,
  `packages/server/src/advertising/limits/guard-input.ts`

## Owns

- `packages/server/test/advertising/managed/review-3.test.ts`
- `packages/server/test/advertising/managed/attacks/{swapped-ids,lying-platform}.json` (added cases)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **Read first what nobody has re-read:** the last six corrections of the money rules, Q41.1240 to Q41.1244 (NOTES, the entry named
  above): the third count of "put in"; a transfer nobody finds stays counted; a write-off is reversed when the money reappears; the
  last look belongs to the account; closing, deletion and force leave `left_minor` and `money_left`; the order in which a list is
  matched. Judge the **text** as well as the code.
- **You report; you change no product code.** Write your own histories **before** you open the builders' tests, a second platform
  and a refund among them, also a dispute after a write-off, a month's turn with money in doubt, two currencies refused, a tenant
  that comes back after `force`. Those that hold go into `review-3.test.ts`; one that does not becomes an attack case with `step`
  `TADMS22r` and a finding (MUST or SHOULD).
- An account with a payment portfolio (contract section 6, point 21): can it spend a day without a stop?
- Then the port in the guard's input: does anything but the three rules change?
- Contract section 6, points 30 to 32 and 35: tax by day and on top, the gap rule and its table (try to write off money that will
  be spent, by staff and by the job), both bounds of point 36 kept apart, a wire that trusts wrong digits, the gate of point 37,
  an account released twice on one day.

## Done when

- `review-3.test.ts` holds at least twelve histories of your own and passes
- the report has `Findings:`, `Looked at:`, `On the text of Q41.1240 to Q41.1244:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed
  packages/server/test/advertising/limits`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS22`
  exit 0; the report has the lines `Findings:`, `Looked at:`, `On the text of Q41.1240 to Q41.1244:`. **You do not run `save`**: the
  orchestrator runs the full `pnpm verify` after you have ended (contract section 1)

## Out of scope

- Mending (TADMS22r).

## Review

None of its own: this step is the review. The orchestrator starts it on Fable at high effort (contract section 1), by an agent that
did not see the work. What it finds is mended and reviewed in the next step.

Also look first at (corrected on 22 December 2026, re-read by nobody): contract 6.14 (an unclear entry never counts as money back
until staff settle it) and rule 2 of `matchTransfers` in TADMS20a (for money back, a `done` row without an id is matched before any
row in doubt), with `deposits.settle` (20c, 27).

## From steps that were built before

- TADMS20a (review): two transfers back that stand in exactly the ratio of the tax (-100 and -119) can be matched to the wrong row, so "put in" may be up to the tax too low. Look at it, and let KAD22 draw such pairs.
- TADMS20e (review), for "On the text": what TikTok keeps of money back is no customer's cost by contract section 6, point 30, but stays put in for ever (point 36, "Open"); say what the rule should be. Look also at `listedFrom` of TADMS20d with a transfer by hand that is taxed otherwise than ours, which nobody can tell apart.
- TADMS05e (review): the text of a note of staff in the detail of an audit row or event is a finding.
