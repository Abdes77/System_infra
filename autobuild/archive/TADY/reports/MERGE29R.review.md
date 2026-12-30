# MERGE29R: independent review of the repairs after the money review (track TADY)

Reviewed: `git diff 25eaf9814f 2e82f53cd6 -- packages apps tools`, and whether it fits the merge of main after it (`03a25269aa`). Reviewer: independent, did not see the work. Read only: no test, build or database command was run and nothing but this file was written. The builder's report was read after the code had been judged.

## Verdict

**Sound after repairs.** No sequence was found that charges a customer twice, charges a closed workspace through the job, pays back twice, pays back too early by our own rule, or gives anybody a permission. The causes of findings 1, 2, 3, 4, 5 and 7 are gone.

One repair is needed before the merge (finding 1 below, small): the new day of the stop breaks the limit of 35 days, and a property test of the suite is now false, so a verify can fail by chance. The rest is low.

## Findings

### Critical, high

None.

### Medium

**1. After the repair of finding 5 spending can stay open longer than 35 days, and the property test that forbids it can now fail at random.**

- Where: `packages/server/src/advertising/funds/spend.ts` 73 and 80–85; `packages/server/test/advertising/funds/spend-open.test.ts` 103–127 ("for a stopped tenant it is over within 35 days").
- Sequence: a tenant with received money stops on 10 December at 12:00 UTC. The last booked day of its account is 10 December; the 11th is never booked. `lastDayOfStop` is 11 December. On 14 January at 12:00 UTC, exactly 35 days later, `oldestDay` is 10 December, so `day >= oldestDay` and `day < stopDay` are both true and `spendOpen` answers true. It ends on 15 January at 00:00 UTC. This holds for every stop from 10:00 UTC on with the UTC day of the stop as the last booked day; at the most it lasts 35 days and 14 hours. Before the repair only a day before the stop was waited for, and that was over within 35 days.
- The test asserts `open(35 * DAY_MS + a) === false` for random stops, days (offset 0 included) and `a` from 0. `{ stoppedAt: 2026-12-10T12:00Z, everReceived: true, lastDays: [2026-12-10] }` with `a = 0` contradicts it. No seed is set for fast-check in the repository, so a run passes only when it does not draw such a case. That the builder's run passed proves nothing here. This was found by reading and by date arithmetic, not by running the test.
- Cost: the money goes back up to 14 hours later than the code, contract section 13 and the runbook say, in practice at the next daily run. A closed workspace meets this case often, since no job books its days after the closing. The larger cost is a full verify that turns red without a change.
- Repair, in `spendOpen` after the line of the 7 days: `if (now.getTime() - stoppedAt.getTime() >= SETTLED_AFTER_DAYS * DAY_MS) return false;`. Leave the property as it is, and add the case as a fixed one:

```ts
it('is over 35 days after the stop, also with the UTC day of the stop as the last booked one', () => {
  const facts = stopped(accounts('2026-12-10'));
  expect(spendOpen(facts, after(35, -1))).toBe(true);
  expect(spendOpen(facts, after(35))).toBe(false);
});
```

### Low

**2. A check of main's was made weaker.** `packages/server/test/jobs/accounts.test.ts` 236–241: the schedules that settle were compared with `toEqual(['payments.daily'])` and are now compared with `expect.arrayContaining([...])`. Sequence: somebody gives `payments.look` a schedule of its own; the job is in the closed list, the new schedule is not, and the test passes where it failed before. The list of jobs above it is still exact. CLAUDE.md: "never weaken a test". Repair: `.sort()` and `toEqual(['advertising.funds-closeout', 'payments.daily'])`.

