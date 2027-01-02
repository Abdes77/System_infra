STATUS: DONE

# TOF1S06b · Staff's offer procedures make versions, and a version never changes

What a customer gains: whoever was shown an offer, or holds it, keeps exactly that, whatever staff change afterwards. Staff change an offer as before; a change is a new version for whoever comes next.

## What this step added

- **Migration `platform/4202_offer_versions_fixed.sql`:** a trigger that refuses a change of what a published version gives (`OFFER_VERSION_FIXED`, 23514, the column as detail), and lets the one repair of 5984 through.
- **`trials.offers.save`, `end`, `list` and the new `reoffer`** in `packages/server-admin/src/procedures/trials.ts`, with the order of locks of the header of 4201: plan, `trial_offer_plan:`, `trial_offer_code:`, family, rows.
- **The contract:** the fields of a version, `draft`, `days` left out where there is no end, `reoffer`.
- **Staff's page:** shows each offer by its offered version, replaces the older one after a save, and finds the newest version after `stale`.

Existing code: none was searched for (rule 14): offers, versions and locks are this platform's own. Used from the repository: `sameValue`, `storedMap`, `withTrialGuards`, `platform.trial_offer_family_lock`.

## Runs, all on the final code

| Command | Result |
|---|---|
| the step's own set (`packages/server-admin/test/{trials,plans}/`, `json-encoding`, `packages/db/test/{platform,migrate}/`, `packages/server/test/{signup,billing-stage}/`, `tools/seed/`, `apps/admin/`) | exit 0, 140 files, 3188 tests passed |
| `pnpm test` of `versions.test.ts`, `offer-fixed.test.ts`, `packages/api-contract-admin`, `gate.test.ts`, `no-record-data.test.ts` | 221 passed |
| `node tools/checks/frozen.mjs` | `frozen ok: 54 frozen files match the manifest` |
| `node tools/verify.mjs --only typecheck` / `--only lint` / `--only check` | exit 0 / 0 / 0 |

The six parts of `tof1-gate.mjs` and a whole `pnpm verify` were not run here, as the brief says; they are the gate's.

## Done when

1. **`offer-fixed.test.ts`:** 16 tests, passed. As the owner of the table: each fixed column refused, each free one allowed; a draft changes and, once published, does not; the statement of 5984 and `pnpm db:repair-5984` put right a string, one with zeros and one that lacks a limit against abuse; any other change of `limits` is refused.
2. **`versions.test.ts`:** passed. Other content makes a version that takes `offered`, and the row before is compared column by column: only `offered` differs. Each part of the content makes one. The same content makes none, in any order. Draft, publish, `reoffer`, `end`, `list` and the staff log have their cases.
3. **An offer changed during a signup:** "between the terms, the start, the code and the workspace: it is on the version that was shown". Through the real signup procedures, with Stripe's stand-in: changed after the terms, the start is refused with `terms_changed` and the new terms are shown (as before this step); changed after the start, and again between the code and the workspace, the workspace is on the version that was started, with its limits and its 21 days; whoever comes later is shown the newest.
4. **At once:** three tests of 20 rounds, each beside a signup that is marked and two that are provisioned on the same family: two saves (one 200, one `stale`), a save and an `end` (no active version left), a save with `reoffer` and a change of the plan. No error of the database; `uses` is equal over the family after every round.
5. **Each refusal, and both `not_yet`:** "what a save refuses" and the case of `reoffer`, each with path and code, and with the rows compared before and after a refused save.
6. **The tests that changed an offer in place:** see the next section. `terms.test.ts`, `repair-5984.test.ts` and `trial-old-form.test.ts` pass unchanged.
7. **Staff's page with one version:** the tests in `apps/admin/test/trials*.test.tsx` pass and none was changed; two were added (a saved version takes the place of the one before; `stale` finds a colleague's new version).
8. **The short commands of the plan:** the table above. The check of this file's lines runs after it is written.

## Tests that changed, and the sentence of the specification

"Staff change an offer: A new version. Whoever is on the old one keeps it" (design 4.5), and the brief's "`scope`, `code`, `email` and `planKey` are fixed once published".

