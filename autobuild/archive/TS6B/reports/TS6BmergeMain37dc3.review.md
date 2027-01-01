# Independent review: merge a56255fdad (TS6B with main 37dc321c4c, TADY)

**Changes needed.** The merge loses nothing and the two code repairs are right and safe for tenant isolation. But what they drop can be lost for good, money included, while three places say that nothing is; finding `TS6B-F26` has too low a severity and its name must stand in `OPENING_WAITS_FOR`. No live customer is affected: North America is closed. By reading only; no test was run.

## Findings

### 1. Medium: a dropped event can be lost for good, and nothing stops North America from opening without a repair

`packages/server/src/advertising/funds/events.ts:105-113` answers 200, so Stripe never sends the event again. The jobs of the tenant's region make up for it only for an invoice they read:

- **An old paid invoice.** The watch `PAID` (`job.ts:157-168`) ends 150 days after the charge was made, unless one of our refunds is younger than 90 days or the charge was disputed (300 days). A refund made in Stripe's dashboard, or a first dispute, after that is read by no job. Main says so itself: `docs/BUILD_REPORT.md:9727` ("whose event is lost stays unbooked, at most that invoice's amount") and docs/DECISIONS.md, TADYS14c.
  Scenario: staff refund 200-day-old advertising money of a tenant in `na` at Stripe. The EU drops `refund.created`. The ledger there still holds the money, so the workspace can spend on advertising what it already got back (paying back reads the invoice again first). In the EU the event books it. For main the loss needs a failure of delivery; for a tenant in `na` it is every such event.
- **An invoice that no charge holds** (none, or its charge holds another one). The jobs find invoices only by `ads_charges.stripe_invoice_id` (`job.ts:178-181`). `syncOnce` (`sync.ts:496-501`) opens the tenant before it reaches `isNewStranger`, so for a customer that leads to a tenant in `na` the refusal is thrown first and no alarm is raised, at any age.
  Scenario: the tenant's database is restored to before the charge, or an invoice with our metadata was made by hand at Stripe, and the customer pays. In the EU staff get the critical alarm `invoice_mismatch` and pay it back (docs/RUNBOOK.md, "Alarms of prepaid advertising money"). In `na` nobody hears of it, ever. `TS6B-F26` does not name this case.

The one trace is `region.misrouted`, with a database id, at most one line a minute: no invoice, no tenant.

`tools/regions/set.mjs:36` states the rule: a finding that loses work or an audit row stands in the list; one that only delays stands in the runbook. This one loses a booking, its audit row and an alarm. It is the same kind as `TS6B-F15` (medium, in the list). "Low" is wrong.

Repair:
1. `autobuild/FINDINGS.md:939`: medium, must be closed before North America is opened; name both cases above.
2. `tools/regions/set.mjs:44`: add `TS6B-F26` to `OPENING_WAITS_FOR` and to its comment; the sentence in `tools/regions/test/set.test.ts:379`; the list in docs/RUNBOOK.md, "Open the North American region".
3. Correct "Nothing is lost" (docs/DECISIONS.md:18821), "Do nothing: the jobs ... read the invoice themselves" (docs/RUNBOOK.md:4908) and the comment in `events.ts:109-111`.
4. Worth adding now: log the invoice id and the event type with each dropped event, so that it can be looked up or sent again.

### 2. Low: the times in `TS6B-F26` are too short

- "An unfinished one after 15 minutes at most" is wrong for a workspace that is closed or has no key: only `advertising.funds-closeout` runs there, once a day. docs/RUNBOOK.md:3330 says it rightly.
- With the key it can be about 30 minutes: the job comes every 15 minutes and takes only what was read at least 15 minutes ago, so an invoice read just after one run's start is not due at the next. `job.ts` describes the same effect for the daily job (`syncPaidDaily`, `job.ts:364-369`). More than 10 due invoices take further runs.

Repair: say "up to about 30 minutes; once a day for a closed workspace or one without the key".

### 3. Low: the repair that F26 proposes needs two more words

"An address per region at Stripe" is not enough by itself. An address on the platform's own account gets the events of every tenant.

