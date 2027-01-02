# TOF1S06aa · Offers with versions, in the database

Depends on: nothing of this plan (the first half is in this branch). Requirement Q42.113, the database part.

## Start here: the work exists, do not build it again

It takes the place of TOF1S06a, which was built and passed all but one test: that test rightly asks for a line in a file the plan had closed.

1. If `packages/db/migrations/platform/4201_offers.sql` is in the working copy already, this is a later attempt: the patch is in, go to point 2. Otherwise `git apply --check autobuild/failed/TOF1S06a.patch`, then `git apply autobuild/failed/TOF1S06a.patch`. This is the one place where a command, not Edit or Write, puts source files in. If it does not apply, or is missing, change nothing and report `STATUS: BLOCKED` with git's words.
2. Check that it is complete: `git apply --numstat` of the patch against `git status --porcelain -uall`.
3. **The patch never holds `docs/DECISIONS.md` or reports:** the lines of TOF1S06a are in the working copy already. Do not write them twice. Where such a line names `autobuild/reports/TOF1S06a.review.md`, it names `autobuild/reports/TOF1S06aa.review.md` from now on. `TOF1S06a` in comments and other documents stays. `autobuild/reports/TOF1S06a.md` is history: read it, do not change it.
4. New: in `packages/server-admin/src/lifecycle/export.ts`, name `offer_taken_at` in `columns` of `tenant_billing`, after `trial_offer_id` (it is a date of the customer's own company, beside `trial_ends_at`, which the archive holds). Only that line of that file changes. No test changes for it.
5. New: one line at the end of `docs/DECISIONS.md`, TOF1S06aa (1 January 2027): the archive of a company holds `offer_taken_at`; and the date to shut is cleared by a trigger on `tenant_billing`, as in 5985, with what that means for the client role's functions.
6. Your own runs are those named below, and `pnpm test packages/server-admin/test/export-delete/ packages/server/test/export/ packages/server/test/isolation/settings-module.test.ts`. Then hold the whole against the rest of this brief as a reader would, and repair what is missing. Your report is a new one and is complete: later steps read its closing block, not the old one's.

## Outcome

`platform.trial_offers` can hold more than one version of one offer. A new visitor gets the version that is offered; a signup that was shown an older one finishes on it. Uses are counted over all versions of an offer. The table can say "no end", kinds of record, what follows, a title and a text, and `draft`. Nothing a customer or staff sees changes yet: every offer of today is one family with one version.

## Where it stands today

- `trial_offers` (0640): `days` not null, 1 to 90; status `active` or `ended`; the code unique in the whole table; one active `plan` offer per plan.
- `trial_offer_resolve` and `signup_set_offer` are defined in 0642 only, `signup_mark_trial` in 0643 only, on every branch. `offer_get` is this track's (4200).
- `provision_tenant` (newest body in 3111; another branch carries a later one, 4502) locks **one** offer row `for update` for an offer with a card and adds 1 to its `uses`. It never reads `max_uses`: a signup that was paid always gets its workspace. `plan_by_offer` and `signup_plan_by_offer` (5986) read `uses`, `max_uses` and `valid_until` of one row and run after a 42xx file on a new database. None of the three is replaced here, so the numbers are kept equal over a family **by a trigger**, not by the callers. A trigger alone gives no order of locks, because `provision_tenant` holds its row before the trigger runs: a lock per family is taken before it, by a statement of its own ("The order of locks").

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/db/test/platform/ packages/db/test/contract/ packages/db/test/migrate/ packages/server/test/signup/ packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/trials/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 3.4, 3.6, 4.1, 4.5; `docs/design/part-42-review.md` S4 and note 4; the closing block of `autobuild/reports/TOF1S01a.md`
- `packages/db/migrations/platform/`: `0640*`, `0642_billing_offers.sql`, `0643_billing_trial_signup.sql`, `3111_provision_tenant_region.sql:80-150`, `4200_offer_get.sql`, `5984_trial_limits_repair.sql`, `5986*`
- `packages/db/src/contract.ts:374-400, 580-625`; `packages/db/src/platform-api.ts:715-775`; `packages/db/src/schema/platform.ts`
- `docs/HOWTO.md:1067-1100` (a definer function), `:449-480` (a frozen contract); `docs/contracts/tenancy.md:79-82`
- `packages/db/migrations/platform/5981_billing_signup_once.sql:215-310` (`billing_subscription_save`), `0670_billing_meter.sql:240-360` (the triggers and their lock), `2002_portal_domains.sql:60-80`; `packages/server-admin/src/tenant-lock.ts:1-35`; `packages/server-admin/src/procedures/trials.ts:325-385` (`trials.extend`)
- `packages/db/test/platform/{billing-offers,billing-trial-signup,billing-trial-signup.slow,billing-plan-by-offer,offer-get}.test.ts`

## Owns

- `packages/server-admin/src/lifecycle/export.ts`, one line
- `packages/db/migrations/platform/4201_offers.sql` (new); `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`
- `packages/db/test/platform/offer-versions.test.ts` (new), and an `offer-versions.slow.test.ts` if the runs at once are long; `packages/db/test/client-role.extras.json`
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/{client-functions,platform-api}.test.ts` (the new functions); `packages/server/src/procedures/signup.ts` only where a type now says `days: number | null`
- `docs/contracts/tenancy.md` (rows 80 to 82), `tools/contract-frozen.json` by `pnpm contract:record`, a row of `docs/THREAT_MODEL.md`, lines at the end of `docs/DECISIONS.md`

## Do not change

- Any function a 59xx file defines, `provision_tenant`, `billing_state`; the staff procedures (S06b); the seed; the API contracts.

## The order of locks

**This is the one place where the plan says it; S06b and S09b name it.** It becomes the header of `4201_offers.sql`, and once that file is there, the header is the place. A transaction takes only what it needs of this list, from the top down, and never something above what it holds.

1. the row of `platform.signups`, `for update` (as `signup_mark_trial`, `signup_set_offer` and `provision_tenant` do first today)
2. `platform.hostname:<hostname>` (2002, 3111)
3. `auth.seats:<tenant>` (`packages/server/src/auth/seats.ts`)
4. `auth.subscription:attach:<tenant>` (0645, 5980, 5981)
5. the row of `platform.tenants`, `for no key update`; staff: `lockTenant`
6. the rows of `auth.subscription` (only payments lock them)
7. the row of `platform.tenant_billing`, then that of `platform.tenant_overrides`, `for update`
8. the row of `platform.plans`: `for share` by staff's procedures, `for key share` by who gives a company the plan
9. `trial_offer_plan:<plan>`, then `trial_offer_code:<code>`
10. **the family:** `pg_advisory_xact_lock(hashtextextended('platform.trial_offers:family:' || <family>, 0))`, one family in a transaction
11. the rows of `platform.trial_offers` of that family, in the order of their ids
12. `platform.trial_uses:email:<hash>`, then `platform.trial_uses:ip:<hash>` (0643); then the counts and the row of `trial_uses`
13. last, `tenants.plan_key` and `tenant_billing.trial_ends_at` are written: their triggers take the one lock of the token meter (0670), after which nothing is waited for

Who takes what: `signup_mark_trial` 1, 10, 11, 12. Provisioning 1, 2, 10 by `offer_family_lock`, then `provision_tenant` itself. `tenant_take_offer` 4, 5, 7, 8, 10 to 13, and S09b's caller 3 before it. Staff's save, publish, end and reoffer 8 to 11. The start values 9. A payment 4 to 8, 13.

Out of this order today, and harmless as long as the reason holds:
- `provision_tenant`, which is not replaced: the foreign key of the new company takes 8 after 10. Nobody who holds a plan `for update` waits for anything but the meter.
- the same: the meter may be taken (13) before the use is written (11). Those rows are free by then, since whoever writes them holds 10.
- a payment takes 8 before 6 and 7: the same reason as the first.
- the deletion of a company takes its signup rows after 5. They are `provisioned`, and whoever finds a signup so waits for nothing more.

If the code you find disagrees with a line of this list, keep the aim, no circle, and say in the report what you changed.

## Interfaces

`4201_offers.sql` is additive, uses no table or function of 59xx, and runs on a new and on an existing database (both orders, design 3.6).

- **Columns of `trial_offers`:** `days` nullable (null only when `card_required` is false; else 1 to 90); `record_types text[]` (null: all; never an empty list; keys, no CRM word); `family uuid not null`; `offered boolean not null default true`; `next_family uuid`; `per_person smallint not null default 1` (at least 1); `title jsonb`, `description jsonb` (language maps or null); status also `draft`. `trial_uses.no_end boolean not null default false`. `tenant_billing.offer_taken_at timestamptz`.
- **`family` is the row's own id when an insert names none** (a trigger before insert), so every insert of today keeps working.
- **Unique among rows that are `active` and `offered`:** the code; the plan of a `plan` offer. At most one offered row per family. The table-wide uniqueness of the code goes.
- **Equal over a family, by a trigger:** `uses`, `max_uses`, `valid_until`, and the status `ended`. A new version starts with the family's numbers. A use counted by any function of today on one version is on every version when that transaction ends. Two uses at once on two versions are both counted and neither caller gets an error of the database. The trigger takes the family's lock itself too; for whoever holds it already that waits for nothing.
- **`offer_family_lock(signup uuid, hostname text) returns void`:** locks the signup row, then the hostname as `provision_tenant` does, then the family of the signup's offer. Without a signup or an offer it takes no family; for a signup that is `provisioned` it returns after the row. **`platformApi().provision_tenant` calls it first, as a statement of its own, in one read-committed transaction with `provision_tenant`** (today it is a single statement without a transaction; `handoff_staff_allowed` in the same file is the pattern), and tells errors as today. All tests go through `platformApi().provision_tenant`, not the bare SQL function. `signup_mark_trial` takes the family between the signup row and the offer row.
- **`trial_offer_resolve`:** as today, among `offered` rows; `days` may be null. **`signup_set_offer`:** also takes an older version that is still `active`; never a draft. **`signup_mark_trial`:** with an end as today. Without an end it writes `no_end`, and asks for fewer open workspaces of this address on this family than `per_person` instead of "once for ever"; a use whose workspace is not made yet counts as open, one of a closed workspace does not. The limit per network address holds for both. The prospect rule stays.
- **`offer_get`** (same signature) answers an `active` version, offered or not, and adds `title`, `description`, `recordTypes` (the keys, null: all), and `next` (the title of the offered version of `next_family`, only while that one is active; else null). Never a draft, a code, an address, a count or who made it. `signup.terms` declares these members as optional already; that it passes them on is S09a's work.
- **`tenant_offer_kinds(tenant uuid) returns text[]`:** the record types of the offer in force, null when there is none or it has all. "In force" is what `platform_api.billing_state` says when it is asked: an offer whose limits it answers. It must be right for the body of today and after 5990 and 5998, so it derives nothing itself: it asks `billing_state` and looks at the offer only where that answers the offer's limits. If `billing_state` cannot tell (an offer with empty limits), say in the report which rule you took; it must be the narrower one.
- **`tenant_take_offer(tenant uuid, version uuid)`:** one transaction, its locks in the order above; the subscription is read in a statement of its own after 4 and 5, so a payment that was just written is seen. It refuses by name, the first that fits, and then nothing is written:
  - `HAS_SUBSCRIPTION`: the company ever had one, by the rule of `v_ever_subscribed` in `billing_state` (any status but `incomplete`, `incomplete_expired`, `paused`)
  - `NOT_OPEN`, unless the company's row is `active` and `billing_state` answers one of three: `trialing`; `restricted` by the end of a trial, with no clock of a debt; `active` while the present offer needs no card and has no days. A paid signup whose subscription has not arrived yet is none of them
  - asked again for the version it is on: answers as done and changes nothing
  - `NO_OFFER`: the present offer names none that follows, or no row of `trial_uses` names this company
  - `OFFER_CHANGED`: the version is not the offered, active one of the family that `next_family` of the present offer names, is out of time or used up
  - `OFFER_NEEDS_CARD`
  - `ALREADY_USED`: the address of the company's newest row of `trial_uses` (its `email_hash` is all the function has and needs) has as many other companies on such an offer as `signup_mark_trial` allows: `per_person` open ones without an end, or one use ever with an end. This company is not counted, but an offer with days is taken by one company once
- **What it writes:** the row of `trial_uses` with that hash, the tenant and `no_end`, the use; the offer and `offer_taken_at`; a date to shut that staff gave and that is not after the new end is cleared, as `trials.extend` does; last the plan, and the trial's end: null, or counted from now when the version has days. It counts no users (S09b does that under their lock) and says so in its header. Answer: `{ taken: boolean, planKey, offerId }`.
- The three new functions: `security definer`, `set search_path = pg_catalog, platform, pg_temp`, revoked from public, granted by name to `erp_client` and `erp_admin`; the caller names the tenant, so each gets its verdict in `client-functions.test.ts` and its isolation input.
- No trigger that refuses changes of a version yet: S06b adds it with the procedure that then needs it.

## Done when

- `offer-versions.test.ts` proves by title: a new visitor gets the offered version; a signup on the older one is set, marked and provisioned on it; a draft is given to nobody by code, address, plan or id
- 20 signups at once over two versions of one family with room for 10, no caller seeing an error of the database: without a card exactly 10 get it and both rows say 10; with a card all 20, who have paid, get their workspace, both rows say 20, and `signup_set_offer` refuses the next signup; in a mixture every paid one is served and those without a card only while there is room
- `provision_tenant` on an offer without days leaves the workspace without an end; the test also runs the later body if `git show` of its branch is at hand, and the report says whether it did
- a second workspace of one address on an offer without an end is refused at `per_person` 1, allowed at 2, and allowed again when the first is closed; an address that had a trial with an end can take one without, and the other way round
- `tenant_take_offer`: each refusal, one case per status of a subscription, two companies of one address, twice in a row, twice at once; beside `billing_subscription_save` itself, each of the two first once: the paid plan stands every time; `tenant_offer_kinds`: during a trial, after it, with a paid plan, with no offer
- the migration runs on an empty database and on one with offers, uses and the 59xx files of this branch; `pnpm db:repair-5984` and its tests are as before
- every test of today in the paths above passes unchanged, or the report names the one changed and why
- the rows of `tenancy.md`, the frozen record, the THREAT_MODEL row and the DECISIONS lines are there, and `node tools/checks/frozen.mjs` exits 0
- every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S06aa.md` holds `Whole run: owed until TOF1S07a`, `Deploy:` (it says that a server of before does not take the family's lock while a release runs, and that the provisioning which `signup.status` and the payment events repeat covers a call that failed then) and `## Closing block`

## For the reviewer

You did not see the work. **Draw the whole order of locks from the code**, not from the header: for each of signing up, provisioning, taking an offer, a payment event, `trials.extend`, a staff change of a plan and the deletion of a company, what it holds when it waits. Look for a circle, and compare the drawing with "The order of locks" and with the header of 4201; put it into the review for the reviewers of S06b, S09b and S10. Then: can the numbers of a family come apart? Can a company that pays lose its plan here? And judge the trigger that clears the date to shut (attempt 2 of TOF1S06a moved the write there after `isolation/settings-module.test.ts`, "TSET attack 3", was red): does what that test protects still hold, by what the functions can do and not only by their text? If not, repair it.

## Out of scope

- Making versions, drafts and publishing (S06b), enforcing kinds (S07a), an offer without an end in the app (S09a), `billing.takeOffer` (S09b).
