VERDICT: FIX

No code, migration, test, catalog or contract text has to change: on those the merge is right. Two things in `autobuild/` (findings 1 and 2) are open before it can land.

- Merge commit read: c0cf88c7d70e1bbb36ee31aae1868bfc3726b0f4 ("rehearsal: main with 389")
- First parent (TWS12): 406d36dd799aaac1ad93c4a517a56cd0f91080c6
- Second parent (pull request 389): 3483ea314a5f89ab504f87bc4af6274f77fb2f18
- Merge base (one only): e7a127663dabe93a085a3cba1b9049470ebe1a45

Read only: no suite, typecheck, lint, build, server or database was run. What only running can show stands in the list of tests.

## What was read

- All 16 files both sides changed since the base. By script, every added and removed line of each side was looked for in the merged file: `.env.example`, `autobuild/FINDINGS.md`, `autobuild/kpi.json`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `docs/contracts/tenancy.md`, `packages/api-contract-admin/src/contract.ts`, `packages/i18n/locales/ar-XB.json`, `packages/i18n/locales/en.json`, `packages/server-admin/src/fleet/locales/en.json`, `packages/server-admin/src/lifecycle/delete.ts`, `packages/server-admin/test/lifecycle/alert-rules.test.ts`, `tools/contract-frozen.json`. Nothing is lost or doubled. The only differences are the intended ones: the count 49, the manifest's hash and two record lines.
- Every file that one side alone changed (254 of ours, 216 of theirs): the merged blob is that side's blob, without exception.
- Platform migrations 4565 to 4568, 6002 and 6005; 389's diff of the lifecycle, the overrides, `subscription-end.ts`, apps/admin and apps/client; ours of the alert rules, `fleet/tick.ts`, `audit.ts`, `restore/outside.ts` and `tenant-access.ts`; `domain-release.ts` and `lifecycle/names.ts`.
- Checks that only read: `migrations`, `frozen`, `e2e-gate` (also `--reviewed`), `env-example`, `runbook`, `report`, `claude-md`, `db-access`, `region-sweeps`, `staff-jobs`, `log-tables`, `record-tables`, `job-account`, `personal-tables`, `notify-only`, `egress-only`, `design-colors`, `neutral-words`, `no-crm-code`, `logical-css`, `layout`, `auth-imports`, `no-eval`, `url-can-parse`: ok. `frozen --reviewed` is red: finding 1. Not run, for the worktree has no node_modules: `contract`, `feature-keys`, `imports`, `blocks-first`, `settings-docs`, `experiments-imports`, `literal-text`, `site-script`, `public-api`, `quota-sites`, `json-types`.

## What holds

- **49 rules is right.** Counted in the sources: `FLEET_RULES` 33 (25 in 389, and 8 `SITES_*`), `LIFECYCLE_RULES` 16 (15 in ours, and `DELETION_SUBSCRIPTION_RULE`). `defaultFleetParts()` runs exactly these two lists. `packages/server-admin/test/fleet/alert-rules.test.ts` says 33, right too.
- **Migrations.** No object is made or replaced by both sides. Ours creates three tables and six functions; 6002 replaces `platform.subscription_end` and `platform.billing_notices_take`, 6005 `platform_api.tenant_settles`, `platform_api.settling_tenants` and `platform.billing_deletion_begun`. Neither side reads what the other creates, so the order does not matter, also where 6002 and 6005 are applied before 4565 to 4568.
- **Deletion.** `deleteTenant` removes `site_states`, `site_measures` and `site_reports` before the row of the tenant. 389's `endLeft`, `noteLine` and `cancelSubscriptions: false` stand whole in the same file and touch none of it.
- **Lists by name.** 389 adds no table, function, procedure, route, permission or feature key, so the lists ours extended need nothing more; its one new rule is in both lists that name it.
- **Locales.** No key twice; `en` and `ar-XB` of packages/i18n have the same keys.
- **Readings.** `autobuild/kpi.json`: K1 to K4 and KWS4 to KWS6 are 389's, KWS23 is ours; no reading was changed by both.
- **Nothing of main is gone.** No file of HEAD^2 is missing. `autobuild/archive/TWS1` equals HEAD^2; `autobuild/plan.json`, `SPEC.md`, `PLAN_REVIEW.md`, `state.json` and `autobuild/handoff/TWS12` equal HEAD^1.

## The merged contract

