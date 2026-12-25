# T06Dmerge1: independent review of the merge of main d4c2ca2bc into T06D

Reviewer: an independent Claude that did not see the work. Reviewed: HEAD dc1806446 (parents 80b5eeb71 and d4c2ca2bc,
base 869ea4c4d). 25 December 2026.

Verdict: the merge is sound. Nothing of main is lost, nothing of T06D is lost, and no procedure gets past a check it had
in main. One medium point found and repaired (the runbook, with a test); the rest is low and stays open.

Verify: not needed, the order of this review leaves the full `pnpm verify` and the browser suites to the track session, which runs them on this tree

**Product code changed by this review: none.** No migration, no frozen file. Changed: `docs/RUNBOOK.md` (added lines),
`docs/DECISIONS.md` (one line at its end), the new test `packages/server/test/billing/meter-runbook.test.ts`; the
measurement wrote its row in `docs/KPI_LOG.md` and its reading in `autobuild/kpi.json`.

## Findings

| No. | Severity | What | State |
| --- | --- | --- | --- |
| 1 | medium | An older platform database put into service and the meter: two of main's three ways did not send the operator to the repair | repaired |
| R1 | low | area: the cron list (the meter's slice beside main's newer entries); owner: chain E, with the keeper | open |
| R2 | low | area: tests of `trials.extend` (one case no longer proves what its step added it for); owner: chain E | open |
| R3 | low | area: the meter job on a database older than Stripe (the runbook of finding 1 is the only guard); owner: chain E | open |

