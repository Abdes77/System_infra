# Hand-over of track T15I (invoices), 30 December 2026, 20:30 UTC

Branch `claude/final-build-t15i-f-a-c` (chain C, a copy of chain A's `claude/final-build-t15i-f-a`). **Rests until Tuesday 5 January 21:00 UTC** (order 1234). Chain E or F may go on before that on a copy of this branch: set `branch` in `autobuild/plan.json`, then `node autobuild/ab.mjs takeover --lean`. Nothing runs, no draft pull request exists, the check-in is off. T15U waits for this track, and T15R and T15N behind it.

## Where it stands: 26 of 30 steps closed

| Step | State |
| --- | --- |
| up to T15IS17a | closed: built, reviewed, gates passed |
| **T15IS17b** (payments kept at a deletion, platform migration 4175) | built and reviewed (nothing to repair), **NOT through its gate: the whole verify for 16b, 17, 17a, 17b is still owed.** The run is paused, the step is not issued |
| **Merge 13** (677ff86b82, main c7222eda3e, bundle 18 and TUI16) | committed and pushed; **NOT reviewed** (the review was started and stopped at once by the usage limit, no report) |
| T15IS18 (K4 under load), T15IS19 (acceptance), T15IS20 (documents) | not begun |

**Proved, and on which commit**
- Whole `pnpm verify`: exit 0 only for T15IS16 on 8108caff8a (main b7b7de539b). **Nothing newer has a green whole run.** `pnpm test:e2e` never ran on this branch.
- On merge 13 (677ff86b82): typecheck, lint, check exit 0; the migrations apply; `frozen.mjs` ok (54 files). No test ran on it.
- On the code before merge 13 (that of 7ae09d6857), whole verify of 30 December, 18:11 to 20:12 UTC: **red, and stopped by the orchestrator** after about 3,250 of 3,900 files, because it could no longer count. Red in it: `intake/ai-map-attack`, `adapters/t15v-dodges`, `payments-cancel`, `market/hostile`, `market/speed`, `connectors/account-oauth`, `procedures/portal-links` and **our own `invoicing/calculate.test.ts`** (two cases, "read through the record index", 5.0 s, and "when its times change between two pages"). Run alone right after: 7 of the 8 files pass, 465 of 466 tests; `market/hostile` is red on a measured time (5.1 ms against 5). Reading: that container was slow (it had done 83 percent of the files after two hours). Not proved: that the rest of the files is green.

**Main in the branch:** c7222eda3e. Main itself was red there (`apps/admin/test/tenant-restore.test.tsx`, order 1233); the repair and the market time tests are in pull request 332.

**Reviews owed**
- Merge 13, by an agent that did not see it: report `autobuild/reports/T15Imerge13.review.md` ending with `Open:`. Main brought no change to invoicing, records, permissions or migrations; it did change `packages/db/src/role-check.ts` and `role-safety.ts` (tenant isolation, reviewed in main). Ask the chain session first whether section 13 of COORDINATION.md wants it on the dearest model.
- The steps 09 to 17b: none owed. The row of 17b in `autobuild/FABLE_OWED.md` still gets its "done 30 December 2026".

## The next commands

1. `git fetch origin main`; if main has the repair of `tenant-restore` (332), merge it now, while no step is issued (NEEDS.md, "A merge, in exact commands"); the review then covers both merges.
2. The whole run, once: GitHub's on ONE draft pull request (title `Final build, T15I: Invoices: posting, credit notes, payments`, first line `draft, not for the lane`), when nothing in the lane waits for machines. The branch must merge into main without a conflict, else GitHub starts no run. Or here on a fast container: `node autobuild/steps/t15i-checks.mjs verify T15IS17b` (a fresh container needs `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`; not between 22:30 and 24:00 UTC).
3. `node autobuild/ab.mjs resume`, `next`. **`next` deletes the report:** `git checkout HEAD -- autobuild/reports/T15IS17b.md`, add `Verify: GitHub, every job green on <40 characters>` or `Verify: exit 0 in <n> s`, then `ab.mjs gate --wait 540` until it does not say `running`.
4. The review stands ready: copy `autobuild/side/T15IS17b.review.md` to `autobuild/reports/T15IS17b.review.md`. `ab.mjs pause "<reason>"` before the last gate call, gate again.
5. In the gap: a new K6 reading `T15IMAIN` on the merged commit of main and a new line `- T15I merge3:` (NEEDS.md; the ones in the tree are of ce3475a2dd, and `ready` does not see that); T17O's finding 1 below.
6. `resume`, `next`: T15IS18, 19, 20; then the closing of `autobuild/CHAIN.md` step 6 a to c (remove `autobuild/side` and this folder).
7. `T15U-F11` (below) is a finding, not a condition.

## Traps

- **Merge main only between two steps**, or while none is issued. The repaired guard of `ab.mjs` (8e16c6c9d0) is in this branch since merge 13.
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

## Two findings of T17O about our code (30 December 2026)

1. The folder `invoicing` is missing in `ACCESS_CODE` of `tools/checks/personal-tables.mjs`. Adding it makes the check stricter: a commit of its own between two steps, reviewed; what it then finds is repaired in the code.
2. `docs/contracts/permissions.md` 6.2 says less than the code does since T15IS17 and 17a; nothing in it is false. For T15IS20 or the gap before it.
