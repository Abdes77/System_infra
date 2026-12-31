# TUI08: independent reading of the merge with main (cac8f2eb6, d9cac0750, 24f904b22)

Verdict: SHIP, on three conditions: commit 2779f5272 and the repairs below are both in, and
`packages/server-admin/test/tenants/reopen.test.ts` is green. As the branch stood at 35945d86d: NOT.

The reopen file has 6 red tests, all in "tenants.reopen and tenants.delete". Main's deletion replaced
this track's, so `removal_started_at` is written by nobody. That part is being rebuilt and was left out
of this reading, but `pnpm verify` is red until it is done.

## Found and repaired

1. High (a red verify). `packages/db/test/migrate/repair-5984.test.ts` still made its old rows through
   the driver's double encoding, which main ended. It failed 6 tests. Commit 2779f5272 repairs its two
   sister files and not this one. The rows are now stored with `to_jsonb($n::text)`; what the tests
   assert is unchanged.
2. High (a red verify). `apps/admin/test/staff-change.test.tsx`, main's proof of `sameSession`: the
   merged plan page also needs `tenants.read` and asks `staff.me` before it sends. The test gives it both,
   and is red again when the check on `/plans` is taken out.
3. Medium. A payment that nobody heard of (`attachPaid`): the workspace is still found, then deleted
   while Stripe is asked. `billing_unattached_open` writes nothing about a tenant that is gone, and the
   organization is gone too, so the event was recorded as done without an alert. It opens
   `billing_unmatched` now. Two tests in `deleted-workspace.test.ts`, seen red.
4. Medium. A payment that went to somebody else (`subscriptionChanged`): a subscription whose metadata
   names a deleted workspace or signup, and whose Stripe customer belongs to another workspace, became
   that one's subscription at `customer.subscription.updated`. Main has the same fallback. Only staff can
   make such a shared customer at Stripe. A subscription that names its buyer is now that buyer's or
   nobody's; one that staff made by hand still goes by its customer. Test seen red.
5. Low. `sameSession` was missing where this track also stores a plan's answer (`plan-form.tsx`,
   `plan-limits.tsx`). Added, with two tests seen red.
6. Low. Isolation: `platform.alerts` (`subject_id`) and `platform.signup_checkouts` (`signup_id`) hold
   B's id under names the catalog check does not know, and the client role writes both since 5980 and
   5981. Both have an entry in `readFingerprint` now, and `fingerprint` fails without one. Test seen red.
   `billing_subscription_marks` and `billing_event_failures` hold Stripe ids only: no entry needed.
7. Text only. Comments in `plans.ts` and `trials.ts` of the staff API said the driver encodes once more;
   `docs/ARCHITECTURE.md` said that `billing_state` reads both forms.

Commit 2779f5272 judged: right. I had found the same fault and made the same change on my own; my copy
is taken out again. Raw limits are what the contract of `billing_state` says, `applyTrial` is their only
reader, and its test covers an old row without the guards.

## Looked at and sound

- `lockTenant`: `trials.extend`, `overrides.*` and `settingPresets.assign` take the tenant first. Plans and
  offers lock no tenant. The triggers of 5985 take billing, then overrides, like the staff side.
- `closedBy`: only with `audit.read`; the name of a removed staff member is null; one query on
  `platform.staff_audit` and one on `staff."user"`, no tenant schema.
- `ownSignup`: the id is matched against a strict pattern before the database is asked, so 404 and never 500.
- A page paid after the deletion: one alert per session, also when a second event comes.
- Alert rules: 8, main's and this track's, none twice. `$n::text::jsonb` and `db:repair-5984` do no harm.

## Listed, not repaired

- `billing_subscription_save` locks the subscription and then the tenant (to follow the plan); the
  deletion locks them the other way round. At the same moment one of the two can end with a deadlock
  error. By reading only, not reproduced. Same kind as K4-F5.
- The alert text of `billing_unmatched` does not say that `other_reference` without a signup is most
  likely a deleted workspace. `docs/RUNBOOK.md` says it.
- An invoice event without a row of its own still finds its workspace by the customer (as on main), so
  with a shared customer it could start or stop the wrong clock.
- A tenant deleted while `cancelDuplicate` runs: from reading, its trace may stay `not_cancelled_yet`,
  which nobody can close by hand.

## Run (own database, one worker, dropped again)

With 2779f5272's five files in the tree: 83 files of billing, signup, billing-stage, db/platform and the
staff API, 1271 passed and the 6 of `reopen.test.ts` red; the staff fleet, gate, deletion and repair
files, 246 passed; isolation (platform functions, billing, whole), 804 passed; all of `apps/admin/test`, 635 passed;
typecheck of db, server, server-admin and admin; `node tools/checks/run.mjs`, exit 0; biome on the
changed files. Not run: `pnpm verify`, the browser suites, the slow tests.

No frozen contract file was changed. `docs/DECISIONS.md` was left alone because the newest commit appends
to it: a line is owed for items 1 and 2 (tests corrected), 4 and 6.
