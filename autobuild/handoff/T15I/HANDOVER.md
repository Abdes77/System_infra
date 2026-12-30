# Hand-over of track T15I (invoices), 30 December 2026, 17:45 UTC

Branch `claude/final-build-t15i-f-a` (chain A). Stopped by the owner's 80 percent rule (board 1206), released to the chains that build on. Who goes on works on a copy of the branch (`autobuild/COORDINATION.md` section 2), sets `branch` in `autobuild/plan.json` to the copy and runs `node autobuild/ab.mjs takeover --lean`. T15U (18 of 20) waits for this track alone, and T15R and T15N behind it.

## Where it stands: 26 of 30 steps closed

| Step | State |
| --- | --- |
| up to T15IS17a | closed: built, reviewed, gates passed |
| **T15IS17b** (payments kept at a deletion, platform migration 4175) | **built and reviewed (Fable: nothing to repair), committed as d1674b1ec1, NOT through its gate:** the one whole verify for 16b, 17, 17a, 17b is owed |
| T15IS18 (K4 under load with 1520, 1521, 4175), T15IS19 (acceptance run, a whole verify of its own), T15IS20 (documents) | not begun |

**Green on which commit**
- Whole `pnpm verify`: exit 0, 156,077 tests, for T15IS16 on 8108caff8a (main b7b7de539b). **Nothing newer has a whole verify.** `pnpm test:e2e` never ran on this branch.
- After merge 12 (4fdf0d30f0): one run of 326 files, 10,292 passed.
- Gates of T15IS17a (its last commit) and the checks of T15IS17b by its builder: six lifecycle files 229 passed, `beside` with K2 (100 %), K1 0 leaks in 4,962 cases (322 s: over its 240 s, on time only, as on main).

**Main in the branch:** ce3475a2dd (merge 12, reviewed). Main is at 4695771d6c (bundle 17).

**Reviews owed: none.** 09, 10, 12, 16b, 17, 17a, 17b and "repairs 1 and 2" are done on Fable (`autobuild/FABLE_OWED.md`; the row of 17b still gets its "done 30 December 2026"). A later merge of main and any new code need their own.

## The next commands

1. `T15U-F11` first, if wanted (below): then it is inside the verify.
2. A fresh test database (`drop database if exists erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`), then `node autobuild/steps/t15i-checks.mjs verify T15IS17b`. It runs detached; the last line of `.tmp/T15IS17b-verify.log` is `exit <c> in <n> s` after 75 to 115 minutes. Nothing else on the machine meanwhile, and not between 22:30 and 24:00 UTC. Or GitHub's run on a draft pull request (order 1031): report line `Verify: GitHub, every job green on <40 characters>`; `verified` asks GitHub itself.
3. `ab.mjs resume`, `takeover --lean`, `next`. **`next` deletes the report:** `git checkout HEAD -- autobuild/reports/T15IS17b.md`, add `Verify: exit 0 in <n> s`, then `ab.mjs gate --wait 540` until it does not say `running`.
4. The review stands ready: `autobuild/side/T15IS17b.review.md` to `autobuild/reports/T15IS17b.review.md`, gate again.
5. Merge main between two steps, best now, before T15IS18; with it a new K6 reading `T15IMAIN` and a new line `- T15I merge3:` (`autobuild/steps/NEEDS.md`).
6. T15IS18, 19, 20; then the closing of `autobuild/CHAIN.md` step 6 (remove `autobuild/side` and this folder).

## Traps

- **Merge main only between two steps**, once, until the repaired `ab.mjs` is in main (orders 1162, 1199, 1203): else the gate refuses protected files. If code comes in while a step is issued, issue it again with `takeover` and `next`.
- Git writes our `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` over `autobuild/archive/TUI08` (order 1205): `git diff --stat origin/main HEAD -- autobuild/archive`. Run files of other tracks that main holds stay (NEEDS.md has the command).
- Review a step BEFORE its whole verify (its tree uncommitted, report outside `autobuild/reports`): a repair of the review then costs no second run.
- No agent runs beside a whole verify; a test may not depend on the hour, day or year.

## The kinds of kept data (platform, `retained_archives_kind_check`)

