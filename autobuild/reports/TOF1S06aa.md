STATUS: DONE

# TOF1S06aa · Offers with versions, in the database

The work of TOF1S06a is in the working copy, with the one line it lacked. I read the whole against the brief and found nothing more to repair, so the code of 4201 is the one TOF1S06a built.

## What this step added

- **The patch:** `git apply --check` exit 0, then applied without its two files under `autobuild/` (see Deviations). The other 20 of its 22 files are in `git status --porcelain -uall`.
- **`packages/server-admin/src/lifecycle/export.ts`:** `offer_taken_at` in `columns` of `tenant_billing`, after `trial_offer_id`. One line; no test changed for it.
- **`docs/DECISIONS.md`:** one new line for TOF1S06aa, and the record line of `tenancy.md` names `autobuild/reports/TOF1S06aa.review.md`.

## Runs, all on the final code

| Run | Result |
|---|---|
| A. The brief's command (`packages/db/test/{platform,contract,migrate}/`, `packages/server/test/signup/`, the two isolation files, `packages/server-admin/test/trials/`) | exit 0, 63 files, 3,316 tests |
| B. `pnpm test packages/server-admin/test/export-delete/ packages/server/test/export/ packages/server/test/isolation/settings-module.test.ts` | exit 0, 8 files, 78 tests |
| C. `ERP_SLOW_TESTS=1 pnpm test packages/db/test/platform/offer-versions.slow.test.ts packages/db/test/platform/billing-trial-signup.slow.test.ts` | exit 0, 2 files, 8 tests |
| D. `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| E. `node tools/checks/frozen.mjs` | exit 0, "54 frozen files match the manifest" |
| F. The first two checks of this step in `plan.json` | exit 0 each |

**Not run by me:** the six parts of `tof1-gate.mjs`; the brief leaves them to the gate. In TOF1S06a parts 1 to 3 and 6 passed before the date to shut was cleared by a trigger, part 5 passed after it, and part 4 had one failure. That failure, in `export-delete.test.ts`, is in run B and passes now.

## Done when

1. **Versions, by title:** holds (run A). `offer-versions.test.ts`: "a campaign / prospect / plan offer: a new visitor gets the offered version; a signup on the older one is set, marked and provisioned on it" and "a draft is given to nobody: not by its code, its address, its plan or its id".
2. **20 at once:** holds (run A). "20 without a card over two versions with room for 10", "20 with a card, who have paid", "paid and card-less together".
3. **`provision_tenant` without days:** holds (run A). "on an offer without an end: the workspace has the offer and no end, and its use is its own". The later body (4502) **did run**: all 50 tests of `offer-versions.test.ts` pass with it. No branch here holds that file, so it came from the copy TOF1S06a had fetched. It ran on a copy of the local test database, with an empty stand-in for `platform.site_domains`, a table of its own branch. The copy is dropped and the original is back.
4. **Repetition of one address:** holds (run A). The tests under "how often one address may have an offer".
5. **`tenant_take_offer` and `tenant_offer_kinds`:** hold (run A). Each refusal, one case per status of a subscription, two companies of one address at once, twice in a row, ten at once, and "beside billing_subscription_save" with each of the two first. Beyond the brief, `offer-versions.test.ts` and `offer-get.test.ts` also pass (63 tests each time) on a database copy with 5990 to 5996 of another branch, and again with `billing_state` changed by hand the way design 3.5 describes 5998. That change is our reading of the design, not the file itself.
6. **The migration on both databases, and `db:repair-5984`:** holds. On one with offers, uses and the 59xx files: run C, the repair included. On an empty one: **not repeated by me**; run A found the test database migrated already. TOF1S06a made those databases again from empty, and 4201 is unchanged since.
7. **Tests of today:** pass. Changed by TOF1S06a, with the sentence of the brief:
   - `billing-plans.test.ts`: `days` may be null ("`days` nullable"); `trial_uses` has an index on `tenant_id`, which the brief does not name and `tenant_take_offer` needs to find a company's uses.
   - `offer-get.test.ts` and the `offer_get` case of `isolation/platform-api.test.ts`: four more members ("adds `title`, `description`, `recordTypes`, and `next`").
8. **Documents:** hold. The rows of `tenancy.md`, the frozen record, the THREAT_MODEL row and the DECISIONS lines are there; run E.
9. **Every short command exits 0:** holds for runs D, E and F. The check of this report's own lines runs after it is written.

Whole run: owed until TOF1S07a

Deploy: run `pnpm db:migrate` before the new server. The migration is additive, and a server of before keeps working. While a release runs, a server of before does not take the family's lock before `provision_tenant`; the provisioning that `signup.status` and the payment events repeat covers a call that failed then. No offer has a second version before TOF1S06b.

## For the reviewer to judge

`tenant_take_offer` may be called by the client role, and a call that succeeds leads to a write of `tenant_overrides.shut_until` through the trigger `tenant_billing_offer_taken`. "TSET attack 3" reads the text of the functions that role may run, so it does not see this write. By what the code does: only `shut_until`, only to null, only of the company that took the offer, and no caller chooses the value. "of what staff gave a company only a date to shut before the new end goes, all else stays" holds that `setting_preset` and every other value stay.

## Deviations

- **Two files of the patch are not applied:** `autobuild/handoff/TOF1/second/early-landing.json` and `autobuild/handoff/TOF1/second/steps/TOF1S08c.md`. Rule 11 lets a builder write only its own report under `autobuild/`. They hold the coordinator's renaming of TOF1S06a to TOF1S06aa and no code. **For the orchestrator, if the renaming is wanted:** `git apply --include='autobuild/*' autobuild/failed/TOF1S06a.patch`. Without it the check in `early-landing.json` looks for a review of TOF1S06a, which will not exist.
- **The trigger takes the family's lock only when the offer has another version.** Staff's procedures of today lock the offer's row first; with one version they then wait for nobody. This differs from "the trigger takes the family's lock itself too"; the header of 4201 says it.
- **The migration is six files.** Unique indexes on a table that exists are built concurrently, which cannot run in a transaction.
- **`tenant_offer_kinds`:** `billing_state` answers an empty map, not null, for an offer with no limits. Such an offer counts as in force and its kinds hold: the narrower rule.
- **`tenant_take_offer` also answers `TENANT_NOT_FOUND`.**
- **`signup_set_offer` is not replaced:** its body of 0642 asks for an active version of any age, which is what is wanted.
- **`packages/db/src/schema/platform.ts` is unchanged:** it never described the tables of offers, nor the trial columns of `tenant_billing`.
- **`signup.ts` treats an offer without an end as no offer** until TOF1S09a, because its answers cannot say "no end" yet.

Existing code (rule 14): not searched; locks, offers and permissions are specific to this platform.

Skipped: none. Nothing needed an account or a key.

## Closing block

For S06b, S07a, S09a and S09b. The order of locks is the header of `packages/db/migrations/platform/4201_offers.sql`.

```ts
// platformApi()
offer_get(offerId): { plan, featuresOff, limits,
  title: Record<string, string> | null; description: Record<string, string> | null;
  recordTypes: string[] | null;            // null: all
  next: Record<string, string> | null } | null
