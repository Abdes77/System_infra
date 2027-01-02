# TOF1S06b · Staff's offer procedures make versions, and a version never changes

Depends on: TOF1S06aa. Requirement Q42.113.

## Outcome

When staff change what an offer gives, a new version is made and offered; whoever was shown or holds the older one keeps exactly that. Staff can keep a draft, publish it, and offer an earlier version again. The database itself refuses to change what a version gives.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/server-admin/test/trials/ packages/server-admin/test/plans/ packages/server-admin/test/json-encoding.test.ts packages/db/test/platform/ packages/db/test/migrate/ packages/server/test/signup/ packages/server/test/billing-stage/ tools/seed/ apps/admin/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- `docs/design/part-42.md` 3.4, 4.5; `packages/db/migrations/platform/4201_offers.sql` (S06aa; its header is the order of locks, planned in S06aa's brief under "The order of locks"), and the drawing in S06aa's review
- `packages/server-admin/src/procedures/trials.ts` (whole); `packages/server-admin/src/row-version.ts`; `packages/api-contract-admin/src/contract.ts:1540-1630`
- `packages/server-admin/test/trials/{trials.test,support}.ts`, `packages/server-admin/test/plans/row-version.test.ts:328-480`
- `packages/db/src/repair-5984.ts`, `packages/db/migrations/platform/5984_trial_limits_repair.sql`; `tools/checks/contract.mjs:1-24`

## Owns

- `packages/db/migrations/platform/4202_offer_versions_fixed.sql` (new; a repair of 4201 that S06aa's review left open may go in here too)
- `packages/server-admin/src/procedures/trials.ts`, `packages/server-admin/src/tenant-lock.ts` (one sentence of its header, which points to the header of 4201), `packages/server-admin/src/row-version.ts` (offers), `packages/api-contract-admin/src/contract.ts` (`trials`), and where the admin router lists its procedures
- `packages/server-admin/test/trials/versions.test.ts` (new); `packages/db/test/platform/offer-fixed.test.ts` (new); the tests named under "Done when"
- `apps/admin/src/routes/trials/{page,offer-form}.tsx`, `queries.ts` **only** as far as they must compile and go on working (the new page is S08a); lines at the end of `docs/DECISIONS.md`

## Do not change

- What signups do (S06aa), the seed's content, `trials.extend`, the permissions of the procedures.

## Interfaces

- **The trigger of 4202.** For a row that is not a draft it refuses, whoever writes, a change of `scope`, `plan_key`, `code`, `email`, `family`, `days`, `card_required`, `features_off`, `limits`, `record_types`, `next_family`, `per_person`, `title`, `description`, `created_by`, and the way back to `draft`. Allowed: `status`, `offered`, `valid_until`, `max_uses`, `uses`; deleting a row; and **one** change of `limits`, because 5984 and `pnpm db:repair-5984` make it: the old value is a JSON string that holds the text of an object, and the new one equals the expression of 5984 for it (the limits against abuse, the object laid over them without the zeros of the keys 5984 names). Any other new value is refused, also the plain object. A draft can be changed freely until it is published; publishing changes nothing but its status.
- **`trials.offers.save`:**
  - no `id`: a new offer, `active` or `draft`, a family of its own
  - an `id` of a draft: the draft is changed; with `status: 'active'` it is stored as sent and then published
  - an `id` of a published version with **the same content**: `status`, `validUntil` and `maxUses` are written, over the family
  - with **other content** (days, card, features, limits, kinds, what follows, title, text, `perPerson`): a new version with a new id takes `offered` from the old one, in one transaction; the answer is the new version. `scope`, `code`, `email` and `planKey` are fixed once published: `immutable` at that field. Another code or plan is another offer.
  - `expectedVersion`: of the version that was read. If that one was changed, or is no longer the offered one, `stale`, as today.
  - content is compared by its meaning: the order of features, limits, kinds and languages makes no version
- **`trials.offers.reoffer({ id })`** (new, `plans.write`): an earlier version, still active, is the offered one again; nothing is written anew; for the offered one it changes nothing. `trials.offers.end` ends the family. `trials.offers.list` answers every version.
- **Fields of `TrialOffer`, all optional in the answer:** `family`, `offered`, `recordTypes`, `nextFamily`, `perPerson`, `title`, `description`; the status also `draft`. Input: the same but `family` and `offered`; `days` takes null.
- **`days` in an answer becomes optional and stays a whole number: absent means no end.** `tools/checks/contract.mjs` holds the contract to the exports of the last 30 days: a type that also says null fails there, an optional field does not. No export file and no baseline is touched.
- **Checked at a save:** kinds are well-formed keys, each once, at most 50; `nextFamily` is a family with a published version that is not this one and not ended; title at most 80 and text at most 600 characters a language; `days` null only without a card; no end is refused (`no_export`, at `days`) when the plan lacks `records.csv` or the offer leaves it out.
- **`not_yet`, for now:** a save or a publishing with `recordTypes` is refused at `recordTypes` until S07a, with `days` null at `days` until S09a. One line each, so that each step removes its own.
- **Two at once:** today `save` locks the offer row first and the plan and code afterwards. **These locks are moved:** save, publish, end and reoffer all take, as far as they need it, the plan row `for share`, `trial_offer_plan:<plan>`, `trial_offer_code:<code>`, the family, then the offer rows. What names the locks is read before without one and read again under them; `expectedVersion` is compared after the locks. A new offer has no family to wait for. The start values (`tools/seed/start-values.mjs`) keep taking `trial_offer_plan:` first.
- **Audit:** the staff log names the old and the new version and what differs.

## Done when

- `offer-fixed.test.ts`: as the owner of the table, every fixed column is refused and every free one allowed; a draft can change and, once published, cannot; with 4202 in place the real repair (the statements of 5984, and `pnpm db:repair-5984`) puts right a string, also one with zeros and one that lacks a limit against abuse, and any other change of `limits` is refused
- `versions.test.ts`: other content makes a version and moves `offered` in one transaction; the same content makes none; `reoffer`, `end`, draft, publish and `list` do what is said above
- an offer is changed between the terms, the start, the code and the workspace of a signup: the workspace is on the version that was shown, with its limits, and a visitor who starts later gets the new one
- two saves at once with the same `expectedVersion`: one new version, the other `stale`; a save and an `end` at once leave no active version of an ended offer; 20 rounds, also beside a signup and a provisioning on the same family, no error of the database
- each refusal above, and the two `not_yet`, has a case with path and code
- the tests that changed an offer in place now put in the row they want or save a version, and prove the same thing: `packages/server-admin/test/trials/trials.test.ts`, `packages/server-admin/test/json-encoding.test.ts`, `packages/server/test/signup/terms.test.ts`, `packages/db/test/platform/billing-plan-by-offer.test.ts`, `tools/seed/start-values.test.ts`; `packages/db/test/migrate/repair-5984.test.ts` and `packages/server/test/billing-stage/trial-old-form.test.ts` pass, unchanged if they can
- staff's page of today still lists, saves and ends an offer with one version (`apps/admin` tests)
- every short command of this step in `autobuild/plan.json` exits 0; the report `autobuild/reports/TOF1S06b.md` holds `Whole run: owed until TOF1S07a`, `Deploy:` (two migrations before the new code; whether the code of before still works on the new database, tried) and `## Closing block`

## For the reviewer

You did not see the work. **Draw the order of locks from the code** of save, publish, end and reoffer beside signing up, provisioning and a change of the plan, continue the drawing of S06aa's review, and look for a circle. Is there any statement, also one of a job or a repair, that changes what a version gives? Does an older admin page, open during the release, do harm when it saves? Can the family's numbers and its versions come apart? Is a weakened test among the adapted ones?

## Out of scope

- The new staff page (S08a), enforcing kinds and "no end" (S07a, S09a), figures per offer (TOF3).