- The endpoint `/api/auth/stripe/webhook` also applies subscriptions and provisions signups, so the second address must be limited to advertising, or proven safe beside the first. `STRIPE_WEBHOOK_SECRET` must then differ per project; the runbook's step 3 says all Stripe variables but the Connect secret are equal.
- `alarmed.ts:83` (`holderOf`) tells staff at each event when the named tenant is another region's. With two addresses the wrong region would raise `ads_funds_stranger` for an alarm that the right region already remembers.

Repair: write both into F26. Handing the verified event on from the EU to the region avoids both.

### 4. Low: the job's part is not shown by a test

The case "its own region books it" (`packages/server/test/advertising/funds/events.test.ts`) delivers the event a second time under the other region. In the product no second delivery comes; the job does it.
Repair: run `runFunds` there instead of the second delivery. Add a case that a list of databases that cannot be read still answers 500 (true by reading, see below).

## 1. Is anything lost?

No.

- I made the automatic merge again (`git merge-tree`) and compared: only two files conflicted (`docs/KPI_LOG.md`, the staff contract test). Beyond the conflicts the commit changes only the two source files, their test, FINDINGS, DECISIONS, RUNBOOK and the report. No file outside `autobuild/` that either parent has is gone.
- `packages/api-contract-admin/test/contract.test.ts`: the title names both groups and the compared list holds `advertisingFunds` and `databases`; this track's `databases` cases are all there. Against each parent the file only gains, apart from the title. `packages/api-contract/test/contract.test.ts` gains `advertising.funds`.
- `docs/KPI_LOG.md`, compared line by line: every row of main is there as often as in main, and every different row of ours is there. Ours held two `TS7BS18` K4 rows twice; the second copies are gone, which is right.

## 2. Are the repairs right?

- **Only the region's refusal is swallowed.** `wrongRegionRefusal` (`packages/server/src/middleware/hosting.ts`) looks for `WrongRegionError` alone; a move, a wrong route, an unknown database, an unreadable list and any error of Stripe are thrown on and answer 500. The refusal comes before a URL is looked up or a connection opened (`packages/db/src/tenant-db.ts:237-249`), so nothing of the tenant is read or written.
- **How the job finds the invoice.** By the charge, which holds the invoice id before the invoice can be paid (`storeInvoice`, `invoice.ts`). So a payment of our own invoice is always found, also when a try died: open and failed charges are read by `UNFINISHED`, voided ones by `settleVoids`. The schedules are claimed per database by the region that serves it (`packages/jobs/src/schedules.ts:258`). The gaps are those of finding 1.
- **The tenant id in the metadata is used safely.** The event's signature is checked first and the invoice is read again from Stripe. The owner is the tenant of the Stripe customer (`tenantOfCustomer`), not the metadata. The metadata's tenant id is used only when the customer leads to nobody (`holderOf`): it must be a UUID, that tenant must have a charge holding this very invoice id (`chargeOfInvoice` with no named charge), and all that is written is the note of the alarm. A forged id of another tenant finds nothing and writes nothing. No money is booked by it.
- **Difference to other webhooks.** Tenant payments ask `databaseElsewhere` before anything; here the refusal of the pool is caught. Both are safe; the result is the same 200 and log line.

## 3. Does main's new code break this track's rules?

I found no place.

- **Jobs:** the two new ones use `defineSchedule` and the job's own `db`; the region guard is the runner's. The closed tenants of the close-out job are asked for by the same guarded database.
- **Staff procedures:** `packages/server-admin/src/procedures/advertising/funds.ts` opens a tenant only by `staffTenantDb`, one by one. The role `admin` is not bound to a region by the contract (docs/contracts/tenancy.md 4.1).
- **Alert rules:** `funds-rules.ts` and `deletion_advertising` read platform tables only.
- **Deletion:** `mayDelete` refuses `other_region` in `check` before any money is settled, and in `retain` and `documents` again. Before the line `holdForFunds` runs ahead of the last look (`beginRemoval`); a tenant whose region changed in those minutes could have its money settled first, which is what its closing does anyway. No change asked.
- **Start:** `startFundsPort` makes no client and reads no variable. No new start-up check and no cron part of its own.
- **Tools:** `kpi:ads-funds` makes a local database and points only the variables that name `erp_test` at it. No list of databases, no login of the queue and no read of a queue table in the product's new code (a test reads as `dispatch`).