- `packages/server-admin/test/trials/trials.test.ts`, `packages/server-admin/test/json-encoding.test.ts`, `packages/server-admin/test/plans/row-version.test.ts`: a save with other content is expected to answer a new version. A trial on the version before is now proved to keep its limits; before, it was proved to get the new ones.
- `packages/db/test/platform/billing-plan-by-offer.test.ts`: an offer of another plan and one for another address are rows of their own.
- `tools/seed/start-values.test.ts`: staff's change is a version. The first test also names the columns of 4201, which it did not know: it compares a whole row and failed without them.
- `packages/db/test/platform/offer-versions.test.ts` (S06aa's): the checks of the columns are tried on a draft; "draft" is a draft of its own instead of a published row set back; more for one person is a version.
- `packages/db/test/platform/limits-text.test.ts`: its rows are drafts. It runs the statements of 0646, which on a real database run long before 4202.
- `packages/api-contract-admin/test/contract.test.ts`, `packages/server-admin/test/gate/gate.test.ts`, `packages/server-admin/test/overrides/no-record-data.test.ts`: list `trials.offers.reoffer`.

Whole run: owed until TOF1S07a

Deploy: run `pnpm db:migrate` before the new server: two migrations of offers go first, 4201 (S06aa, with its index files) and 4202. Tried: the server code of before this step on the database with 4202. Listing, making and ending an offer and saving one without other content work. **A save that changes what an offer gives answers an error (500) and writes nothing** until the new server is there; 15 of the 67 tests of that day failed, all for this reason. So do not change offers between the migration and the release. While both servers run, a save on each of one offer may wait for each other, because the old one locks in another order; the database then ends one and staff save again. This last point is read from the code, not tried. A staff page that was open during the release reads `stale` at its first save, then the newest values.

## Deviations

- Files outside "Owns", each small: `packages/server-admin/src/procedures/plans.ts` (`LANGUAGE_TAG` is exported), `packages/i18n/locales/en.json` and `ar-XB.json` (the word for a draft; the text of `immutable`), and the tests above that the brief does not name.
- The start does not go through on terms that changed since they were shown; it asks the visitor to look again. That is the behaviour of TOF1S01, kept.
- `reoffer` and `end` take no lock on the plan or the code: the version offered now has the same ones, and both are fixed.
- The choices on codes, free codes of ended offers, and `stale` before `immutable` are in `docs/DECISIONS.md`.
- `docs/RUNBOOK.md` ("Make a trial offer") does not describe versions yet; the brief does not name it. What it says stays true.

Skipped: none. Nothing needed an account or a key.

## Closing block

```ts
// staff API
trials.offers.save({ id?, expectedVersion?, scope, code?, email?, planKey, days: number | null, cardRequired,
  featuresOff?, limits?, maxUses?, validUntil?, status?: 'draft' | 'active' | 'ended',
  recordTypes?, nextFamily?, perPerson?, title?, description? }): TrialOffer   // maybe with a new id
trials.offers.reoffer({ id }): TrialOffer
trials.offers.end({ id }): TrialOffer            // ends the family
trials.offers.list({ scope?, status?, planKey? }): { offers: TrialOffer[] }   // every version
// TrialOffer: days absent = no end; family, offered, recordTypes, nextFamily, perPerson, title, description
```

- **Left out of a save:** an edit keeps `recordTypes`, `nextFamily`, `perPerson`, `title` and `description`. `maxUses` and `validUntil` left out are removed, as before.
- **S07a:** remove the line with `recordTypes` and `not_yet` in `contentIssues` (`packages/server-admin/src/procedures/trials.ts`), the remark at `recordTypes` in the contract, and turn its cases in `versions.test.ts` round.
- **S09a:** the same for the line with `days` and its remark; `no_export` stays.
- **S08a:** `offersQuery` (`apps/admin/src/routes/trials/queries.ts`) hides versions that are not offered: lift that filter. `sameOffer` says whether two rows are one offer. The form sends none of the new fields yet, and has no texts for their codes: `no_export`, `not_yet`, `not_active`, `duplicate`, `too_many`, `invalid_key`, `too_long`, `invalid_language`, `unknown_offer` should be checked against the catalog.
- **Any test or job that writes offers:** a published row cannot be changed in what it gives. Insert the row wanted, or a version: take `offered` off the old one first, then insert with its `family`.
- **For the reviewer:** save locks plan (share), plan key, code key, family, rows in id order; `reoffer` and `end` begin at the family. What is decided is read under these locks; the family alone is read before, and no row changes it.