**3. A second dispute or failed refund of the same tenant on the next day sends no mail.** `packages/server-admin/src/fleet/funds-rules.ts` 53–60: the key is tenant and code, and a count of today or yesterday keeps the alert open. Sequence: dispute A on Monday at 10:00, one mail; staff answer it. Dispute B of another payment on Tuesday: the alert is still open, only its count rises, and it closes on Thursday. Monday's mail says "look for all of them", but B did not exist when it was read. The staff page lists standing faults of invoices only, not disputes. What is left is the log line and the error report, which is sent again since its 10 minutes are over (only with a reporter configured). Cost: a missed deadline at the bank, at most the disputed payment. The builder names the limit and decided it. Repair: put the day of the count into the key, so each day with a new case is one alert and one mail; the case "Again on the next day: the same alert, no second mail" of `funds-rules.test.ts` then changes with its reason.

**4. A workspace closed by mistake and opened again loses its collection, and nobody is told.** `closing.ts` 24–46, `job.ts` 279–283. Sequence: staff close the wrong tenant at 09:00, the daily run comes at 09:10, the tenant is opened again at 09:30. `renew` is false, the budget is empty, open invoices are void. If nobody sets a budget again, all that is left goes back to the card 7 days after the run, and the next budget is charged anew. No figure is wrong and nothing is taken; the decision is recorded (`docs/DECISIONS.md`, finding 1). But the runbook's part "Before you reopen a tenant" (`docs/RUNBOOK.md` 4022–4030) says what happened to the subscriptions and not this. For comparison, a missing key waits 7 days before it ends collection. Repair: one line there: look at `advertisingFunds.funds.get`; when collection has ended, tell the customer to set the budget again within 7 days.

**5. Older than the repairs, found beside finding 1 of MERGE29: a workspace that is `shut` keeps its prepaid money without an end.** The non-payment clock closes only a card-less trial that never subscribed (`platform_api.billing_state`, migration 0641: only that branch sets `v_close`; 0644 closes only with a `close_at`). A subscriber who stops paying is `restricted` after 14 days and `shut` after 30, and stays so. Sequence: 1,000 paid in advance, 200 spent, the subscription's card fails and is never put right. `advertising.funds` runs with `mayCharge` false: no renewal, no end, `renew` stays true, `stopped_at` empty, so nothing is due back, and `funds.refund` answers `spend_open` in a year too. It ends when staff close the workspace (then the repair works) or when the customer stops, for which the next track plans a procedure that works in every stage (TADS Q41.1143). Not a fault of the repairs and no reason to hold them. Repair: decide it as for the missing key: collection ends after some time in `shut`.

## The six points

**1. The closing job.** The finding is gone by its cause: `settles` lets the schedule and the runner bring the job to a closed workspace, `runCloseout` chooses its phases by the status read at that moment, and `CLOSED` holds no try and no renewal.
- Charged while closed: not by the job. `runFunds` returns for a closed workspace (`fundsOn`).
- Twice or too early: no. The end is decided again under the lock on `ads_funding`; a second `windDown` keeps `stopped_at` and never moves `refund_after` later; the pay-back is planned and booked under the same lock as before. Two workers, staff at the same moment and the settling of a deletion meet there.
- Deletion: the runner asks `tenant_settles` before a run; when removal begins during one, the tenant's database refuses the write and the run ends quietly (`overtaken`). `fundsUnsettled` still guards the last transaction.
- An open workspace, also one that is restricted or shut, never reaches `CLOSED`. A new budget set during the run stands (`agreed_at`). Opened again without a new budget: finding 4.
- A workspace stopped before the closing keeps its own day (up to 30 days); this is decided and tested.
- For the next track: no job of it runs in a closed workspace, so spending of the last days before a closing is never booked, the money goes back about 35 days later, and what was spent and not booked is our loss. The contract accepts it. With this repair it now happens without a deletion, so the booking of figures should settle too, or be finished before `tenants.close` is allowed.

**2. Migration 4106.** Writes no permission. `advertising.read` for `owner` and `support` comes from main's 3901 and 4101; `advertising.money` is held by `owner` by definition and stands in neither row. Nobody gains or loses anything against main. The changed file is safe only while no kept database holds the old one; the builder names the local ones that must be built again (`erp_dev`, `erp_rehearsal`).