**1, medium, repaired.** `platform.meter_reports` holds what was reported to Stripe. A database older than Stripe makes the
job send an event under an identifier Stripe has already taken, with another value: Stripe drops it for at least a day
(the use it should have carried is lost) and may count it later (use reported before is billed twice). T06D's runbook
said so for "Restore a backup or a point in time" only. Main has two more ways to the same state: "Switch to the standby
(lost region)", new in main since the base (part 31), whose switch redeploys with cron running, and "Come back at
another host from the nightly copy". Neither named the meter. Repair: each of the two sections has the paragraph the
restore has (cron off before the step that points the applications at the database, then "After a restore of the
platform database"), point (i) says why, and the repair's head names all three ways. The test
`packages/server/test/billing/meter-runbook.test.ts` (5 cases) fails without the lines: 4 of 5 red on the runbook of HEAD.
The switch itself (part 31's tool) is not changed.

R1, R2, R3: number, area, severity and owner only, as the repository is public. Their steps are in the final message of
this review.

Recorded before and confirmed, not new: T06D-F9 (the AI use of job paths and of support sessions counts as the tenant's;
`ai.converse` now refuses a support session in main, `ai.ask` and `aiBuilder.propose` do not), T06D-O5 (deletion of a
tenant that is not closed beside a change of it: local tools only, as the builder wrote).

## What I checked, and how

**Lost lines.** For each of the 39 files both sides changed I merged base, T06D and main again by machine and compared
with HEAD: 15 equal; 24 differ, all files with a conflict but one. Of those, every code and test file read: each holds
main's text plus exactly T06D's change (per file, T06D's own diff before the merge and after it are the same lines). No
line of main's tests, checks or verify tooling is removed (`git diff d4c2ca2bc HEAD` removes none there). Dropped on
purpose and right: `kpi:meter` and the two lowered limits in `tools/accept/suites.json`.

**`packages/server/src/middleware/rpc.ts`.** `authorizeProcedure` is main's, in main's order (switched-off sign-in, front
door, buckets, kind of host, session, membership, state and stage, feature, access, grant, quota). The one difference is
`billedBeyond` in the context of the one `quotaRefusal` call, the last check. It lifts only `ai.tokens_month`, only at
the limit, only for state `active` with `ai.overage` = 1 and a subscription the job can report for; a failing read
throws (500), it never opens. A support session and a member are the same there, as in main. API keys
(`api-keys/stage.ts`) hand in no rule: refused at the limit as in main, and no public procedure has that quota (a test
fails when one gets it).

**`packages/server/src/intake/ai-map.ts`.** `admit` hands the rule in; a throw inside it (state, quota, the subscription
read, a time limit) ends in `notAsked`: the model is not asked, so the swallowed failure closes, it does not open.
Shown by taking the rule out: the paying case goes red.

**Every other caller of the quota in main.** `ai/actions.ts`, `portal/data.ts`, `import-schedules/fire.ts`,
`procedures/csv.ts` (`records.count`), `kept-files/storage.ts`, `jobs/webhooks-deliver.ts`: none asks `ai.tokens_month`.
Who asks the model without the monthly question (`workflows`, `inbox`, `knowledge`, `ads-text`): the builder's table is
right.

**`packages/db/src/contract.ts`, `platform-api.ts`.** Both lists of error codes whole; T06D's six methods and types as
before the merge.

**Isolation.** `client-functions.test.ts`: both lists; the six meter functions pinned with their rows, the trigger function
among those no role may call; `bigint` in every type map, so `meter_claim` and `meter_reported` are really called.
`platform-api.test.ts`: `meter_due` in `ACROSS_TENANTS` with its own case; no entry without a swapped id. `world.ts`:
`platform.meter_reports` is in the fingerprint; `whole.ts` has no exemption for it. The two cases the builder changed:
right. Main's world leaves AI use of today on A and B; the cases write the day's use with `set`, so the earlier use
(rightly free) was subtracted from what they set. Setting it to 0 inside the rolled-back transaction hides nothing: the
expected amounts are unchanged.

**`lifecycle/delete.ts`, `tenant-lock.ts`, `cron.ts`.** `deleteTenant` is main's plus one delete, after the subscription,
the billing row and the overrides and before the tenant's row; no trigger of 0670 fires on a delete of `platform.tenants`,
and for a closed tenant none takes the meter's lock. Taken out, four cases go red (the tick's among them). Cron: the
meter directly after `billingAdvanceJob()`, main's two entries after it, the rates fetch last.

**Migration 0670 against main since 869ea4c4d.** Read: main's 19 new platform migrations, and every statement in main's
new or changed code that writes `platform.tenants`, `plans`, `tenant_overrides`, `tenant_billing` or `auth.subscription`.
Main replaced none of `billing_state`, `tenant_runtime`, `usage_add`, `tenant_set_plan`, `auth_subscription_save`,
`provision_tenant`, `billing_advance`. Its new triggers on `platform.tenants` (3002) act before an insert and on
`database_id`. No new writer changes a column the triggers look at; no code reopens a closed tenant; main added no new
allowance, plan history or state that decides about billing (its new fair-use keys are not billed). Experiments,
advertising and record moves lock the tenant's row only and never the meter's lock. Standby: the copy's worker does not
fire the triggers, the table has a primary key and is copied; what a disaster switch does to the amounts is finding 1.
Restore of one tenant: `keep`. Locks: every staff writer of the override row takes the tenant first (main), then the
row, then the meter; no writer holds the meter's lock and then waits for a row another writer of that tenant holds.

**Tests.** Honest: taking out the rule in `admit` and the delete of the meter rows turned 5 cases red; both were put
back. The builder's claim about `trials.test.ts` is true (R2).

**Rule 7.** No file copied from elsewhere; `THIRD_PARTY.md` unchanged against main.

## What ran (all on this tree)

| Command | Result |
| --- | --- |
| `pnpm test` on `packages/server/test/limits`, `billing`, `intake`, `packages/db/test/platform/billing-meter.test.ts`, `packages/server-admin/test/trials`, `export-delete`, `overrides` | exit 0, 87 files, 2,749 tests |
| `pnpm test` on the portal bundle tests, seven isolation files, `money/fx-fetch`, `cron`, the two database contract files, `packages/server-admin/test/lifecycle`, `restore`, `audit-usage`, fair-use, `tools/accept/test`, `tools/kpi/test/meter.test.ts`, `tools/stripe-mock/test` | exit 0, 48 files, 2,315 tests |
| `pnpm test` on all of `packages/server/test/isolation`, `packages/db/test/platform`, `security`, `contract`, `packages/server/test/ai`, `billing-stage`, `tools/db`, `tools/seed` | exit 0, 166 files, 7,696 tests |
| `pnpm test packages/server/test/billing/meter-runbook.test.ts` | exit 0, 5 tests; on the runbook of HEAD 4 failed |
| `pnpm kpi:meter --gate` | exit 0, `{"off":0,"twice":0,"stray":0}`, 68.6 s |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, on the final tree | exit 0 each |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 54 frozen files |

## Not checked

The full `pnpm verify`, the browser suites and `pnpm test:a11y` (the track session's); K1 and K4; the slow tests
(`ERP_SLOW_TESTS`), `tools/standby/test` and the standby rehearsal; live Stripe; a restore or a switch on a hosted
database. The three `--fault` runs of `kpi:meter` were not repeated. The lock order was judged by reading and by the
builder's tests, not by a search over all interleavings.

## Frozen files with a merge record line of T06D in `docs/DECISIONS.md`

- `docs/contracts/tenancy.md`: merge of 89127c18… (T06D) and 8582b69c… (main), now 1cb971b5…. Against main it adds exactly
  the six rows of the meter in section 3; against T06D it holds main's changes. Verdict: right.
- `packages/db/test/contract/platform-api.test.ts`: merge of 1fe290ff… (T06D) and fe8fca61… (main), now a044a8b9…. Both
  lists of functions (the six of the meter, main's four of the experiments), `meter_reports` in `TABLES` and `OWN`.
  Nothing weakened. Verdict: right.

No frozen file was changed by this review.
