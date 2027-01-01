# TBLK2, merge of main and its repair · Review

Nobody learns more through `views.inbox.leads` than through `inbox.leads.list`. Nothing was lost or doubled in the merge. Two low findings, both repaired.

## Found and changed

1. **Low: the assistant was told records that are nowhere in the answer.** For a person who does not see the status of a lead, `recordView` told `tellRecords` every merged lead it left out of the page. The twin names only the leads it shows, and counts as unknown when its cursor names another one. The model and the person never got these ids. But an answer that is stored would have been held back later because of a lead it does not hold. Now the leads shown are told, and one left out only where the cursor names it.
   - `packages/server/src/module-views/record.ts`; three cases in `records.test.ts` (left out in the middle, at the end without a cursor, and named by the cursor).
2. **Low, test: half of the statement for merged leads was not held.** `mergedAmong` is a copy of the twin's statement, and `twins.test.ts` is what keeps the two alike. The lead that is kept was made first, so it always stood first in the merge, and `m.lead_id = l.id` could be taken out unseen. It is now made between the two moved ones; without that half the test fails (tried, and put back). The test also reads one lead a page as the person without the status: an empty page where a merged lead stood, with a cursor, as the twin.
   - `packages/server/test/module-views/twins.test.ts`

## Checked, nothing to change

- **The merge.** Made again with `git merge-tree`: the commit differs from it only in the run files, `FINDINGS.md` and `DECISIONS.md`. No line of main is gone from the documents, no long line stands there more often than before, and no conflict mark is left. The archive of TBLK1 is main's; the plan, state and spec are this track's. What differs from main is this track's work.
- **View beside twin**, with a test of my own that was removed afterwards: every person of the seed, a support session, and a preview of each of the four roles with something hidden, at 1, 2 and 50 a page, with merged leads. Same rows, same ends of pages, same refusals. A preview hides what the role hides.
- **The time a customer wrote**: `hidden` names it on every page, also an empty one. It is in no row and no cursor, and nobody can filter or sort by it. The error words are those of an unknown column.
- **Merged leads, for a person without the status**: short pages and cursors as the twin's. The view's own filter and sort by name tell nothing new, since the twin's pages already show which lead is missing.
- **Cost**: a fixed number of questions per call, none per row.
- **Wrong use by a later author**: a wrong name or no function in `hiddenIf` ends the start. `except` depends on the company, so it can only be judged per call; a field that is not there leads to the check of the returned rows, never to more rows.
- **The one difference** (a page where no lead has a `lastMessageAt`) is honest and tells nobody something hidden. The view gives the time only to who sees `lastMessageAt` and the text of messages, and the twin gives them the same time on any page that also holds a lead with a time. The test names it, compares the value with the seed and holds that it is rare.
- **Tests**: none was loosened. The roles of the seed got the right to read messages, so what was expected of them stays.
- **The other views**: main changed none of `audit.list`, `members.list`, `people.list`, `tenants.list`, `plans.list`, nor the readers behind them; `config.resolved` got two feature keys. By reading the changes, not by new tests.
- `mergedAmong` stays a copy, because `packages/server/src/inbox/**` may not be changed here. Export it there when that is allowed.

## Commands

- `pnpm test packages/server/test/module-views packages/server/test/procedures/inbox.test.ts packages/server/test/isolation/inbox.test.ts packages/server/test/assistant`: exit 0, 40 files, 1,826 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `pnpm verify` was not run, as asked. No frozen contract file was changed. Nothing was committed.
