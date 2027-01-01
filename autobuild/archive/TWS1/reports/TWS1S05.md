STATUS: DONE

TWS1S05, The seams: outcomes, visitor, pick, loaders, register. Later tracks can record what a visit led to, say who the visitor is, choose a version and fill a part without touching a file of this track. `apps/client` and the job runner load the same set from `register.ts`. `apps/site` does not exist yet, so nobody may say it is covered; S08b adds its line.

Verify: exit 0 in 2853.8 s

One full `pnpm verify` (`.tmp/verify-TWS1S05.out`, started 13:11 UTC, `VERIFY EXIT 0`): `Test Files 1861 passed | 27 skipped`, `Tests 76370 passed | 50 skipped`. No source, test or document was changed after it began; only this report was written. No test was red by chance. Before it, `erp_test` was dropped and rebuilt and `apps/client/test/page-data-settings.test.tsx` passed alone (12 tests).

## Done when

The files below were run together before the full verify (`Test Files 22 passed`, `Tests 240 passed`) and passed again inside it.

1. `packages/server/test/sites/outcomes.test.ts`: 13 passed. Every `kind` with every `via`; one source eight times at once gives one row and one event of each kind; two forms of one lead give two rows; each change and each no-change with its events; no event or audit row holds an address, a name, a visitor or an amount; an error names the field, never the value.
2. `visitor.test.ts` 13 and `seams.test.ts` 5 passed. The defaults; 50 rounds of a full withdrawal and 50 of a withdrawal of advertising only, each at the same moment as two outcomes are written; both waits shown one at a time (the withdrawal waits for the writer, the writer for the withdrawal); a second key refused; a failing line leaves everything as it was; the order of the keys. After a withdrawal of advertising only, the visitor id stays on the row, as the spec says.
3. `register.test.ts`: 2 passed. Two child processes print the same keys (`consent:outcomes`, `erase:outcomes`); a made-up third process that lacks one is found; a folder `apps/site` the list does not name is red.
4. `jobs/registry` 6, `record-jobs` 28 in 6 files, `files/seams` 2, `isolation/part-03` 12, `workflows/integrate` 3, `workflows/triggers` 9, `packages/db/test/tenant/seams` 5, `portal/containment` 15: all passed, none of these files changed.
5. `isolation/sites.test.ts` 8 and `isolation/jobs.test.ts` 58 passed. A and B hold outcomes with the very same site, visitor, source, record and lead ids: the withdrawal, the erasure and the job for A leave B's rows as they were. A cannot change B's outcome or record one for B's site.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The two `docs/DECISIONS.md` lines of the brief and seven more are at its end. The `Verify:` line is above.

Faults put in one at a time and taken out again; a test was red for each: `registerSites()` missing in `app.ts`; missing in `jobs/index.ts`; the stand-in without its lock; no comparison before a change is written; no lock on the outcome's row in `changeSiteOutcome`. A sixth, the withdrawal without its filter by visitor, was red too, but the changed statement was no longer valid SQL, so it does not show that the filter itself is tested; the case "clears every outcome of this visitor of this site, and no other" is what covers it.

## What was built

- `packages/server/src/sites/`: `outcomes.ts`, `visitor.ts`, `pick.ts`, `loaders.ts`, `erase.ts`, `register.ts`, `jobs.ts` (`sites.forget`), `testing.ts` (`fakeVisitors`), `keyed.ts`; exports in `index.ts`.
- `registerSites()` is called in `createApp` and in `registerServerJobs()`, which also calls `registerSitesJobs()`.
- Tests: the four new files with `test/sites/seams-support.ts`, `test/isolation-jobs/sites.ts`, additions to `test/isolation/sites.test.ts`.

## For the reviewer

- `consentTakenBack` and `eraseSitePerson` throw when their list is empty, so a process that forgot `registerSites()` cannot look as if it had cleared everything.
- `visitorNow` applies two rules after whatever check is set: nothing is `granted` without a visitor, and only a granted trace keeps its whole landing address.
- `cutLanding` keeps every `utm_*` value as the spec says. A tenant who writes a person's address into a `utm_` value of a link would have it stored on the outcome (never in an event or audit row).
- `fakeVisitors` keeps visitors in memory. If the database fails at the commit itself, after the list ran, the memory is put back a moment after the lock is released. This concerns tests only.
- `sites.forget` ends as `skipped` for a tenant without the feature `core`, as every job under `core` does.

Deviations:
- `keyed.ts` is a file the brief does not name: the three lists (loaders, consent, erasure) share it instead of having the same code three times.
- `SiteSectionRef` is used in `SiteLoader.load` where other tracks' specs write `SiteSection`; the spec block of this track types neither. The other names are the spec's, word for word.
- `visitorOf`, `visitorNow` and `pickVersion` are the functions callers use; `pickVersion` is a name of this step, as the spec names only the setter.
- `register.test.ts` is stricter than asked: any new folder under `apps/` must be in its list or in the short list of apps without websites (`admin`, `portal`).

Skipped: none.

UI deferred: nothing; this step has no screen and leaves none owed.

Used: `writeEvent` and `commitChange` of `@erp/db`, `newId`, `defineJob` and `onEvent` of `@erp/jobs`, `refusalApplies` of `domain.ts`, the platform's own `URL` and `URLSearchParams` for the landing address. No package was added and none was searched for: this is glue of the platform. Nothing was copied.

For the chain session:
- **T12I and TWS3**: the lines of `eraseSitePerson` run in the order of their keys, and `outcomes` empties `visitor_id` and the lead's ids. A line that finds its visitors or its orders through `tenant.site_outcomes` needs a key that sorts before `outcomes`, or must look them up another way. The same holds for TWS3's withdrawal, which already reads the leads before it calls `consentTakenBack` (Q45.309).
- **TWS10**: Q45.1010 says `eraseSitePerson` "answers kept by law until". The signature of this brief returns nothing; TWS10 has to say it another way or change the type for everybody.
- **TWS3**: set the reader and the check together in `register.ts`; `siteSeamKeys()` names `visitor` only when both are set. `visitorNow` cuts the landing address again unless the trace is `granted` with a visitor.
- **TWS8, TWS2, TWS10, TWS17**: import `fakeVisitors` by its path `packages/server/src/sites/testing.ts`, in tests only. Its reader takes the visitor from the header `x-fake-visitor`. `recordSiteOutcome` refuses a sale with a `typeId` and anything else without one; errors are `SiteOutcomeError` with `no_outcome`, `no_currency` or `invalid`.
- **S08b** adds `apps/site` to `PROCESSES` in `register.test.ts`; the test is red from the moment the folder exists.
