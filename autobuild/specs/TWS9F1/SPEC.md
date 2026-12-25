# TWS9-F1: refunds and payment events of a closed workspace (spec)

Written 25 December 2026 by the track session of TWS9, by reading; nothing was built or run. Finding TWS9-F1 in `autobuild/FINDINGS.md`; rulings: order 860 of the board and `docs/DECISIONS.md`, "TWS9, refunds and a closed workspace". Two building steps and one money review.

**Starts when** both are in `main`: TWS9, and the job form of order 684 (`packages/jobs/src/account.ts`, chain F) with the value of the section "The job form". **Built before** TSHO5, whose cases of a closed company cannot pass without it.

## Why

A refund somebody was promised is money owed. Today, when a workspace is closed: its jobs are skipped, so a refund that is `asked` is never sent; the event address ignores every payment event (`tenant-payments/events.ts`, the line that asks for `status 'active'`); and the deletion asks nothing of payments, so the row of the owed refund is deleted with the rest.

## The job form (settled: order 862 of the board, 25 December 2026)

**`account: 'records'` does not run for a closed workspace.** Read on 25 December on chain F's branches bundle-2 (896cacf28), repairs-5, repairs-10 and repairs-16: `packages/jobs/src/run.ts` answers `skipped` for `status === 'closed'` before it reads `account`. Taking that line away is no answer: about 50 jobs name `records`, and all of them would begin to write in closed workspaces.

Decided: a fourth value of the same form, `account: 'settles'`: as `records`, and also in a closed workspace until its deletion has begun to remove rows. It is still one form. A test holds the list of these jobs with a reason each. TSHO13 and TSHO5 use the same value where they say `whenClosed: 'runs'`.

## Requirements

| Id | Requirement |
| --- | --- |
| Q45.913 | `payments.refund.send`, `payments.look`, `payments.tell` and the schedule `payments.daily` run for a closed workspace until its deletion has begun to remove rows; no other job of this track, and no job that starts a payment. Every other job stays skipped. |
| Q45.914 | The event address works off **every** payment event (paid, late, refund, returned refund, dispute) of a closed workspace, until its deletion has begun to remove rows; then it answers 200 and writes nothing. Events of the account go on as now. |
| Q45.915 | A deletion, automatic or asked for by staff, does not pass its phase `check` while the tenant has a refund that is `asked`, whatever its `error_code`. It waits (`{ wait }` of the runner) and shows the reason and the number of refunds in its progress. It asks again right before the first thing that cannot be undone (phase `objects`). A tenant without payments waits for nothing. |
| Q45.916 | After 30 days of waiting staff are told once, with the tenant's id and the number of refunds, no amount and no person. The deletion still waits. |
| Q45.917 | Staff can cancel a refund that is `asked`, with a reason, for a closed workspace only. The provider is looked at first: a refund it already has is settled as it stands there and not cancelled. A cancelled one is `failed` with `error_code` `cancelled_by_staff`; the reason stands in the staff audit log and in the tenant's audit log, which the deletion keeps. |
| Q45.918 | If the money left all the same (a sending was under way), the next look or event makes the refund `done`; the guard of 4533 allows `failed` to `done` for that. Never more goes back than came in. |
| Q45.919 | A refund whose account is gone (`account_closed`) can never be found out: it holds the deletion until staff cancel it. When the provider cannot be asked at all, the cancel says so and needs a second, explicit confirmation. |
| Q45.920 | A workspace opened again carries on as if it had not been closed. The price of TWS9 (a first refund by hand, or a dispute, on an older payment stays unknown after a closing) is gone, and the documents say so. |

## Facts of the code (TWS9's head, main f4948a84c)

- Sending: `sendRefund` (`look.ts`) and `resumeRefund` (`refunds.ts`): looks at the provider first, sends only what is not there, tries every hour, after 7 days once a day (`refund_stuck`). It settles by its own look, so a refund is confirmed without an event.
- `leaveToAdmins` sets `account_closed`; `sendRefund` never picks such a row up again.
- The deletion: `packages/server-admin/src/lifecycle/delete.ts`, phases `check`, `retain`, `objects`, `purge`, `platform`, kept in `cursor.phase` of `platform.tenant_operations`; "begun to remove rows" is `purge` or later, also when the operation then failed. `check` can already wait (`exportRunning`, `noticeState`). Automatic deletions are made in `lifecycle/auto.ts`; staff's by `procedures/delete.ts`.
- The client role cannot read `platform.tenant_operations`: the gate and the job runner need one function of `platform_api`. Migration 4534 (platform) is TWS9's spare number. No tenant migration is needed.
- No SQL joins the two databases: the deletion counts the tenant's `asked` refunds through `getTenantDb(tenantId, 'admin')`, as it counts `file_objects`.
- Staff code stays in the four staff packages; a staff member is `actor.staffId`, writes go through `commitChange`; a staff procedure that locks a tenant takes the tenant first (`tenant-lock.ts`).