- docs/contracts/tenancy.md: correct. 389's rows (`tenant_settles`, `workspace_end`, `billing_notices_claim`, five new `billing_end_wish*` rows) and ours (section 1.7, the sentence at the top of section 3, six new rows) are all there, once each, and none contradicts another. The rows of 6002 and 6005 say what the migrations do, and so do ours for 4565 to 4568. Its hash f30abf3f… is the manifest's.
- The line of 807e68b9… turned from a merge line into a change line (docs/DECISIONS.md:22874): correct and truthful. 389's line 22729 already names 0b4fbc74… as a merge parent, and a hash may be one once. Commit 406d36dd79 did join d89e6d4e… and 0b4fbc74…, and its only change to our file is main's two rows `hostname_release_begin` and `hostname_release_end`, so "no clause of its own" is true. T11A did the same (lines 4215 and 4306). The new merge line (22875) names the hashes that the two parents hold.

## Findings

1. **High for landing, no fault of the text. docs/DECISIONS.md:22874.** The change line names `autobuild/reports/TWS12S14b.review.md`, which does not exist, so `node tools/checks/frozen.mjs --reviewed`, asked on every pull request into `main`, exits red. A merge line needed no review; the change line does. Repair: S14b's review report has to exist and contain the full path `docs/contracts/tenancy.md`. Its brief (`autobuild/steps/TWS12S14b.md`) does not tell the reviewer so: say it there or in the prompt.
2. **Low. autobuild/handoff/TWS1/run/ (5 files).** Left over from ours, and not in HEAD^2. Its README says it is deleted once `autobuild/archive/TWS1/` is in `main`, and HANDOVER.md ("The merge of `main`", point 4) has the command; here the archive is in. `SPEC.md` and `PLAN_REVIEW.md` stand twice, `plan.json` and `state.json` are an older state beside the archive's. Repair: `git rm -r autobuild/handoff/TWS1/run` in the merge commit.
3. **Medium. docs/RUNBOOK.md:6878 and 6887.** TWS1's closing says of stopping one website "no button yet (track TWS12 builds it)", and that there is no staff page for the switch. With this merge both exist (`staff.sites.stop`, `staff.sites.switch`). Who follows it at night takes all websites of a company off in place of one. Repair: both lines name the staff page; the direct SQL stays as the last resort.
4. **Low. Other sentences this merge makes untrue.** docs/ARCHITECTURE.md:19140 ("no function yet clears a flag or ends a stop"); docs/HUMAN_TODO.md:1720 ("no website can go online before the look at suspicious websites exists (TWS12)", given as a reason that still stands); docs/THREAT_MODEL.md:2519 ("is not built here. Until it is, no website goes online"), right above the section that describes the look. Repair for 3 and 4: in S14b or S16. S16's brief limits HUMAN_TODO.md to two other items and leaves TWS1's section of ARCHITECTURE.md alone, so these lines need to be named to it, or nobody corrects them.
5. **Nit, older than the merge. packages/server-admin/test/lifecycle/alert-rules.test.ts:472.** The comment says "these fifteen rules"; the list has sixteen. The number that is tested is right.

Known and not of this merge:
- What happens to the main domain when its company is deleted (`packages/server/src/domain-release.ts`) is unchanged by both sides and is point 8 of S14b.
- `docs/acceptance/suites.json` comes from 389 with `test:e2e` as `fail`, timed out after 2,400 s with 0 passed.
- This commit is a rehearsal. If `main` holds another `docs/contracts/tenancy.md` at the real merge, line 22875 and the manifest have to be made anew.

## Tests to run on the merged code

`pnpm verify`, and by path:

- packages/server-admin/test/lifecycle
- packages/server-admin/test/fleet
- packages/server-admin/test/export-delete/export-delete.test.ts
- packages/server-admin/test/restore
- packages/server-admin/test/sites
- packages/server-admin/test/tenants
- packages/server-admin/test/overrides
- packages/server-admin/test/coverage.test.ts
- packages/server-admin/test/gate
- packages/server-admin/test/staff-roles
- packages/server-admin/test/tenant-access
- packages/api-contract-admin/test
- packages/db/test
- packages/server/test/isolation
- packages/server/test/sites
- packages/server/test/billing
- packages/i18n/test
- apps/admin/test
- apps/client/test/next-path.test.ts
- apps/client/test/after-sign-in.test.tsx
- apps/client/test/shared-sign-in.test.tsx
- tools/checks/test
- tools/seed/platform.test.ts
- Browser (`pnpm test:e2e`): e2e/a11y/tenant-ended.spec.ts, the rehearsal/e2e/a11y/staff-care.spec.ts, the rehearsal/e2e/sites.spec.ts
- `node tools/checks/frozen.mjs --reviewed`, once S14b's review is written