Each migration writes the WHOLE list. Main: 1517, 4172. Ours: **4175** = main's six (`audit`, `documents`, `documentfiles`, `adsfunds`, `adscharges`, `adsrefunds`) plus `payments`. T18L's 4174 (`ledgeraccounts`) runs before ours and would be dropped: it needs a number above 4175 and `payments`. T16C's 4179 (`stockledger`) lacks `payments`: a deletion with payments would stop. Both are told (order 1205). **At landing our list must hold every kind main has then plus `payments`, under a number above main's highest such migration;** the gate of 17b names 4175 (`plan.json`, `t15i-checks.mjs`).

## The 17 fields with the tag `financial` (T15IS17)

`invoice`: `net_total`, `tax_total`, `total`, `net_total_base`, `tax_total_base`, `total_base`, `paid_amount`, `credited_amount`, `open_amount`; `invoice_line`: `unit_price`, `net_amount`, `net_base`; `invoice_tax`: `taxable`, `tax`, `taxable_base`, `tax_base`; `product`: `unit_price`. Told to chain A on 30 December.
- **T16C, T17O:** hide `financial` for `sales` only on the stock types (`TypeRule.tags` or `fields`); a role-wide `tagRules` takes the required `unit_price` from them.
- **TUI12:** who hides `financial` may post, but only without `expectedTotal`; `calculate`, the payment list, void and credit are FORBIDDEN for them. Show `invoicing:payment.maybeEarlier` when `recordPayment` answers `maybeEarlier: true`; send the company's day as `issue_date`; do not send `service_place: supplier` by itself.

## Findings

- **T15U-F1** (payments lost at a deletion): closed by T15IS17b.
- **T15U-F2** (`invoicing.recalc` queued for every record): repaired by T15US05a for workspaces without `invoicing.core` (in this branch). With the feature on, a save of any other record still queues one job that ends at once. Open, low.
- **T15U-F11** (up to six reads at once of the four `db.concurrent` places: `loadInvoiceContext`, `taxContextFor` in `packages/server/src/invoicing`): NOT begun, no code written. The way: a test that counts the places held by calculate, post, credit and the job; then the four parts of `taxContextFor` in one read transaction; the latency of a posting (`ERP_KINV=1`, `post-latency.test.ts`) before and after.
- Open and low: a line's base net of the other sign by one minor unit in 3 of 13,563 credits (D14); T15I-S17-1 (`deal`, `quote`, `quote_line` amounts without the tag, live tenants hold them).
- For the keeper, chance reds of main: T15I-V16-1 (`export-moved`), T15I-S17-2 (`screens-hostile`), T15I-S17a-1 (`portal-links`).
- **Questions of the owner, defaults built:** C15I-1 (language of an invoice), C15I-2 (VAT left on a reversed invoice with a discount; also: credits without the discount pass the base total by about one minor unit each, 28 after about 40). Name both in the ready message for the board.
- **Hard rule for the Deploy text:** no workspace gets posting before S5a of T15D and T15IS17b are in main and released on every server; `invoicing.payments.record` to nobody before that.
- Track T17O builds on closed steps of this track: tell its chain before one of them changes.

## Added by chain C's session, 30 December 2026 (branch `claude/final-build-t15i-f-a-c`)

- **Two findings of T17O about our code** (for a gap between two steps, or T15IS20):
  1. The folder `invoicing` is missing in `ACCESS_CODE` of `tools/checks/personal-tables.mjs`. Adding it makes the check stricter: a commit of its own between two steps, reviewed; what it then finds is repaired in the code.
  2. `docs/contracts/permissions.md` 6.2 says less than the code does since T15IS17 and 17a; nothing in it is false.
- **First whole verify of T15IS17b** (started 18:11 UTC on the code of `7ae09d6857`): red, NOT a pass. Seen while it ran, none in files of this track, causes not yet known:
  `packages/server/test/intake/ai-map-attack.test.ts` (attack 6, ten references: 5.3 s against its own 3 s), `packages/server/test/adapters/t15v-dodges.test.ts` ("one gate", 22.5 s), `packages/server-admin/test/payments-cancel.test.ts` ("100 rounds against the job", 52 s).
