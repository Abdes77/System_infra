# TWS1S05 review: The seams: outcomes, visitor, pick, loaders, register

One fault found and fixed, one missing test case added, and the open question about the visitor filter answered: it is tested. The rest holds.

Verify: exit 0 in 2771.3 s

One full `pnpm verify` after the last change of code (`.tmp/verify-TWS1S05-review.out`, 14:19 to 15:06 UTC): `Test Files 1861 passed | 27 skipped`, `Tests 76374 passed | 50 skipped`. Nothing was red by chance. Before it `erp_test` was dropped and rebuilt and `page-data-settings.test.tsx` passed alone (12 tests).

## Found

1. **Medium, fixed: a withdrawal of consent and an erasure or a deleted record of the same person could end in a deadlock.** `eraseOutcomePerson`, `forgetOutcomeRecord` and the full withdrawal were plain updates, which lock rows in the order they meet them. The withdrawal of advertising only locked them in the order of their ids. When the leads had been set in another order than the outcomes were made, the two orders differed.
   - Shown before the fix: 60 rounds of a withdrawal, an erasure and a deleted record at the same moment, 12 outcomes each, gave 30 failures, all `40P01 deadlock detected`. `commitChange` does not try again, so the withdrawal or the erasure would simply fail. The same rounds with a fourth writer after the fix: none failed.
   - Now all of them lock their outcomes first, in the order of the ids (`packages/server/src/sites/outcomes.ts`).
   - Test: "… locks the outcomes in the order of their ids, so none waits for another in a circle", four cases in `packages/server/test/sites/outcomes.test.ts`. Three are red on the step's code; the fourth (advertising only) was right already.
   - One line in `docs/DECISIONS.md`.
2. **Low, test added: nothing failed when an emptied pair was compared by its record id alone, without its type.** The code was right. The case "leaves the kind, the time and the sums, and nothing that leads to the person" now has an outcome whose lead has the same id under another type; it is red with that fault.

## The withdrawal's filter by visitor

Proved with valid SQL: `o.visitor_id = $3::uuid` became `$3::uuid is not null`. It was put in for both kinds of withdrawal, for `all: true` alone and for `all: false` alone. Each time "clears every outcome of this visitor of this site, and no other" in `visitor.test.ts` failed on its comparison of the rows, not on an SQL error. The filter by site gives the same result. No new test was needed. Repeated on the fixed code, for both kinds together, for `all: true` alone and for the site: red again.

## What I ran

- The tests of `packages/server/test/sites` and `isolation/sites.test.ts` on the step's code: 8 files, 102 passed.
- All files under "Done when" after the fix: 22 files, 244 passed. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Fourteen faults put in one at a time on the step's code and taken out again: five on the filters by visitor, site and type, one on the pairs alone without the type (the one nothing caught, see 2), the erasure without `denied`, landing or consent not taken from `visitorNow`, the job without its first look, the job under `sites.core`, lists not sorted, `visitorNow` without its two rules, the lead left by a deleted record. Thirteen were red.
- On the fixed code the erasure and the job without their lock: red.
- `cutLanding` with 200,000 made-up addresses, twice: it never threw, and every result was a path of at most 2,000 characters without a fragment. "Cutting twice changes nothing more" is not quite true: a path cut at 2,000 characters just behind `/.` or `/..` gets shorter the second time. Harmless, left.
- I did not repeat the builder's faults on `registerSites()` in the two processes.

## What I read

- The brief, the builder's report, the whole diff, the three contract blocks and "Rules that hold for every step" in `autobuild/SPEC.md`, the deleted-record paragraph of `docs/design/part-45.md`, migration `4506`, `commitChange` and `writeEvent`, HOWTO "Add a job" and "React to an event", and where the specs of TWS2, TWS3, TWS8, TWS10, TWS13 and TWS17 name these functions.
- Callers: `registerSites` is called by `createApp`, `registerServerJobs` and `fakeVisitors`. `registerServerJobs` is called by `apps/worker`, the cron route and tools. `visitorNow` is called by `recordSiteOutcome`; `cutLanding` by `visitor.ts`, `outcomes.ts` and the stand-in; `consentTakenBack` by the stand-in only. `eraseSitePerson`, `pickVersion`, `siteLoader`, `visitorOf`, `recordSiteOutcome` and `changeSiteOutcome` have no caller outside tests yet.
- `apps/admin` and `apps/portal` do not call `registerSites()`. An erasure or a withdrawal run there throws instead of clearing nothing.
- Personal values: events and audit rows hold ids and one count; errors name the field only.

## Left as it is

- `at` and `customer.at` take whatever `Date.parse` takes, so the text `1` becomes 1 January 2001. The callers are our own code.
- No frozen contract file was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## For the chain session

- **T12I**: call `eraseSitePerson` in the change that deletes the person's record, or before it. `sites.forget` takes the record's ids off the outcomes, and an erasure that comes later no longer finds them: visitor id and landing address then stay. In my rounds after the fix 168 of 720 outcomes still had their visitor for this reason.
- **TWS3**: the withdrawal locks the visitor's row first and the outcomes after it. A line of `eraseSitePerson` that locks the visitor's row after the line `outcomes` does it the other way round and can deadlock with it.
- **TWS8, TWS10, TWS2, TWS17**: in one change call `recordSiteOutcome` before `changeSiteOutcome` on another outcome of the same visitor, for the same reason, and change several outcomes in the order of their ids.
- **TWS8**: `recordSiteOutcome` does not look whether the record still exists. When an entry is attached to a lead that is being deleted or erased at that moment, the entry's change must hold the lead itself, or the outcome keeps the ids of a record that is gone.
