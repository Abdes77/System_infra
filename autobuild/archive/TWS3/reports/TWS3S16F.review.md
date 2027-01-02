Changed outside autobuild/ and docs/: by the step tools/kpi/sites/kws12.mjs, kws12-child.ts, kws12-plan.ts, kws12-rows.ts, kws12-run.ts, kws12-truth.ts, kws12-worker.ts and tools/kpi/test/sites-visits.test.ts; by this review kws12.mjs, kws12-plan.ts, kws12-rows.ts, kws12-run.ts, kws12-truth.ts and the test. No package was changed.

# TWS3S16 · Independent review

No page view was lost or counted twice in any run of the unchanged product, and no product defect was found. The hard count was sound in its main lines. The times were too short, and the trial of the test could not see the fault the kills are there for. Both are repaired. **The whole run must be made with the repaired files; a reading taken before them is not comparable.**

## Findings

### High

1. **The time from the tick left out its beginning. Repaired.** It began when the question "who has page views" began. Before that a worker has to notice the tick (it looks every 10 s) and read all companies. Seen with 5,000 companies: the tick was claimed 3.6 s after it was due, and the question was only 0.8 s of that; the rest was in no number. A trigger in the measurement's own database now writes when each tick was due and when it was claimed, and a company's time begins when it was due. This also covers jobs whose process was killed while it queued them, which used to begin at their queueing. The reading states the time until the claim separately.
2. **The trial did not notice a fold that is not all or nothing. Repaired.** I changed the fold so that it deleted the page views in a second change. Twice the trial killed two jobs and ended with 0: it killed in the first 150 ms of the first change only. It now kills eight jobs at moments up to twice that long, and the same changed fold ends with 1 (151 wrong visits). The whole run kills at any moment and was not affected by this.

### Medium

3. **A long turn of a large company could be cut short. Repaired.** When a second job of a company found the first at work and left at once, that ended the turn, and the rest counted as a new, short one. Runs that overlap are now one turn, which ends with the last of them; a test case holds it. Found by reading and shown by that case; whether it happened in a real run cannot be told from what was kept.
4. **Links at flooded sites were compared only as one number. Repaired.** A click put under a wrong link there was not seen. Now no link may have more than was clicked, a page keeps exactly as many links as there is room for, and `other` exists only beyond that.
5. **The ceiling was not reached in the trial. Repaired.** The most rows were 98 of 203. The flood of the trial is now wide enough, and a run in which no page is filled throws.
6. **How many companies can be asked in 20 s was not said**, though the brief asks for it. Repaired: it is in the reading. It is reckoned from the slowest of three questions asked alone, so beside a busy queue it is fewer: in the builder's whole run the question reached its 20 s at least once, and the companies left then got a job unasked.
7. **The comparison of the automation jobs lets half a second pass, and the reading did not say so. Repaired** in the text; the limit is as it was. The waiting time while jobs were killed was measured but not told, and it is large: p95 84 s in the builder's whole run, against about 1 s in the storm after it. It is in the reading now.

### Low

8. Sums below zero were left out of the comparison, and the events of parts a page does not have (`strange` in the audit row) were not compared. Repaired.
9. The test asked for exactly two killed jobs; a third was possible, and the test would then have failed for no reason. Repaired.
10. The reading did not say that this database does not wait for its disk (`fsync` off), which makes every time shorter than on a hosted one. Repaired: it is stated.
11. Each trial left a file of its own in `.tmp`. Repaired: one file.
12. **Open:** the page views lie in the 12 hours before the run. A run started between 12:00 and 24:00 UTC has no midnight in them (but for the few that are a day old), so visits over midnight are then not measured. Start the whole run before 12:00 UTC.
13. **Open:** silences just below 30 minutes are rare. A limit of 29 minutes went unseen in the small data and was seen in the large (12 wrong visits). The product's own tests hold the edge.
14. **Open:** the work of a killed run is not in the time of work, only in the time from the tick.
15. **Open:** late page views are few (about 1 in 1,000), by design: the order of folding must not decide.

16. The header said an hour; the builder's whole run took 1,827 s. Repaired.
17. **Open:** the run asks for 30 GB of disk, while the database of the builder's whole run had 6 GB at its end. The most it used in between is not known, so I left the careful number.

## The questions asked

- **Second way of counting:** plain SQL over the saved input. It shares the limits, written again by hand, and the list of visitors. The room kept for links follows the product's rule, since the SPEC names only the 200.
- **Input:** visitors with one to three visits, company 1 with about a tenth, late rows, invented sections, links, pages and versions, visitors who are gone, a /56, a /48 and strangers at the route: all there.
- **Kills:** SIGKILL of a whole worker process, in the real queue, inside an open transaction.
- **Without the folding:** same four processes, same stream, compared with the time at the speed of life before the flood at the route. Fair, but for finding 7.
- **Exit and cleaning up:** a hard miss throws and ends with 1 without `--gate`. The disk is looked at before the database is made. The database was gone after success, after a miss and after SIGTERM at six moments (0.45 s to 22 s), and no process was left.

## What I did by hand

- **Count:** all 1,068 page views of company 1, with a query of my own that reads the sections out of the stored document. By hand and in the product: 945 taken, each in exactly one visit, 206 visits, 584 views, 176 clicks, 458 seen, 427 depths, 51 forms, 28 sent. No difference.
- **Plants:** `--plant twice` and `--plant unfolded`: each exit 1 without `--gate`, one visit, one sum and one company named.
- **Large sample:** 738,170 page views of 16 companies with the whole flood, among 5,000 companies: nothing wrong, 193 rows at most, 5 pages filled.
- **Changes to product and truth, each put back:**

| Change | Seen |
| --- | --- |
| 61 messages a minute | yes |
| `seen` counted each time | yes |
| a few messages lost silently | yes |
| no room kept for other refs | yes |
| clicks beyond the room put under a known link | yes (finding 4) |
| `strange` not said | yes (finding 8) |
| a late message leaves the old beginning in the sums | yes |
| page views deleted in a second change | only after finding 2 was repaired |
| visit ends after 29 minutes | small data no, large yes |
| truth: 32 minutes; 21 clicks | yes, both |

## Ran

- `node tools/kpi/sites.mjs --only KWS12 --small`, at the end: exit 0 in 47 s; 8 jobs killed, all inside their transaction. Many more times while working, also with both plants.
- `npx vitest run tools/kpi/test/sites-visits.test.ts`: 10 passed, 50 s with its start (59 s before the repairs).
- `npx vitest run packages/server/test/sites/visits`: 11 files, 308 tests passed.
- `npx biome check` on the changed files and `npx tsc --noEmit -p tools`: clean.
- I deleted the files `.tmp/erp_kws12_trial_<number>.json` of earlier trials, some of which were the builder's. `.tmp/erp_kws12_kpi.json` is untouched.

## Only read

The whole run was not started, as asked. What is said of it comes from the builder's `.tmp/erp_kws12_kpi.json` of 00:55 UTC, made before the repairs (10,208,657 page views, 200 jobs killed, 166 of them inside their transaction, nothing wrong). The repaired files have not been through a whole run. Read and not run by themselves: among.ts, keep.ts, route.ts, and schedules.ts, lane.ts and run.ts of packages/jobs.
