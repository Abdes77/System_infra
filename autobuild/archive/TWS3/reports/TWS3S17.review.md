Changed outside autobuild/ and docs/: by this review `packages/server/test/sites/consent/attack.test.ts` alone (two cases added). By the step: files of `packages/server/src/sites` (consent, visits, `measures.ts`), `packages/site` (client, render, locales) and tests.

# TWS3S17 · Independent review (A1 to A4, on Opus by order 1420, owed on Fable)

Second try, because the gate failed on an edit of the brief of S13 made by the orchestrator while this step was open (taken back since), not on the code: I looked only that the code outside `autobuild/` and `docs/` differs from e9bc6ead6e by my two cases alone, and that `docs/KPI_LOG.md` gained one row, that of KWS11 (K1 and K2 have none there; their commands write to `autobuild/kpi.json`, and ended with 0 in the script's output), and ran no suite again.

**No serious finding, and no product code changed.** I found no way for a cookie, token, ticket, beacon, version, section or id of one company, website or person to count for another, and no write without an audit row beyond the named one. One sentence of the contract is not wholly true, in its older part (finding 1).

Changed frozen file, read and judged by this review:

- `docs/contracts/tenancy.md` (clause 5.1, commit 9b5ca52750, wording only; its SHA-256 is that of the CONTRACT line)

**The exception of clause 5.1 is as narrow as it claims:** `insertBeacon` is one fixed statement that locks the named visitors for share and inserts at most 500 rows into `tenant.site_beacons`, in the transaction's company only, with no audit row and no event.

## Findings

1. **Low, open: "these three touch only `outbox` and `jobs_done`" is not wholly true of `markEventDone`.** The corrected sentence itself is true of all three functions: each acts on `outbox_v2` and on `outbox`, in the transaction's company. But with its options `hold` or `pointBefore`, which `packages/jobs/src/run.ts` passes while two builds are alive, `markEventDone` also writes a pointer into `jobs.due`, and with `hold` it does not close the event. The clause names neither the options nor the pointer. This dates from T08ES16b, not from this track, and crosses no company. I did not change it: a change of a contract by its own reviewer would have been read by nobody else.
2. **Low, repaired with a case: the closed company was not tried through the schedule.** The step tried the job by an event and the question `among` by itself. Now the real schedules run for a closed company: the cleaning is queued, the fold is not.
3. **Low, repaired with a case: `unasked` beside the cookie of somebody who had allowed statistics alone** was tried below the route only. From Sweden nothing changes (409). From the US the basis becomes "not asked" and advertising stays off, whatever fields are sent.

## A1 to A4, from the code

- **A1, crossing.** Company and website come from the host alone, and are in every statement, every key of a memory, the ticket's signature and the token. The cookie is `__Host-`, so another website below the same domain cannot set it. Words with a used ticket are compared by a keyed digest. A schedule's `among` can only take companies away from those it was asked about.
- **A1, `young` and `unasked`.** `young` is read in one place and must be that of the rule's line, so every other rule is as it was. `unasked` needs its own address, rule and ticket, and the server works out the country itself. It can replace the basis of a yes by hand with "not asked", as an existing case expects; that claims less, never more.
- **A2.** One caller adds rows (`visits/route.ts`). `runWriteTransaction` is used in `write-path.ts` alone, and its outbox form also by `outbox.ts`. `cutBeacons` writes a row again inside an audited change. The purge of a company names its tables dynamically, so the step's search by name cannot see it; it only deletes.
- **A3.** Both procedures need the grant and the feature; `forget` refuses support and preview, and no key reaches either (existing cases, run again). Known limit, named in the review of S12: the 5 are visits, not people, so five visits of one person fill a group.
- **A4.** The visitor is looked up under a lock at the named website of the transaction's company; otherwise the step names nobody. What no code here can check: whether the id is that of the person who signs up. **For TWS15:** take it from `visitorOf(request, site)`, never from a field of the request.

The rest of the diff (answers.ts, routes.ts, measures.ts, own-names.ts, jobs.ts, the script) was read for errors; none found. B1 to B5 were not judged again.

## The gate script

`github-green.sh TWS3S16 TWS3S17` was run: green, run 53264442860 on c9ef5ae8c2. It asks for the conclusion of the whole workflow, whose closing jobs turn red when a part failed or was skipped, and for the same files outside `autobuild/` or a later commit that holds them. I see no way to a green for other code or for a partial run, with two limits: GitHub tests the branch merged with `main` of that moment, which the script's output says, and a run on a later commit proves that commit, repairs included, not the earlier one alone.

## Run

- "Done when" tests on the final code: 194 files, 9,269 tests passed, exit 0; attack.test.ts has 32 cases.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Also, before my two cases: `packages/server/test/jobs`, `packages/server/test/procedures/site-visitors.test.ts` and `packages/site`, passed.
- **The cases against broken code**, each put back. 12 faults against attack.test.ts: 10 turned it red (token without company, token without website, page of any website, beacon for a visitor of any website, `unasked` without the country, two in the steps, two for `young`, `among`). Of the two it missed, a cookie looked up without the website is caught by `reader.test.ts`. A document read without the website was not caught by the consent, page and visits route tests I ran; `mayBeShown` asks for the website too, and taken out alone it was not caught either. I did not try both at once.
- With the cleaning job back on `records`, two cases are red, mine among them.

Not run, as the brief says: `pnpm verify`, the browser suites, the KPIs.

## For the chain session:

- Finding 1: the sentence on the three functions in clause 5.1 needs the pointer in `jobs.due` and the two options, with a CONTRACT line and a reviewer of its own.
- The step's report says clause 5.1 was not done; commit 9b5ca52750 has done it since.

KPIs: exit 0, code 97a3bee64624cfaf, 25 s, 2027-01-02 09:12 UTC, 3 commands of the brief, in more than one run, in more than one run, in more than one run

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `docs/contracts/tenancy.md`
