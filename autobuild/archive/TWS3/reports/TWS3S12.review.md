Changed outside autobuild/ and docs/: packages/server/test/procedures/site-visitors.test.ts (one test added). No source code was changed.

No error was found in the behaviour of the step. One missing test was added.

## Found

1. **Low, repaired: `visitsOfSites` had no test of what it promises.** It is written for a list of websites in one question, but its one caller (`staff.sites.get`) asks for one website, and so did its only test. The new case asks for four at once: each has its own sum over the 30 days; a website with only a zero, one that was not asked for and one of another company are not in the answer; company B asking the same list gets its own alone; an empty list answers nothing. It passed without a change to the code.

Nothing else was changed. No frozen contract file and no path under "Do not change" is in the step's diff or in mine.

## Tried to break, by reading and by the tests

- **Two answers and their difference.** Followed `daysFor`, `wholeGroups`, `settledBefore` against every writer of `tenant.site_days` (the fold and the outcome job, the only two). Groups follow each other, so two answers differ by whole groups. Starting at the last day that has 5 visits by itself gives the same groups as starting at the first day, because such a day always ends one. A beacon that waits holds its day back, also the late one that moves the beginning of a visit to the day before; it is read before the sums, and the fold removes it in the change that counts it. Forgetting or refusing takes nothing out of `site_days` or the old answers, so it shows in no told day.
- **`forget` on a record one may not read.** The refusal of staff and previews comes before the record is looked at; every record the caller's store does not answer gives the same `NOT_FOUND`; nothing is written. `createApp` calls `registerSites()`, so the lines that empty outcomes and steps do run in the API process.
- **Another company or website.** `readSite` comes first; every statement names tenant and site; B's ids are swapped in by the isolation suite, and the world gives both companies rows to be seen.
- **Pinned lists.** Every new row is there because of these two procedures. The entry of `sites.forget` in isolation-jobs was narrowed to the page of its own outcome, because the world now gives A a second one; it still demands exactly one outcome, emptied.

## What can still be learned (not errors against the brief)

- The builder's two: exact visits and views of any day, and an outcome whose job runs more than about five minutes after midnight is added to a day already told.
- `told.from` can be a day with 0 visits and 0 views. Then something else was counted that day: an answer or an outcome, for example. It does not say whose.
- The limit counts visits, not people: five visits of one person are enough, and an admin can add visits of their own to fill a group. `site_days` names no visitor, so this cannot be told apart there.
- Answers are deleted to the hour after 25 months. Somebody asking every hour about a day that old sees the number fall.

For the chain session: these belong to the attack of TWS3S17. docs/ARCHITECTURE.md (the part of TWS12 on "Report this site", section on the staff app) still says that nothing counts visits; it is another track's text, and TWS3S19 (documents) should correct it.

## Run, on the final working tree unless said otherwise

- The step's first command together with `packages/server/test/isolation/procedures`: exit 0, 83 files, 4,903 tests. The new case was written while this ran.
- `pnpm test` of site-visitors.test.ts (with the new case), packages/server/test/sites, packages/server-admin/test/sites, isolation/jobs.test.ts, isolation/sites.test.ts, procedures/sites.test.ts and apps/admin/test/sites-one: exit 0, 85 files, 2,093 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/assistant-actions.mjs`: exit 0. `pnpm kpi:k2 --gate`: exit 0, 28,434 of 28,434.

Only read, not run again: the builder's measurements with 10,002 websites and the query plans, the 17 deliberate breakages, `pnpm contract:export` and `pnpm api:openapi` (their output is accepted by `pnpm check`). `pnpm verify` was not started, as the brief says.

KPIs: exit 0, code 9698fd38b3bdc078, 819 s, 2027-01-02 05:22 UTC, 2 commands of the brief