## Not checked

- No test, typecheck or `pnpm check` was run. Worth running after the repairs: `packages/server/test/advertising/funds/events.test.ts`, `job.test.ts`, `tools/regions/test/set.test.ts`, `packages/server-admin/test/lifecycle/line.test.ts`.
- The arithmetic of the ledger, the refund and renewal code, the pages of the staff app, the Stripe stand-in and most of the measuring tool were not read line by line; they are main's and unchanged by the merge.
- Whether the migrations run beside this track's was not tried; they were read in part (4106, 4172, 4173).
- How Stripe itself behaves (delivery to two addresses, late refunds and disputes) was not tried.

# Re-check of bccc1776b8

**No changes needed.** All four findings are closed. By reading only; the runs in the repairs report were not repeated. Two small wording remarks stand at the end; neither asks for another step.

| Finding | State | Evidence (at bccc1776b8) |
|---|---|---|
| 1, medium: dropped events can be lost | closed as a finding of the merge; `TS6B-F26` itself stays open and holds North America closed | FINDINGS:939 is medium and names both cases; `OPENING_WAITS_FOR` (`tools/regions/set.mjs:48-55`) and `set.test.ts:379` hold the name, and so do RUNBOOK:4870, ARCHITECTURE:58, HUMAN_TODO:1028 and THREAT_MODEL:820 and 827. The sentences in DECISIONS:18821, RUNBOOK:4908 and `events.ts:109` are corrected. Each dropped event has a line with Stripe's invoice id and the event type (`events.ts:115`): no tenant, name or amount, and only after `wrongRegionRefusal` said yes, so any other error is still thrown. |
| 2, low: the times | closed | "within about 30 minutes", once a day without the key or closed, later with more than ten due: FINDINGS, RUNBOOK, DECISIONS. |
| 3, low: the proposed repair | closed | F26 names the handing on by the EU, and for a second address its limits, the secret per project and `holderOf`. |
| 4, low: the tests | closed | The first case books by `runFunds` in the tenant's region and has no second delivery; it also shows two dropped lines within the minute in which `region.misrouted` is silent. The new case makes only the reading of the list fail, counts that it was asked for, and expects 500 and no dropped line. No old expectation was weakened. |

## The runbook's warning about `funds.adjust`

True by the code.

- `adjustFunds` (`staff.ts`) books a row `adjusted` with no charge. The booking of an outside refund never looks at such rows: `planLosses` (`dispute.ts`) counts only the received, refunded and disputed rows of the charge, and its key is `refund:<Stripe's id>`.
- So as soon as the invoice is read again the whole refund is booked as well, and the media is out twice. Where not enough is left, an `absorbed` row covers the difference (`absorbedBy`, `ledger.ts`): we would carry it.
- Paying back does read the invoice first: `syncedLook` (`refund.ts:646`) syncs every invoice of the plan before it writes. A deletion reads the held invoices too.
- The way the runbook gives instead is right: `syncInvoice` has no limit of age and books the refund or the dispute by its own key, once.

## `TS6B-F27`

Right, and "low" is right. The three cases compare every role that is no superuser; roles belong to the whole server, and `pools.test.ts` commits logins `ts6a_pools_...` that are members of `erp_client` or `erp_admin` and so inherit the right to call. The clean-up in `dispatch-role.test.ts` deletes every `drain` row that is new since its first read, so also the one `drain.test.ts:229` reads by its build. Both proposed repairs fit and weaken no check. No product code is concerned.

## Wording only

- The runbook's "would then take it out twice" holds for an invoice that is in the plan of the paying back. With nothing left there is no plan and no reading. The advice is right all the same.
- F26 says of both cases that a booking, an audit row and an alarm are lost. A refund made at Stripe raises no staff alarm in the EU either, only a dispute does; and an invoice that no charge holds is never booked, only told of. The severity does not change.

Not checked: the browser suites, K1 and the full verify; how Stripe behaves.
