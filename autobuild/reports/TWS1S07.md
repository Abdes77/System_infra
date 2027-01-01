STATUS: DONE

TWS1S07 "The store: versions, the yes, pause, back, stop, previews". The work is in the working tree; nothing is committed.

Verify: exit 0 in 3702 s

(`.tmp/verify-TWS1S07.out`: `verify: ok in 3702.2 s`, `VERIFY EXIT 0`; 2300 test files passed, 34 skipped; 92082 tests passed, 63 skipped; 21:12 to 22:14 UTC. One full run, no red test, no code changed after it. For the first seconds of it a `node tools/db/prune-test-tenants.mjs --all` of mine ran beside it; it ended on its import, before it did anything.)

Before it: `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone three times (12 passed each), `vacuum analyze`. The database was new, so 0 test tenants before the run. Nothing was pruned after it: the tenants of the run are still there.

## Done when

1. `pnpm test packages/server/test/sites/store.test.ts`: 23 passed. Every function with its codes, audit rows and events; `createSite` without `SITES_DOMAIN` (missing and unfit); the three examples saved, read back and hashed again to the same hash; ten sites at once make three and leave no address of the other seven; the problems of `checkSite` passed on; eight saves at once are numbered 1 to 8.
2. `pnpm test packages/server/test/sites/yes.test.ts`: 17 passed. No check set; a version saved before the check and found bad at the yes; flagged, cleared, flagged again; another `rev`; another hash; actors with a `staffId` and without a `userId`; back from a flagged live version leaves no previous one; the yes against withdraw, pause, stop and back, 50 rounds each. What is online is judged by `online()` in `store-support.ts`, which reads the rows as the migrator and hashes the stored document again.
3. `pnpm test packages/server/test/sites/preview.test.ts packages/server/test/sites/clean-job.test.ts packages/server/test/sites/register.test.ts`: passed (item 2 and these together: `Test Files 4 passed (4)`, `Tests 32 passed (32)`).
4. The isolation, job, limit, workflow and registry files of the brief together with all of `packages/server/test/sites`: `Test Files 28 passed (28)`, `Tests 481 passed (481)`. The first run of `isolation/jobs.test.ts` was red on my new entry for `sites.clean`, which deleted B's and C's planted addresses itself; I corrected the entry.
5. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: `verify: ok` each. `docs/DECISIONS.md` has the three lines of the brief and six more.

Planted faults, each taken out again, and the tests that went red:

| Fault | Red |
| --- | --- |
| no lock on the site's row | yes against pause, stop and back; eight saves at once |
| no lock on the tenant's sites | ten at once |
| the yes not judged again after the look | 4 cases of yes.test.ts |
| back keeps a flagged version as the previous one | that case |
| address never given back / always given back | the two `createSite` cases / the lost-answer case |
| the job takes its versions without locking them | the case with a decision at that moment |

Yes against withdraw stayed green without the site lock of the store: there the triggers of 4502 and 4504 hold by themselves. An eighth fault (storing the document that was handed in) was not planted: the text to replace was not found.

## What was built

- `packages/server/src/sites/store.ts`, `preview.ts`, `stand-in.ts` (new); `jobs.ts` (`sites.clean`), `register.ts` (`SITES_RISK_CHECK`, key `look`), `index.ts`.
- `packages/config/src/site-limits.ts` (new) and its export; `apps/admin/src/views/tenants/plan.tsx` lists `sites.max` with its default; `.env.example`: `SITES_RISK_CHECK`.
- Tests: `store.test.ts`, `yes.test.ts`, `preview.test.ts`, `clean-job.test.ts`, `store-support.ts` (new) in `packages/server/test/sites`; cases added to `register.test.ts`, `isolation/sites.test.ts` and `isolation-jobs/sites.ts`.

## Used:

- `checkSite`, `canonicalSite`, `isCleanText`, `EXAMPLE_SITES` of `@erp/site`; `commitChange`, `writeEvent`, `ValidationError`, `ForbiddenError` of `@erp/db`; `NotFoundError` of `@erp/records`; `claimSiteSubdomain`, `releaseSiteSubdomain`, `siteImageIds`; `newPortalToken`, `isPortalToken`, `portalTokenHash`; `defineJob`, `defineSchedule`; `refusalApplies`.
- Platform code only, so no search (rule 14); no new package, no copied file.

## Deviations:

- `createSite` has the limits and `saveVersion` the tenant's features as a fourth argument: the brief's inputs name neither place for the features.
- Not there, or another site's or tenant's: `NotFoundError`. Wrong form, and the problems of `checkSite`: `ValidationError`, whose `issues` are the problems unchanged. The brief names no `SiteStoreError` code for these.
- A look that fails while a version is **saved** refuses the save too (`site_check_missing`); the brief says it of a failing check without naming the place.
- A yes to the version that is live already keeps the previous pointer instead of taking the old live approval, which has the same content.
- `makePreview` also refuses a stopped site. `previewUrl({ freeHost }, token)` is `http` with the port on a `localhost` name, else `https`.
- `sites.clean` gives back free addresses only: an own domain needs a site first, and `domain-recheck` ends those.
- `packages/server/test/sites/store-support.ts` and the cases in `register.test.ts` are not listed under "Owns".
- `autobuild/state.json` was already modified when the step began; I did not touch it.

## Known limits

- `sites.clean` releases addresses before the change that records them: a run killed in between leaves no audit row for them.

## Skipped:

None. No live check belongs to this step.

## Screens owed

This step builds none. Owed with the procedures of S09: making and renaming a site, the versions with yes, feedback and withdrawal, the private link, pause, resume and back.

## For the chain session:

- **S09**: `saveVersion` throws `ValidationError`; put `doc` before the paths of its issues. `previewUrl` needs the free address (`site_domain_list`, kind `subdomain`). `pauseSite`, `resumeSite`, `goBack`, `withdrawApproval` do not ask who acts; only `approveVersion` does, and `stopSite` asks for a `staffId`. `goBack` on a paused site puts it online.
- **TWS6**: a yes with purpose `test` is **not** looked at again, as the brief says. A version saved before a check was set can so be agreed to for a test without any look; the picker must not show one to visitors before that is settled.
- **TWS12**: `setRiskCheck` goes into `register.ts`. Codes match `^[a-z][a-z0-9_]{0,63}$`; any other answer counts as a failed look, and more than 50 are cut. `flagVersion` writes its event itself, the caller's change its audit row. There is no function yet for clearing a flag or ending a stop; both need `getTenantDb(id, 'admin')`.
- **S08b**: `SITES_RISK_CHECK=stand-in` for the local stack; `passEveryLook()` sets the same in a test or a measurement and throws in production.
- `pnpm exec tsx` starts `tools/db/prune-test-tenants.mjs`; plain `node` fails on its import.
- Nothing to report against TWS7 or TWS18.
