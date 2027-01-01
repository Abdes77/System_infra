STATUS: DONE

Merge: e2a192e53f, main b7b7de539b (TUI05, TUI08, TSI1, TIP1, TVSP2) into ed78edd1d1 (S08d closed, hand-over written).

Commits after it, all pushed:
- f6cfbebd33: `settings.module.list` says nothing of a setting only staff know of
- ce681d6a1a: the schedule `sites.clean` is accounted for (main's new check)
- 3226c9129b: the limit `sites.max` has a name and its default on the staff pages
- ca0d412b5a: two new tests of the gate
- 47d1fd33b5: RUNBOOK and DECISIONS
- a1b79750e0: one row of BUILD_REPORT
- de9c961476: the staff page names our module "Websites"
- b32a55f9cb: the test-count baseline

There is no `Verify:` line: the full `pnpm verify` was not run.

## Look at these first

1. **The customer was told of our staff setting; repaired.** TUI08's list named the module `sites` with 1 setting. List and `get` now ask one function (`shownTo` in `packages/server/src/procedures/settings.ts`): a staff-only setting is not counted, a module of nothing else is not named, `shell.modules.locked` stays. The new test stands beside TUI08's; without the repair three cases are red (the new one and two of TUI08's).
2. **I changed one of TUI08's tests with it:** "names every module of the registry in its order" compared the list with the whole registry. It now leaves out modules that hold staff-only settings alone. Everything else in it is as it was.
3. **One test was red twice and is not repaired:** `packages/server/test/billing/ended-debt.test.ts`, "goes the whole way", in both runs of the group that has all of `test/billing` in it (no mail, line 177). Alone it was green 4 of 4, and once with the billing folders only. It is main's and known: it shares one cursor with `advance-notices.test.ts` (`autobuild/archive/TAS5/reports/TAS5S18.md`, "Test fault 1"). **It can turn the next full verify red.** The file is main's byte for byte.
4. **No new migration was needed** (see below).

## TUI08's staff page and our setting

The page `/setting-presets` shows it by itself: name, help, the built-in value "Online until access is shut", "Set" and "Remove". I drew the page once with the real declarations in a scratch test (not kept); the drawer with the three choices was not opened. Only the module's title was missing (it said `sites`); main's `catalog.test.ts` was red for it, so `shell:moduleSettings.modules.sites` has a title and a line now. They stand in the customer's catalogue but are shown to no customer, and say nothing of payment. No screen was built.

RUNBOOK said "There is no page yet" and gave a console command; it now names the page.

## Migrations and what "closed" means

- **By script over all migrations:** no function, view or trigger is defined by both sides. The last word on `provision_tenant` is still our 4502 (region and website check, read in `erp_dev`), on `domain_request` and `portal_domain_request` our 4500. Main's 598x and 440x define functions of their own; `tenant_runtime` and `billing_state` are not replaced.
- `erp_dev` was migrated in place (13 files, so 4400 to 4402 ran late), `erp_test` was dropped and built from nothing: both hold the same 297 functions, by a hash of their text.
- **5989** only reads `billing_state`; closed means what it did.
- **Reopening (new):** staff can open a closed workspace again. The gate reads the status each 20 s, so the website is back with what its stage and the staff's choice say. New test, for a paying, a restricted and a shut company.
- **5985 (new):** a shut date staff gave ends with its debt. New test: the next debt has its own days, and the website is not shut at once.

## What was run

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | done |
| `verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, on b32a55f9cb |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs --extras` | exit 0 each, on b32a55f9cb |
| `node .tmp/prot.mjs` | `missing now: none` for all 21 steps; four times "touched protected: none" |
| `ab.mjs validate`, `status` | valid; TWS1, paused, 13/21 |
| `page-data-settings.test.tsx`, alone, first | 66 passed |
| `packages/db/test` | 5,289 passed |
| `packages/` config, api-contract/test, settings-registry, i18n, automations | 3,274 passed |
| `packages/server/test/sites` (with the door) | 575 passed |
| `packages/server/test/` isolation, isolation-jobs | 4,896 passed |
| `packages/server/test/` tenant-payments, settings-module, billing, billing-stage, procedures/settings-module, automations, assistant, shell | first run 2 failed of 3,608 (the catalogue, repaired, and point 3); second run 1 failed (point 3), 3,607 passed |
| `packages/server-admin/test/` export-delete, settings-presets, lifecycle, restore, tenants | 817 passed |
| `apps/admin`, `apps/client/test/module-settings*` | 955 passed, twice |
| `tools` (with `tools/checks`) | 5,296 passed; `tools/test` again after the baseline: 282 |
| more: `packages/server/test/` procedures, regions, jobs, domains; `packages/ui`, `packages/ads-wire-google` | 5,116 passed |

The rows db, packages, sites, isolation, server-admin and tools ran on a1b79750e0's code without the title of de9c961476; after it the i18n tests, the server group and the apps ran again. No `--project` was given.

Not run: the full `pnpm verify`, every browser suite (`test:e2e`, `test:a11y`, `test:pwa`), every `kpi:` command, `*.slow.test.ts` and `*.replica.test.ts`, and the test files of the packages not named above.

## The conflict files

25. Main's lines first, ours last, where nothing else is said.

- `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours byte for byte; so are `steps/TWS1*` and `reports/TWS1*`. `FINDINGS.md`: both (`FABLE_OWED.md` git joined).
- `docs/ARCHITECTURE.md`, `DECISIONS.md`, `RUNBOOK.md`: both.
- `feature-keys.ts`, `features.ts`, `contract.test.ts`: main's two `automations.*` keys, then our three `sites.*`. `config/src/index.ts`: both, sorted.
- `schema/tenant.ts`, `tenant-tables.ts`, `client-role.extras.json`, `tenant-rows.ts`: both.
- `tenant-tables.test.ts`: counted again: 65 restore, 81 keep (76 without feed and payments), two counters, ten transient, seven guard.
- `en.json`: both. `ar-XB.json` and `docs/SETTINGS.md` are written by their commands; `contract:record` had nothing to record.
- `testing.ts`, `billing/support.ts`: one comment each, joined.
- `isolation/world.ts`: main's whole, with our website name of a tenant; `readFingerprint` is main's plus `platform.site_domains`.
- `settings-module.test.ts`: both heads and imports.
- `apps/admin/src/views/tenants/plan.tsx`: main's, with `sites.max` in its list.
- Count baseline: main's with our entries, and those of the 1,099 files run here put in by script. Now 150,724 tests, 89 skipped.

`packages/site`, `sites/door` and `packages/server/src/images` equal main. Under `tools/checks` the only difference is still our line of merge 4 in `assistant-actions.mjs`.

## Lines of main that are gone (order 250)

By script for all 47 files both sides changed (without our four run files). No line is lost; these were replaced:
- `platform-api.ts` (31): pool and ping code that S03b replaced, as in merge 4.
- `procedures/settings.ts` (20): `viewOf` of S08d (12) and the list (8).
- `tenant-tables.test.ts` (4), `contract.test.ts` (1), `client-functions.test.ts` (2): sums and titles.
- `docs/ARCHITECTURE.md` (2), `HOWTO.md` (1), `HUMAN_TODO.md` (3): our own later wording of `defineSetting`, of the payments' seam and of items 12.TWS1-1 and 12.TWS1-2 (S08c, S08d, merge 4).
- `settings-module.test.ts` (3), `plan.tsx` (1): imports. `testing.ts`, `billing/support.ts` (1 each): the comments. `client-role.extras.json`, `en.json`, `ar-XB.json` (1 each): a comma. `contract-frozen.json` (1): our hash of `tenancy.md`.
- Count baseline: titles that count or name our keys. The other titles that differ there are of files that are main's byte for byte (cases moved between two files, new names).

Files only main had changed and that differ now: `limit-names.ts`, `plans.test.tsx`, `tenant-plan.test.tsx`, `contract/settings.ts` (a comment), `exceptions.json`, `BUILD_REPORT.md` (an added row). In `tenant-plan.test.tsx` the exact list of limits has `sites.max` too, which the tab always lists.

## New rules, and how our code meets them

- **Every schedule is accounted for** (`automations-registered`): `sites.clean` stands in `automations/exceptions.json` as housekeeping. `sites.forget` has no schedule.
- **Neutral words** (`neutral-words`): no word of one industry in code or catalogue; ours has none.
- **Every settings module has a title and a line** (`catalog.test.ts`): done.
- **Limits have names on the staff pages:** done for `sites.max`.
- **Export columns, restore versions, job accounts, assistant rules, fresh modules, feature keys:** no new demand on our code; their tests and checks are green. `assistant-actions` counts a row for all 342 procedures.
- `report.mjs --extras` was red on main itself: `suites.json` says the browser suite passed (30 December), the first row of BUILD_REPORT said "fail". I added a row with main's reading above it. We ran no browser suite.

## What the briefs say that is no longer true

- **All:** `billing/ended-debt.test.ts` belongs to the list "red now and then and not yours" (point 3). Tests use all CPUs but one here now, not half, so "about 65 minutes" for a full verify has to be measured again.
- **S08b:** no new secret in `.env.example`. The bundle check's "nothing of `billing/`" still holds for `allowance.ts` by its imports; it reads `@erp/config` now (not built or measured).
- **S09:** nothing about the procedures. Texts pass `neutral-words`.
- **S10:** `minPassed` of `test:e2e` is **237**, so "237 to 238". The last recorded run passed in 2,105.7 s of 2,400, so about 294 s were free. That run was before TUI08 joined, which brings browser tests of its own: measure first. The sums 15,849 and 12,594 are unchanged.
- **S11a, S11b:** nothing else.
- **S12:** two more things to attack: a customer who looks for the staff's setting through `settings.module.list`, and a workspace opened again. Tenant migrations 3811 to 3814 are still not in main; `sites.core` stays off.
- **S13a:** `test:a11y` asks for 59 now.
- **S13b:** the RUNBOOK section on companies that do not pay is up to date; add to it, do not write it again. `Deploy:` stays platform 4500 to 4502 and tenant 4502 to 4508; 4400 to 4402 and 5980 to 5989 are main's.

## Independent review

- **Owed for f6cfbebd33** (what a customer may learn): `shownTo`, its two callers, and the change in TUI08's test. Small; S08b's reviewer can take it.
- Nothing else of tenant isolation, sign-in or permissions was written. The joined lists of tenant tables, client-role rights and the isolation world are worth a look in the track's one isolation review.

Deviations: `erp_dev` was migrated in place, as in merge 5. The rest is said above.

Skipped: none.
