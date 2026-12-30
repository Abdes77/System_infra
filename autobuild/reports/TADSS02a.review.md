# Review of TADSS02a: Attack cases first

Three existing cases were wrong or could not be run as written; ten attacks were missing. All are fixed or added: 173 cases now
(163 before). The reader `cases.ts` needed no change.

Changed after the full run: packages/server/test/advertising/attacks/cases.test.ts,
packages/server/test/advertising/attacks/claim.json, packages/server/test/advertising/attacks/door.json,
packages/server/test/advertising/attacks/lying-platform.json, packages/server/test/advertising/attacks/people.json,
packages/server/test/advertising/attacks/routes.json

Also changed: `docs/DECISIONS.md` (three lines). No frozen contract file changed. Nothing was copied from elsewhere, so
`THIRD_PARTY.md` needs no row.

## Method

Ten attacks were written down before the list of cases was opened, though the builder's report (its counts and its `Left out:`)
had been read by then. Missing: an undo used as a raise, a disconnect while a create is in doubt, a time zone changed at the platform, a
day corrected after booking, and orders for the budget that overtake each other. Partly there: a campaign changed at the platform
from outside, and what an approval covers. Reading the spec beside the cases gave the rest (A3-30, A3-31).
Not made a case: a tenant restored from a backup (the design, part 41 line 694, restores none of these tables, so no old order comes
back) and a connection signed in again as another platform user (ends in `lost_access`, Q41.1123; TADSS11a tests that).

## Problems found in existing cases

1. **A1-13, medium.** The account was a3, a Google account, but the case let it hold a Page, which only Meta has. The builder of
   TADSS11a could not have set it up. Now a5 (Meta) with its account and Page routes.
2. **A3-24, medium.** Staff approved a proposal that was over 14 days old, and the case expected that it is not sent "once the
   clean-up has run". An approval before the clean-up makes the row `ready`, which the clean-up does not touch, so the raise would go
   out. Now the approval itself is refused by age, before and after the clean-up. This goes a little further than Q41.1159: line in
   `docs/DECISIONS.md`, for TADSS21.
3. **A4-18, low.** It asked TADSS19c to run "the watchdogs", which TADSS23 builds later. Now it names the function of TADSS19c that
   writes the pauses of a platform stop.

## Cases added

| Case | Step | What was not tried |
| --- | --- | --- |
| A1-20 | TADSS11b | disconnecting while a create is `unknown`: the route may not go back yet |
| A3-28 | TADSS19c | going on after a stop switches on what a person paused, or what has no plan or end day any more |
| A3-29 | TADSS12b | the port confirms a raise of the budget after the person has already cut it |
| A3-30 | TADSS15c | the first start before any money was received |
| A3-31 | TADSS15c | a budget above a ceiling that staff lowered since |
| A4-21 | TADSS21 | undoing a cut as a raise past today's limit; undoing twice; undoing while stopped |
| A5-17 | TADSS15c | a raise without approval where only the account, not the tenant, is in mode `approve` |
| A6-16 | TADSS14 | somebody raises a budget at the platform, in a managed and in a connected account |
| A6-17 | TADSS14 | an account whose time zone changes |
| A6-18 | TADSS22c | a day corrected up and down after it was booked |

`cases.test.ts` lists them in its table, so a dropped one is missed. A3-29 and A6-17 settle answers that spec and briefs leave open,
on the safe side; both have a line in `docs/DECISIONS.md`.

## Checked and left as it is

- Every case was read against the "Interfaces" section of the brief of its step, and its sums and instants by hand. A3-4, A3-6, A3-7, A7-1, A7-3 and the
  new A3-30, A3-31, A4-21 (its first undo) and A5-17 (the managed account a1) were also run through TADK's guard from its branch, in the scratch folder: same verdicts.
  A7-3 is right to expect `next_month_cap` although the campaign ends on 28 February: the kernel judges the next month as if there
  were no end day.
- The builder's four settled answers (A2-17, A6-1, A6-4, A6-13): agreed, each is the safe side and none contradicts a brief.
- `cases.ts`: strict schema, throws on a file out of form and on an unknown id; ids and titles unique; each item of Q41.1195 and of
  the brief's list has a case.

## For later steps

- **TADSS17:** a person copies our campaign, marker and all, while our create is still in doubt. Q41.1154 then keeps the older one and
  sends `removed` for the younger, which in a connected account is the person's. No case was added because it would contradict the
  requirement; TADSS17 should decide it, for example by only alarming in a connected account.
- **TADSS13 and TADSS15c:** A7-4 and A7-5 follow rules the TADK source did not have when the builder ran it (its report,
  `Deviations:`). I did not run these two. Check them against the merged kernel.
- **TADSS15c:** the kernel answers `needs_approval` in mode `approve` for a pause of basis `plan` too; only basis `safety` passes.
  A5-17 therefore uses a safety pause.

## Commands run after the last code change

- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/attacks/cases.test.ts`: ok (78 tests).
- `node autobuild/steps/tads-checks.mjs attacks --complete`: ok, 173 cases. `free` and `scope`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: the full `pnpm verify` (a reviewer of this track does not, contract section 1), and `verified`, which needs this report.
