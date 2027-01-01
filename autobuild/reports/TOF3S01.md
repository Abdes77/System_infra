STATUS: DONE

# TOF3S01 · Running trials and the figures of an offer, on the server

Staff's API answers which trials run and when each ends (`trials.running`), and for every offer how many signed up, how many companies there are and how many pay (`trials.offers.figures`). Nothing that exists answers differently.

Red first: packages/server-admin/test/trials/running.test.ts, figures.test.ts: both files failed to load, `Cannot find module '../../src/auth/trial-figures.ts'`, before the statements were written.

## What was added

- `packages/server-admin/src/auth/trial-figures.ts`: the two statements and the cursor. `src/procedures/trial-figures.ts`: the two procedures. Both with `tenants.read`; both stand in `READ_ONLY_PROCEDURES`, so a read writes no row of staff's log.
- `packages/api-contract-admin/src/contract.ts`: `trials.running`, `trials.offers.figures` and their shapes.
- `4241_offer_figures_idx.sql`, `4241_offer_figures_signups_idx.sql`, `4241_offer_figures_uses_idx.sql`: one index each.
- `tools/kpi/plans.mjs`, `plans-figures.ts`, `test/plans.test.ts`: KOF4.
- Rows in `gate.test.ts`, `no-record-data.test.ts` and `contract.test.ts`.

## Done when

- **`running.test.ts`**, on a database of its own: the list equals the companies for which `billing_state` answers `trialing`, asked one by one over 30 companies: each status of a subscription with and without a trial of our own, overdue, closed, without a billing row, two subscriptions in both orders, an end that is past and none. Order, equal last days across a page border (one in three with a card), the last page, a full page without a next, ten wrong cursors, both filters.
- **Between two pages** a trial is extended, bought, ended or closed: no other row is repeated or hidden. The one that was extended stands a second time at its new day, which is where it belongs now.
- **`figures.test.ts`**: a trial with and one without a card, a refused one, a second offer taken, paying, overdue, cancelled, deleted, closed, two versions; the numbers written down by hand, and each counted again from the rows without a grouped statement.
- **Who may:** `support` reads both; staff without `tenants.read` get 403, nobody signed in 401.

KOF4: 0.305 of the target (the slowest p95 as a share of its own target): first page 15.2 ms, last page 11.3 ms (at most 50), figures of all 50 offers 30.6 ms (at most 150)

## Deviations

- **Three files for `4241`** (changed by the review): an index built beside running writes needs a file of its own. The figures of all offers read no index by offer; those of one offer read both. This report first said that they did not: the counts had been read too early.
- **The id of the KPI.** `KOF1` to `KOF5` in `autobuild/kpi.json` are readings of the offline track (T21C), and `writeReading` replaces an entry. The command stays `--only KOF4`; the reading is kept as `TOF3-KOF4`, and the three checks of `autobuild/plan.json` ask for `TOF3-KOF4` to `TOF3-KOF6`.
- **`tools/kpi/plans.mjs` exists on two other branches** (TOF2S06 with KOF3, TOF1S07b with KOF1 and KOF2), each with another frame. Whoever merges keeps one frame; KOF4 itself is `plans-figures.ts` and `kof4Reading`.
- **`packages/db/src/schema/platform.ts` is unchanged:** it does not describe the trial columns of `tenant_billing`.
- **`lastDay` may be null:** `billing_state` calls a company `trialing` whose subscription names no end. Such rows come last.

Existing code (rule 14): the cursor follows `tenants.list`, the figures `tenantCustomers`; nothing was copied from outside.

Deploy: three additive migrations, `4241_offer_figures_idx.sql`, `4241_offer_figures_signups_idx.sql` and `4241_offer_figures_uses_idx.sql`, each an index built beside running writes (`concurrently`); `pnpm db:migrate` before or after the new server. No variable.

Not verified: the comparison with `billing_state` ran against the body of `0641`. TUI26's `5990` and TOF1's `5998` replace it; `running.test.ts` has to be run again when they are in this branch.

## Closing block

```ts
trials.running        { cursor?, offerFamily?, cardRequired? } -> { trials: RunningTrial[], next: string | null }
RunningTrial = { tenantId, name, planKey, offer: { id, family, code, title } | null, cardRequired, lastDay: string | null }
trials.offers.figures { families?: string[] } -> { offers: { family, versions: (Figures & { id })[], all: Figures }[] }
Figures = { signups, workspaces, paying }
// refused (VALIDATION): cursor invalid_cursor, offerFamily invalid_id. An unknown family is left out of the figures.
```

- S02: 50 rows in a page, always; `next` is the next `cursor`. Versions come oldest first, offers newest first.
- The figures page says: a company that went from one offer to another counts at both; a refused trial is a signup and no workspace; a deleted company counts nowhere.

## The gate, on the tree after the review

Typecheck, lint and check exit 0. `packages/db`, `api-contract`, `api-contract-admin` and `plans.test.ts`: 5,755 tests passed. `packages/server-admin`: 3,628 passed, 8 skipped (the slow ones, as always). KOF4 within its target. Whole run: owed, shared with the next reviewed steps.
