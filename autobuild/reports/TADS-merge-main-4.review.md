# Review of the fourth merge of `main` into TADS (the one that brought TADY)

Reviewed: d2b9e38db8 (parents d9de7c4f86 and 37dc321c4c) and c19904e3b6 on `local/tads-main-tady`, by an agent that did not make them.

**Verdict: the merge is right; no code had to change. One gap in the briefs (money, CF7) is closed in the commit of this report.**

## What was checked, and how

- **Nothing lost.** The merge made again with `git merge-tree`: nine files in conflict; beyond them the committed tree differs in two files, the test of the share port and the count baseline. All 25 files that both sides changed were compared line by line with both parents and their base: what is gone are the counted titles, the head comments of our two port files, `main`'s reading of K1 in `kpi.json` and "is its only caller".
  A file that one side alone changed equals that side, but for those same two. Our plan, state, SPEC, PLAN_REVIEW, steps, reports and `archive/TADS` are unchanged by the merge.
- **The port files.** `funds-port.ts` equals `main`'s. `share-port.ts` has `look?`, its comment, one import and one sentence more; the block in TADY's test has the same two lines more. Each interface and each function to register or read is defined once. No source of ours calls `look`, and `limits/share.test.ts` forbids it in `limits`, `changes` and `watch`.
- **Lists.** `TENANT_TABLES` loaded and counted: 176 (65 restore, 93 keep, 2 counters, 9 transient, 7 guard), 88 keep without the five named apart. Client role, isolation inputs, the clauses of the client functions and the deletion hold both sides. In an export are left out: `ads_charges.payment_url`, `ads_funds.note`, `ads_platform_fee_days.rate_ppm` and `fee_minor`, our marks and the platform's words.
  The staff contract has the groups of both sides. Nine keys `advertising.*`: each is "off unless granted" or tested as absent from the standard plan. The count baseline adds up (3,465 files, 151,920 tests) and lost no file.
- **Alarms.** The six codes under `stripe` and `wrong_account` under the platforms stand apart in the check of 4173, in the two forms of `ads_alarm_note` and in the staff rules, each of which reads its own.
- **Locks.** TADY's code locks `ads_funding` alone: `view` for share, every change for update. That fits `ORDER`; our sources with row locks are those listed.
- **The port is registered now** by `createApp`, `createAdminApp` and `registerFundsJobs`, always the same object, so twice is harmless. No test file of ours makes an app or a worker; the seven that use the ports start with fresh modules, and those that register one take it away again.
- **`advertising.funds` off stays closed.** `setBudget` throws `feature_off`, `view` is null while the ledger is empty, and nothing fills `fundsView`. Nothing of ours charges or starts yet; the briefs of 12b and 19d refuse with `no_money_port`. `view` does not ask for the key: money received before the key went is still answered, until TADY ends collection after 7 days. That is as contract section 17, 5 and 24b have it.
- **Migrations.** `main` brings tenant 4105, 4107, 4108, 4109 and platform 4106, 4172, 4173; no number twice. No function, table or check is written by both sides. The runner applies by name what is missing and ours name no object of TADY's, so both orders give the same schema.
- **The texts**, against TADY's code: the nil id under `stripe`; the checks of 4173 and their codes; the two jobs with feature and account; where `budgetInForce`, `FUNDS_CURRENCIES` and `floorOf` stand; for share and for update; `summary` null only without a fee; `FundsViewPort` and `chargeRefusal` not built; `funds` and `fees` of the staff router; `funds/` and its migrations unchanged since `fbbadb9285`. All right.

## Findings

1. **SHOULD (money), closed.** 22d set both customer columns to null whenever it wrote a day anew, so a country that went and came back had lost the rate it was charged at, and a rate raised in our table meanwhile would have been taken. The same through `known: false`, `differs` and a fee wholly absorbed, for 22e had "null where nothing of it is the customer's".
   Now the rate stays in the row: `customer_minor` 0 with the old `customer_rate_ppm`, never null again and never higher. **The checks of 4116 allow it** (0 between 0 and `fee_minor` 0, both columns set, `known` still true, since only known countries are ever charged), so there is no new column, no migration and no further step. Contract section 11 (CF7 and the table), 22d, 22e, 25d (a row of spending 0 is no line) and docs/DECISIONS.md say it; 22d and 22e have a case each with a planted fault.
   The comment of 4116 ("0: rounded to nothing") is narrower than that; an applied file is not changed for a comment.
2. No fault of `main` was found.

## Not checked

No test, no typecheck, no lint, no check of `tools/verify.mjs` and no migration was run here: the order forbade it. That both orders of the migrations give the same schema was read, not tried. The figures of TADY's own tests are not in the baseline, in `main` neither. The first full run on new databases covers the merge.