trial_offer_resolve(planKey, code, email): { id; days: number | null; cardRequired } | null
tenant_offer_kinds(tenantId): string[] | null      // null: no offer in force, or all
tenant_take_offer(tenantId, versionId): { taken: boolean; planKey: string; offerId: string }
// refuses: TENANT_NOT_FOUND, HAS_SUBSCRIPTION, NOT_OPEN, NO_OFFER, OFFER_CHANGED, OFFER_NEEDS_CARD, ALREADY_USED
```

- **S06b:** call `platform.trial_offer_family_lock(family)` (granted to `erp_admin`) before the rows of a family. An insert that names a `family` gets its numbers from the trigger. Take `offered` off the old version before the new one gets it: one offered row per family is a unique index. The comment in `packages/server-admin/src/procedures/trials.ts` (line 209) still names the index `trial_offers_plan_active_key`; it is `trial_offers_plan_offered_key` now.
- **S07a:** `tenant_offer_kinds` is null for an offer without an end until `billing_state` answers that offer's limits (5998).
- **S09a:** remove the `EndingOffer` narrowing in `packages/server/src/procedures/signup.ts`.
- **S09b:** `tenant_take_offer` counts no people. Take `auth.seats:<tenant>` and count before the call.
- **Whoever adds a column to a table of `PLATFORM_TABLES`** has to name it in `packages/server-admin/src/lifecycle/export.ts`, so that file must not be protected in that step.
