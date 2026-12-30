# Review of the plan of TUI26, round 1 (30 December 2026)

Three read-only critics (opus, high) read the plan at 409313e99. A = completeness and architecture, B = step design, C = model, effort, cost and scope.
Every finding is applied except where a ruling below says otherwise.

## A: completeness and architecture
1 MUST. A debt paid after the subscription ended: shut in the same second, and its 90 days may be over already. RULING: (a) `gone_at` is the greater of the end of
  access and the moment the debt clock stopped; (b) REQUIREMENTS section 9 says paying restores access, so the payment opens the workspace for 14 days by the same dated hold as the
  migration's, with the notice that says until when and that a new plan has to be bought; pages and mails say so before he pays. Tests: paid 100 days after the end; paid twice; an invoice
  voided is not a payment and gives no hold. Goes to "For the owner" as a default.
2 MUST. A debt that begins at or after the end must not open a shut workspace: the stage stays `shut`; a debt from before keeps its stages. The page offers paying it. Such a workspace counts as gone; the
  deletion still waits for what an open debt or refund makes it wait for today. In the table and the model.
3 MUST. The stored Checkout session is often the old, paid one: under way only if its subscription has no row yet or an `incomplete` one.
4 MUST. Reopening, clearing a staff date and the trigger of 5985 never move the day of deletion to an earlier one than told: a stored floor for `gone_at`, ignored for access.
5 MUST. `docs/HUMAN_TODO.md` 12.T11F-2 tells staff to delete by hand after 30 days: goes into correction 5 and the documents step, with "Kept until" of the staff page as the day.
  RULING on top: `tenants.delete` (by hand) shows the kept-until day before the confirmation if a field for it is there; it is not refused (staff's right is unchanged).
6 SHOULD. An unpaid period that was voided or forgiven counts as paid: a known limit, on the release list and in the RUNBOOK.
7 SHOULD. A lost end event: Stripe is also asked about current rows whose `period_end` passed more than 3 days ago. No answer shuts nobody.
8 SHOULD. Rows already set to end on another day before the release are found by the first sweep and get the notice and the 14 days.
9 SHOULD. A leftover `unpaid` or `paused` row beside a `canceled` one, without a clock: RULING: `billing.cancel` ends them too, and D2 ignores them when another row is `canceled` and no clock runs.
10 SHOULD. The website chat reads no stage: refuse `shut` in `loadChannel`; the widget, workflow hooks, SCIM and the pay page join `ended.test.ts`.
11 SHOULD. No `closed` notice while the removal runs.
12 SHOULD. A date of staff replaces an infinite hold; the notice can be sent again.
13 SHOULD. A purchase saved onto a workspace just closed: look once more for a current row between the closing and the first removal and undo the closing. `billing_subscription_save` is not changed (closed money review).
14 SHOULD. S01 measures the time per call before and after; the ended rule is computed only when no current subscription was found.

## B: step design
1 MUST. `workspace_end` also gives the day a cancellation would end and the day data is kept until while the workspace is open; same names in every brief.
2, 3 MUST. Whole runs. RULING: only GitHub's run on the pushed head counts; no whole run here. At the end of a group (S01; S02 with S03; both parts of S04; S05 to the last step) the track session pauses the run before the
  last gate, waits for GitHub, writes the line and resumes. A red run gets a repair step (`TUI26S03r`) by `replan` before `resume`, with its own review. Protect lists name old files, so that a repair migration is possible.
4 MUST, 5 MUST. S07 and S04 are each split in two: S04a days and staff procedures, S04b the deletion's line; S07 the walks (product repairs allowed, reviewed), S08 KPIs, documents, the release list.
6 MUST. The stand-in's `period-end` moves the end of the period to the moment of the end; a test that the state is then `shut`.
7 to 14 SHOULD. Applied.

## C: model, effort, cost, scope
1 MUST. The tiers of the plan are haiku, sonnet, opus: the retry ladder never reaches fable.
2, 3 MUST. `billing-notices.test.ts` belongs to S02, `read-only-banner.test.tsx` to S05; S05 and S06 run the whole tests of their app and of `packages/i18n`.
4 MUST, 5 SHOULD. See B 2.
6 MUST. See B 5.
7 SHOULD. Leave the automatic deletion of a workspace that is still shut to a later track. RULING: not taken. R5 is the owner's word (order 976) and stays whole; it is S04b, after the staff's page can be built, so nothing waits for it.
8 to 14 SHOULD. Applied; the money and access review before the merge is arranged by the chain session, with its line in `autobuild/FABLE_OWED.md`.
