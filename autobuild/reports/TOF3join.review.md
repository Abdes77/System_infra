# TOF3join: review of the join of TOF3, main 5a021f0f7d (TWS1) and TOF1S09a

Review of the join alone, by a reviewer who did not see the work; the steps in it were reviewed by themselves. Read: the merges `d7ac3741c1` and `89148360f1`, by line against their parents (what a side added is there, what a side removed stays away), and the files named as solved by hand.

**Verdict: the join is sound.** Nothing of a side is lost. Four texts did not fit the joined state and are repaired; two gaps in the tests are closed. It may not go into `main` yet, for the reasons under "Before main".

## What was judged

1. **Nothing lost.** In every file both sides changed, each added line is in the result, except the lines rewritten in the solved places and three record lines of `docs/DECISIONS.md` (below). No removed line came back.
   **Migrations.** Five orders were run: all files on an empty database, and the files of `19a0e5aa2d`, of main, of TOF3 and of TOF1S09a, each followed by the joined ones. The five schemas are the same, functions, triggers and rights included; only the order of columns in `platform.tenant_billing` differs, and no statement goes by it. `provision_tenant` ends as 4502: the body of 3111 and the look at `platform.site_domains`. An offer without an end gets no end there, and the triggers of 4201 need nothing of the body. `billing_state`, `meter_note` and `offer_get` end as 5998, `workspace_end` as 5999, `trial_offer_resolve` as 4242.
2. **`platform-api.ts`.** `provision_tenant` is two statements of one read committed transaction, the family first: by the pool without limits, by `heldTransaction` with them, in the open transaction with `platformApiIn`. It stands within `changingHosts`, and errors are translated as before. The order of locks of 4201 (signup, hostname, family) holds with the locks of 4500 (hostname, then the tenant).
3. **Websites.** The gate and the addresses in the workspace follow an offer in force, with and without an end, as the workspace does. `null` for the seats is right: both use the features only, and the one limit the gate reads is the cap on database work.
4. **The contract.** See below.

## Findings

| Weight | What | Change |
| --- | --- | --- |
| Medium | `docs/HUMAN_TODO.md` 7.TOF1-3 is to be run before the release, but its query read `trial_offers.offered`, a column that release brings: on a database of main it ended with an error | the query works before and after it; run on both |
| Medium | Two lists of `docs/RUNBOOK.md` (a workspace of a signup without a subscription) would name every company on an offer without an end as one whose payment was lost | both leave these out, and the text says so; run on both databases |
| Low | `trials.ts` and the staff contract said that TOF1S07a and TOF1S09a take the two refusals `not_yet` away. Both are in, the refusals stay | they name TOF1S09ab, as the runbook does |
| Medium (test) | Nothing tried `provision_tenant` with limits of time, a place solved by hand | new case in `packages/db/test/db-limits.test.ts`: the family is locked while it waits for a version, a wait past the limit leaves nothing and no lock, the next call makes the workspace. Red when the two statements are not one transaction |
| Medium (test) | No test had a website on an offer without an end | cases in `sites/gate.test.ts` and `procedures/sites.test.ts`. Red when the website goes by the state `trialing` |

Left as they are:

- Low: `offer_get` names the next offer by `uses` and `max_uses` and does not count the places that are held (4242); `tenant_take_offer` does. They differ only when versions with a card of the next offer hold the last places. Going on is then refused with `OFFER_CHANGED`. For TOF1S09b.
- Low: `docs/RUNBOOK.md`, "What a change of a live plan does", says that there are no kept prices and that the page shows none, beside the section on `billing_price_differs`, which has staff make prices in the staff app. It came with TOF2, not with this join.

## The frozen file

`docs/contracts/tenancy.md`, sha256 `3af16e08e1796ecb290f51e5d0bbcf0f5ebe4412059ba767a336fd1236120122`, approved and not changed by this review. Compared with the files of TOF3 (`45c72eb0…`), main (`2fb94f94…`) and TOF1S09a (`1aeab00d…`): every line that one of them added is there, in the order of each, none twice, and no line is in none of them. TOF3 gives the five rows of offers and signups, main the websites, `provision_tenant`, `hostnames_leaving`, `hostnames_connected` and `workspace_end`, TOF1S09a `billing_state` and `meter_open`. The rows of the replaced functions agree with their last bodies.

Three merge lines of TOF3 (`a9c090d2…`, `45c72eb0…`, `91c50226…`) gave way to one full record: two of the merges have a parent in common, which the check does not allow. The record names where each text came from.

## Runs

- `packages/server/test/signup` and `test/sites`, on the final tree: 54 files, 880 tests passed.
- `packages/db/test/platform` and `test/contract`: 50 files, 2,402 tests passed (run of the chain, before the repairs, none of which touches them).
- With the same and the procedures of websites, offers, stages, menu, seats and the isolation of the platform's functions: 83 files, 2,466 passed.
- Limits of time, website names, regions, placement, write path, staff's offers and prices, isolation of billing, portal names and regions, jobs: 33 files, 624 passed.
- Types: 66 of 66. Format of the changed files: clean. `frozen`: ok.
- `pnpm check`: red in `no-crm-code` alone (see "Before main").

## Not verified

No browser suite, no whole `pnpm verify`, no `packages/server/test/billing`, no measurement. The migrations ran on databases without customers' rows.

## Before main

- The runbook lets TOF1S09a into `main` only together with TOF1S09ab and TOF1S09b, and the migrations 4240 and 4242 only together with TOF3S03b. None of these three is in this branch.
- `no-crm-code` has to be green (`apps/admin/src/routes/trials/running.tsx`, in the review of TOF3S02).
