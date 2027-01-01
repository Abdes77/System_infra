# Review of TUI26S02b

Two mistakes found and corrected, each with a test that failed before; one comment corrected. No frozen contract file and no path of the step's "Do not change" list was changed, neither by the step nor by this review. Nothing was copied from elsewhere.

## Found and changed

1. **Serious: access could end before a mailed day.** The mail of a cancellation that still runs (key `ending:<last day>`) named the open-until day with staff's dates in it. Staff's date is cleared when a payment fails and is made before the end (trigger of 5985; 5990 keeps it only once every subscription is over), or when staff take it back. The key does not change with it, so no other mail follows: mailed day 40, shut on day 20. The "kept until" day in the same mail was too late by as much.
   - `packages/server/src/jobs/billing-notice.ts`: such a mail now names the last paid day or the dated hold (`ownUntil`), and counts `keepDays` from that day. A date of staff that still stands when the subscription is over is mailed then (`...:open:<day>`, as D10 has it). A cancelled trial's sentence about its data follows the same rule.
   - This replaces the step's first decision, for staff's dates only; a hold is still named. Line in `docs/DECISIONS.md`.
   - The price: a customer to whom staff gave more time reads the earlier day first, and the later one once the subscription is over.
   - Test: "a date of staff while a cancelled subscription still runs".
2. **Middling: an untrue sentence about money.** A trial with a card, cancelled to a day after the trial's end, is charged when the trial ends. Its reminder said "nothing is charged", because `ends_at` counts `cancel_at` since this track. It now has the text `trial_card`; a trial that really ends keeps `trial_cancelled`, also beside an older subscription that is paid for longer. Line in `docs/DECISIONS.md`. Test: "a trial with a card that is cancelled to a day after its end is charged then, and reads so".
3. **Small:** the comment on `KB3_PAST` in `tools/kpi/billing.mjs` said "two per case"; with 24 cases and 40 tenants it is "each case at least once".

## What was tried and holds

- **Death at each point.** Before the last mail, between the mails and `billing_end_told`, between that and `billing_notice_sent`: the held day is fixed in the notice, so the repeat has the same words and keys; after `billing_end_told` it lapses. The day that stands is never before the mailed one.
- **Bought again, taken back, a debt:** looked at again at sending; no mail. "A new plan opens the workspace again" is also true with an old debt beside it: a paid purchase stops the clock (`ended-debt.test.ts`, "shut, then a new subscription is paid").
- **The debt's mails after an end:** the sentence of the 14 days stands only where `pay_opens_days` is not null.

## The three known limits of the report

1. A lapsed notice counts as sent: accepted. It needs a change between claim and sending, `ended` still comes, and access does not depend on it. The same holds when a debt runs at the moment of sending.
2. Words that change between two attempts are refused by the mail service: accepted, a held workspace stays open. Staff's dates no longer change the words of a running cancellation.
3. A held notice sent more than a day late names less than 14 days: accepted. The workspace is open 14 days from the sending, longer than mailed.

Left as they are, both rare:
- A held notice reached one of two people and then failed three times; staff then give a date before the day that one person read. They get a mail with staff's day, which is earlier. The brief forbids storing a day while a mail failed, and it takes an act of staff.
- Attempt one reached somebody and the process died, and the subscription ended within that hour while a dated hold runs: he gets a second mail about the same day, with other words. Closing it needs the claim in SQL (5991).

## The two changes outside "Owns"

- `tools/kpi/billing-worker.ts`: needed. Harness and worker share the list of cases, and KB3 could not measure the new kinds without it.
- `packages/server/test/billing/ended-debt.test.ts`: right. D6 opens the workspace for 14 days once the debt of an ended subscription is paid, and D10 has a mail for exactly that ("a debt paid after the end"). "No mail" was true only before this step. The assertion became stricter: one mail, then none.

## Run on the final tree

- `ended-notices.test.ts` (36 cases), the eight older files of the plan, `ended-debt`, `isolation/jobs` and `tools/kpi/test/billing.test.ts` in one run: 12 files, 241 passed.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/billing/advance-notices.slow.test.ts`: 3 passed.
- `pnpm kpi:billing --gate`: exit 0; KB3 174 notices, 21 `ending` and 6 `ended`, 0 claimed twice, 0 mailed twice, 0 unsent. It added rows to `docs/KPI_LOG.md` and `autobuild/kpi.json`.
- `node tools/checks/frozen.mjs --reviewed`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: `pnpm verify` (the gate note forbids it) and the check of the whole run of TUI26S01b, which is the track session's.
