# Independent review: TS6B, merge 47439f3550 (main e7da8fba17) and repair 1166cffbb5

**Verdict: accepted. No MUST, four SHOULD.** None of the four does harm while North America is closed; 1 and 3 belong to the conditions for opening it. By reading of commits only: no test, command or database was run, and nothing but this file was changed.

## Findings

### 1. SHOULD (before North America opens): the client events of a reopened workspace of another region wait, and only a log line says so

- Where: `packages/server-admin/src/procedures/reopen.ts:97-112` and `:223`; `packages/jobs/src/rebuild.ts:46-50`.
- Scenario: staff reopen a closed workspace of `na`. The client half is refused every time (`guardRegion`, `packages/db/src/tenant-db.ts:246`), so this is the normal course there, not a failure. The page says it is open; the customer's waiting events (mails, webhooks, automations) are not sent until somebody reads the staff server's log and runs `pnpm jobs:rebuild --tenant <id>` with that region's variables. Neither `OPENING_WAITS_FOR` nor "What does not work there yet" of the runbook names it.
- Smallest repair: a row in `autobuild/FINDINGS.md` ("before North America is opened") and a sentence in that runbook section. In code, without opening the guard: let `rebuildPointers` as `admin` take all topics for one given tenant. The policy `due_insert_admin` (`packages/db/migrations/tenant/0201_jobs_tables.sql:36`) already allows the admin role a pointer of any topic, and a pointer written twice is harmless.
- Test: with `twoRegions()`, a workspace of `na` with one open event `test.waits` and one `job.staff.waits`; reopen from the staff side; both have a pointer in `na1` (or, with the finding only: the staff one has, the client one has not, and the log names it).

### 2. SHOULD: the test of the repair replaces the part it is about

- Where: `packages/server-admin/test/tenants/reopen-events.test.ts:7-11, 20-23`.
- Scenario: `rebuildPointers` is a mock that throws `WrongRegionError` by itself. The test proves the loop and the log line. It does not prove that the real client half ends with code `WRONG_REGION`, nor that the admin half reaches `na1`. If either changed (an error wrapped on its way, a guard on the admin role), it would stay green. `reopen.test.ts` covers both roles with real databases, but in one region only.
- Smallest repair: keep it and add the case of finding 1 on `twoRegions()`, as `packages/server/test/billing/region-webhook.test.ts` does for the webhook.

### 3. SHOULD (before North America opens): the audit row of a cancelled second subscription is missing for good, and nothing records that as open

- Where: `packages/server/src/billing/events.ts:411-452`, the branch at `:444`. It is main's code, not the merge's.
- Money: nothing is lost and nothing more is charged. The subscription is cancelled at Stripe before the audit row is tried. The platform alert `billing_duplicate` is opened before that, names tenant, both subscriptions and invoice, and stays open as `cancelled` until a person refunds and closes it. The first invoice of the second subscription was paid, and its refund is by hand, as in the EU. So the report's "only a log line" (its item 2) is too dark: only the row in the customer's own audit log and its event `billing.duplicate_cancelled` are missing. No code of ours listens to that event.
- Scenario: a customer in `na` pays twice; his audit log never says that a subscription of his was cancelled. The event is recorded as done, so no later run writes the row.
- Smallest repair: a row in `autobuild/FINDINGS.md` with the condition "before North America is opened". The repair itself belongs to the track that carries platform changes to a region (TS7E).
- Test when repaired: `region-webhook.test.ts` also expects exactly one audit row in `na1`, after a repeated delivery too.

### 4. SHOULD: the check in the closing note does not see main's plan files overwritten

- Where: `autobuild/steps/ORCHESTRATOR_NOTES.md:109` (item 8).
- Scenario: the merge keeps this track's `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` over main's of TUI08 (right for now). The note says to put main's back, but its check, `git diff --diff-filter=D`, lists deleted files only. If the step is forgotten, the four files are modified, not deleted: the check is clean, and TUI08's running plan and state in main are replaced by this track's.
- Smallest repair: add `git diff --quiet origin/main -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md` (exit 0), and use `--diff-filter=DM` for the files of `autobuild/steps` and `autobuild/reports`.

## What was right

- **Nothing of either side lost.** `git show --remerge-diff` differs from the automatic merge in ten files only. In code: `exports.test.ts` (entries of both) and the head comment of `fleet/alert-rules.ts`. `DECISIONS.md` and `RUNBOOK.md` keep both sides. Under `autobuild/`, four files are this track's and `kpi.json` is main's. `queue-figures.ts`, `region-sweep.ts`, `tenant-db.ts`, `packages/jobs/src` and the health code are as before the merge; `packages/server/src/billing` is exactly main's.
- **Main's new code and the track's rules.** Product code gained two places that reach a tenant database by a new call: `reopen.ts` and `cancelDuplicate`. No new list of databases, raw tenant connection, sweep of tenants or use of the dispatch login. The new rule `signup_plan_unavailable` reads `platform.plans` only. `db:repair-5984` works on the platform database, under the lock of `db:migrate`, and refuses a standby.
- **The repair of `tenants.reopen`.** The guard refuses the role `client` only and is untouched; staff code is by design not split by region. The admin half selects `job.staff.*` rows only (`rebuild.ts:46-55`) and writes pointers and its own audit row, so it does nothing the guard was meant to refuse. Files are what `servedElsewhere` protects in deletion, export and restore; opening touches none. The restore engine has the same pair of calls in one go, but refuses a workspace of another region at the request, so it needs no such repair.
- **Order and rollback.** The opening commits first (`reopen.ts:128-222`), then the events are sent. A failure of either half, or of both, leaves the workspace open, stops neither the other half nor the answer, and is logged with role and code. Both halves can be repeated.
- **The 22 functions.** 5 in 5980, 8 in 5981, 3 in 5983, 2 each in 5986 and 5987, 1 each in 5988 and 5989. Each is revoked from `public`, granted by name, `security definer` with `pg_temp` last, and named in `client-role.extras.json`, the isolation inputs and `client-functions.test.ts`. None lists across tenants. Those that answer about one tenant, signup or subscription take the id the server passes, as the older ones do; `closed_tenants_of` reads the membership itself; `plan_by_offer` answers a key and seat bounds only, and the same nothing for every wrong code.
- **`alerts.resolve`**: `alerts.manage` (owner and support, as `alerts.acknowledge`). Closed list of codes and states, judged under the row lock; the audit row is in the same transaction, so without it the alert stays open. The note is shown only with `audit.read`.
- **`tenants.reopen`**: `tenants.write` (owner), and `billing.override` as well for a trial's end, asked before anything is read. The audit row, with reason, closing, new end and ended deletion, is in the transaction of the opening.

## What needs a run

1. The full `pnpm verify` on 1166cffbb5 or later; the report says it was not run after the merge.
2. `packages/server/test/billing/region-webhook.test.ts` and `packages/db/test/regions`, and the new case of findings 1 and 2.
3. The slow files, split mode and the browser suites. `test:a11y` now asks for 59 passed, from main's new screens. The room in the core list (item 7 of the closing note) is to be counted again.