## Step 1, TWS9F1S01: a closed workspace settles its payments

Build, Opus at high. Q45.913, Q45.914, Q45.918, Q45.920. Owns the function in 4534 with its grants, contract row and cases in K1; the value `settles` in `packages/jobs` (if chain F did not bring it); the four jobs; the gate in `events.ts`; `docs/ARCHITECTURE.md` ("A closed workspace and its deletion"), `docs/RUNBOOK.md`.

Tests, each red before the change:

1. `tenant-payments/closed.test.ts` "a refund asked for before the closing is sent after it": reserve, kill the sender, close, run the job: one refund at the stand-in, state `done`.
2. the same file, "a payment that arrives late in a closed workspace is stored", "a dispute …", "a returned refund …": state, event row and the purpose's handler once each.
3. "from the purge on an event writes nothing": an operation in `purge`, also one that failed there: 200, no row, no call to the provider.
4. "opened again, an older payment knows the dispute of the closing" (the price of TWS9).
5. `packages/jobs/test`: a closed workspace runs exactly the listed jobs; one of every other `account` value is skipped.

The two tests of TWS9 in `hook.test.ts` that hold today's rule ("of a closed workspace is ignored …" and "a closed workspace") are rewritten to the new rule by this step; the reviewer checks that nothing else in them was loosened.

An event that passed the gate just before the purge begins must neither stop the deletion nor leave a row behind. What to look at there goes by message from chain E's session to the builder (order 685), not into this file.

## Step 2, TWS9F1S02: the deletion waits for refunds, and staff can cancel one

Build, Opus at high. Q45.915, Q45.916, Q45.917, Q45.919. Needs step 1. Owns `lifecycle/delete.ts` (`check`, `objects`), the notice, the staff procedures `payments.refunds.open` (list: id, amount, currency, age, code; no person) and `payments.refunds.cancel` (with a fresh sign-in, a permission of its own and a reason), their contract in `api-contract-admin`, their screen in the staff app's page of a closed workspace, `docs/HUMAN_TODO.md` (the warning under 12.TWS9-1 goes) and `docs/BUILD_REPORT.md`.

Tests, each red before the change:

1. `lifecycle/delete.test.ts` "a deletion waits for a refund that is asked" and "goes on when it is done", for an automatic one and one asked for by staff.
2. "a refund asked for after `check` is seen before anything is removed".
3. "after 30 days staff are told once, and it still waits".
4. "a refund whose account is closed holds the deletion until it is cancelled".
5. `payments-cancel.test.ts` "the provider already has it: settled, not cancelled"; "cancelled while the job sends: the money that left is found and the state is `done`" (kill and race, 100 rounds); "of another tenant", "of an open workspace", "without a reason", "without the permission", "from a tenant's member": refused.
6. A tenant without payments: the deletion makes no further read than the one count.

## Step 3, TWS9F1S03: the money review

Fable at high effort, by an agent that saw neither the building nor this file's making (COORDINATION.md section 13, points 1 and 2: it moves money and touches permissions and isolation). It judges: every way by which money could go back twice or never; the cancel against a sending under way; whether any job but the listed ones now writes in a closed workspace; the function of 4534 (one tenant's state only, grants, `search_path`); the staff permission; the window before the purge; that a deletion can always end once every refund is settled or cancelled. Then K1, K2, `node tools/kpi/payments.mjs --only KWS20 --gate` and the lifecycle suites.

## KPI

KWS20 gets histories in which the workspace is closed, opened again or deleted between any two steps: 0 refunds asked for and lost, beside its five counts. It runs by its own command, not in the acceptance list (order 764).

## Not part of this

- `refundWhole` and `refundInChange` (part 56, D19): TSHO5. A refund they ask for is an ordinary `asked` row and is covered here.
- The deadlines and withdrawals of shop orders of a closed company: TWS10 names its own jobs with the same value.
- What a module does in its handlers when its workspace is closed: a handler runs, but a job it queues is skipped unless it is listed. `docs/HOWTO.md`, "Take a payment for a module", gets this sentence in step 1.