**3. Migration 4173 and the alarms.** 4100 is the only other body of the function, also after the merge of main. Compared line by line: name, parameters, return type, language, `security definer` and `search_path` are the same; `create or replace` keeps owner and grants (`erp_client`, `erp_admin`, not public). The lock on the tenant's row is the same (`for no key update`, now through `select … into`), an unknown id still writes nothing and restores both settings, insert, count and clean-up are the same. For the six platforms nothing changes, null included. The checks take every row there was, and the codes of the two kinds cannot be crossed.
- The client role could name any tenant before and can now also use the six codes and the nil id. No request of a customer reaches the arguments, and rows are bounded by tenant, day and code, so it cannot fill the table.
- The nil id has no foreign key, joins nothing, is left out of the tenant rule and hits no purge. Its old rows go only with the next stranger; at most some dozens stay.
- Main's rule reads `wrong_account` only, so the new rows do not reach it.
- Mails hold the tenant id, the code and the count: no amount, name or id of Stripe. Once for each cause: finding 3.
- `funds.get` gives `alarms` behind the permission it had (`advertising.read`).
- A process that dies between the commit and the alarm loses the alert (named by the builder); faults of an invoice stay on the page.

**4. `attemptCharge` and `setBudget`.** Every path now asks. Between the question and `pay` lie seconds: in the job as before (one answer for a run that starts nothing new after 4 seconds), in `setBudget` the settling of voids at Stripe. A workspace closed in those seconds can still be charged once; the next daily run ends collection and the money goes back. No lock is held while asking. A customer who pays, is in the days of grace or in a running trial is not refused: it is the rule of the job runner, `accountOpen`. In `restricted` and `shut` a lower budget is refused too, which is right, since it would turn collection on. Calls: `setBudget` one more read (billing), the job none.

**5. `lastDayOfStop`.** Right in every zone from UTC-12 to UTC+14: never before the account's own day of the stop, at most two days after it, and over everywhere before the 7 days end. Money cannot be stuck for good. The limit of 35 days is broken by up to 14 hours: finding 1. No staff page names the day; the runbook (2862) and contract section 13 say "at most 35 days", which is true again after the repair. The next track must book every account to that day, with 0; the contract says so, its own spec (Q41.1173) not yet.

**6. The request id.** One id from the opening of a dialog to its end; a new dialog has a new one, so a second real correction of the same amount is booked. The server takes the header, keeps it in the ledger key `adjust:<id>` (unique for each tenant) and answers a repeat before any other check, so taking everything out twice with one id is no refusal. After a refusal nothing was written, so the same id with a corrected amount is right; after a lost answer the fields are locked. A payment back does not use the id for its decision and needs none: it pays only what is left.

## Fit with the merge of main

`03a25269aa` has no hand-made resolution in `packages`, `apps` or `tools`. Main brought no other body of `ads_alarm_note`, no other check on `ads_alarms` and no other settling job.

## The tests

By reading, the new tests look at behaviour and would fail without their repairs: `closed.test.ts` goes through the real schedule, queue and runner and compares our refunds with the stand-in's. Exceptions: findings 1 and 2.

## What I did not look at

- No test was run; whether the full verify passes is not known to me. Its log showed no failure as far as it had come, and it had not reached the end.
- `ar-XB.json`, styling, the staff page in a browser; Stripe itself.
- The parts of the money code the repairs do not touch, beyond what the points above needed.

## Repaired afterwards (orchestrator, 30 December 2026)

1, 2 and 3 as proposed (3 for `refund_failed` and `dispute` only; the other codes stand for one lasting fault); 4: a paragraph in the runbook, "After reopening, look at the advertising money"; 5: question C41-2 in `docs/OPEN_QUESTIONS.md`. The new case of 1 fails on the code before. Tests of the files touched: 694 passed.
