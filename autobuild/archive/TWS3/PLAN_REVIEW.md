# Review of the plan of track TWS3

Three read-only critics read the first plan (22 steps) on 31 December 2026. Each finding, checked against the code, and what was done. Step numbers are those of the plan as it is now (21 steps). `node autobuild/ab.mjs validate`: 0 errors, 0 warnings.

## Privacy, isolation, races

- P1 (an "unasked" visitor in a country that asks): applied. With the basis `unasked` the script asks `where` once a page before its first event; cases in S08, S14, S15.
- P2 (a beacon after a withdrawal): applied. `insertBeacon` is `insert … select … for share` over the visitor's row: no row when it is gone, the cut source without advertising; the read stands in clause 5.1 (S02).
- P3 (what `SiteVisitor | null` cannot say): applied. `standingOf` (`known`, `none`, `ask`, `gone`; a database that is away rejects) in "Contracts", built in S04, used by the reader, S05 and S07.
- P4 (one order of locks): applied, "Contracts", Locks; retry off and `40P01` a failure in every race. Beyond the finding: the fold does not change the visitor's row any more, for a shared lock that is raised beside a waiting withdrawal is itself a deadlock; the newest landing address stands at the visit.
- P5 (tokens): applied. HMAC under a label of its own from `ticket.command`, never changed; a late or repeated yes after a no ends as the refusal. Two tabs in one moment: answers go one after the other by Web Locks; where that fails, the lonely visitor sends nothing and is deleted within two hours (S11).
- P6 (filling `site_days`): applied, in a stricter form: seen, depth, form and sent count once a **visit**, page, version and ref, not once a page view. A page view has no identity on the wire and its messages can fall into two folds; to know it again would need one more number from the browser. Place of a link at most 50, 200 refs a page, version and day, 3,000 messages a site and minute; the flood is a case of S09 and of KWS12.
- P7 (caps, a rule of its own for withdrawal): applied. Rules `consent` and `consent-back`, chosen by the visitor's cookie; 5,000 new visitors an hour a site, 10,000 a tenant, 2,000 rows for refusals without a visitor, above it the cookie alone. A refusal does not ask for the page's version.
- P8 (when the ticket is fetched): applied, the same words in the spec, S08, S14, S15. For `unasked` right after `track`.
- P9 (a refusal elsewhere): applied. Signal and cookie are read before every send and on `pageshow`; what waits is thrown away.
- P10 (a customer's own proxy): applied as ruled. Setting `visits.ownDomainsDirect`, staff only, off. The headers are the eight Vercel's page on reverse proxies names for its supported providers, with `cdn-loop` and `cf-ray`; `forwarded`, `x-forwarded-for` and `via` are not used. Not found in Vercel's documents: whether the hosting writes one of the ten itself; the live check 12.TWS3-2 looks.
- P11 (the fold for every tenant, on `automation`): applied. Queue `bulk`; the schedule asks each database once which tenants have beacons (`among`, a definer function that answers ids alone, one sentence in clause 1.4). A mark on the platform was looked at and left: it needs a platform table that names tenants and a write a minute. KWS12 runs through the real queue with automation jobs beside it.
- P12 (visitor's id in `command_log`): applied. The token of the ticket finds the visitor, so nothing is stored there; the search covers every uuid, text and jsonb column of schema `tenant`.
- P13 ("at most a day"): applied. An hourly pass under `core`; the true figure, 25 hours, stands in the clause, the privacy text and Q45.310, and a test compares them.
- P14 (steps before their signup): applied. `signup_missing` means "try again"; every signup is recorded, `siteId` null without a website, so that no later step waits for ever; the copied visitor passes `visitorNow`. What TWS15 and TWS13 must add stands in the spec and is repeated in S10's report.
- P15 (small figures): applied. Under 5 visits only the totals of visits and views, `tooFew: true`.

## Step design

- D1: right (`sleep.test.ts` counts 5). S09 makes it 6, S11 makes it 7, each with the reason; `pnpm test packages/jobs`; both schedules in `exceptions.json`. Added: that test waits until each such schedule ran, which one with `among` does only for a company with rows.
- D2: applied. A wrong count throws, so it ends with exit 1 without `--gate`; the p95 is recorded and a miss written as NOT MET. KWS11 and KWS12 are apart.
- D3: settled the other way round: `readAnswer` judges the form alone and needs no day; `standing(answer, today)` judges the future. A refusal with a day in the future stays a refusal, which a null from `readAnswer` would have lost.
- D4: right, all three lists; S02 owns and runs them. The search went over the files TWS1's steps had to change: also the billing matrix and the assistant's lists (S12), the tests of module settings (S04), `entries.test.ts` (S13), `register.test.ts` (S04, S06, S10, S11, S20). S02 searches once more.
- D5: applied, "Contracts", the answer and `GivenAnswer`; S08 reads S05's routes.
- D6: applied. S04 and S05.
- D7: applied. `back:`, `answer:`, `folded:` in `siteSeamKeys`; S20 asserts `back:origins` in every process.
- D8: applied. `sites.visit-outcome`: queue `bulk`, feature `sites.tracking`, account `records`. `from` is put behind a fixed origin, with a test on a click id.
- D9: applied. `tools` is in every package run; KWS9 `--gate` in S05.
- D10: applied. K4 and `e2e-gate --reviewed` in S18; other tracks' consent cases in S14, only for tracks in this branch.

## Cost, models, order

- C1: applied. The line binds at the review's gate alone (it passes while no review report exists; `next` deletes an old one before each review) and carries a hash of the code; tried by hand: none, without the line, with it, after a change. The runs are one script, `autobuild/handoff/TWS3/after-review.sh`, which reads the commands from the brief. GitHub's run can stand in only when the review changed no code, because the gate commits after the check.
- C2: applied. `max_attempts` 2 never reaches Fable; the third try of a review would (ab.mjs takes the strongest model of the plan), and the plan cannot forbid it, since a plan with a Fable review must list `fable`. So the orchestrator starts every second and third try of S17 and S21, and every third try elsewhere, on `opus` ("Gates", point 5).
- C3: applied. No later step needs S13, S14 or S16. S17 needs S15 alone.
- C4: applied. S18 and S19.
- C5: applied. M4 is S20 and S21; "Closing without TADI" in the spec.
- C6: applied. S15 and S16 run `tools`; server suites only when a package was changed (a condition in the command).
- C7: S02 and S03 joined. The two script steps became one on opus: after P1, P8 and P9 asking and telling are one order of events.
- C8: applied. S10 on opus with the outcome; the texts in S13.
- C9: applied. TWS13 extends `siteVisitors.figures`; the screen has totals, one table and "Forget a visitor".
- C10: applied. Fable answers A1 to A4 in S17 and the origin in S21; the documents have an opus reader.
- C11: applied. S14's reviewer reads the test and the repairs; S17 names the files of each question; KWS12 runs again only when its files changed; `Verify` of the same hash is taken over.

## Round 2

The second and last round, 31 December 2026. Where a line here says otherwise than one above, this one holds.

- 1 (the definer function sees nothing under forced row policies): right, and it is gone, with migration 4526 and the sentence in clause 1.4 (P11 above). Taken instead: `runSchedules`, which holds the active companies already, gives those for which the job would run to `among`, and the caller asks each with `getTenantDb` and one indexed `exists`. Why: no function that sees more than one company, no change of clauses 1.4, 2.1, 2.2, and the pass makes two platform calls a company already. Tried by hand on an empty table of the local database with the statements of such a read: 5,000 took 0.9 s over one connection; the TypeScript around it is not in that number, so S09 measures it with 5,000 companies and has a stop. A mark table was turned down: a platform table that names companies, and a platform write a minute. The function with ids is the named way back.
- 2 (lonely visitors after 90 days): right. Only those made 1 to 24 hours ago, and only by our script (`site_visitors.scripted`), because a yes without script never sends a page view. Cases at day 91 and without script (S11). Left over: a scripted yes whose first page view is lost; under "Honest weak points".
- 3 (a changed mind gets the first answer): right. Claimed with the object `<site>:<digest>`; `key_reused` → `askAgain`; no token with `none`. Added: a refusal with a ticket already used for a yes also takes back the visitor of that lost yes at once (S06), for no browser holds its cookie.
- 4 (what GitHub proves): applied. `GitHub verify: …` stands in for `pnpm verify` alone; only the script writes `Verify:` and `Package tests:`.
- 5 (S18 when S16 failed): applied. No KWS12 file: nothing is run, and the report must say `KWS12: missing`. The conditions in S15, S16 and S18 count new files and run the command when there is no commit to compare with; tried by hand for no commit, nothing changed, new files, no KWS12 file.
- 6 (one network uses the cap up): right. `suspect` adds no visitor; `perSite.max` 24,000, cap 20,000 an hour a site: a /48 ends at 12,000 + 7,500. A script above `proofAfter` solves a sum and is trusted, so a campaign counts up to the cap; `unasked` has a counter of its own. Beacons: 600 an address, 750 a /56, 1,000 a /48 of the site's 3,000. The fold's ceiling for a site is gone (P6 above): it would have dropped strangers. Cases in S05, S07, KWS12.
- 7 (the visitor before every line): applied. `eraseSitePerson` forgets the visitors before its list; the key `consents` is gone; a test registers the key `a`.
- 8 (25 hours with `mayWait`): right, a pass can come just under two hours after the last. Deleted after 22 hours, tested on a sleeping database; clause and privacy text stay at 25 and are true.
- 9 (the first two seconds of `unasked`): applied. `DoorRule.young`, absent for every other rule; a third rule `unasked`, named in the address because the rule is chosen before the body is read. door/counters.ts and door/index.ts are shared files now; KWS9 runs after S05; the field is a question of the Fable review (A1).
- 10 (the refusal signal): not applied as the critic proposed. The signal is a refusal everywhere; only a yes given by hand on this site afterwards wins (`over`, `yes_over_signal`). The question whether it should stop advertising alone where nothing is asked is in 12.TWS3-1, with this default.
- 11 (`coalesce(whole, cut)`): applied, with cases (S02).

## Changed after S02 (1 January 2027)

- Runs shared by stacks of steps, by order 1214, on the chain session's message of 00:34 UTC: 9 runs before TADI instead of 19. Each is a whole verify, as order 1263 asks. No check, test or limit was changed; the last gate of a stack asks for the line in the report of every step.
- No agent starts `pnpm verify` itself: the reviewer of S01 spent most of 94 minutes on one the orchestrator runs anyway.
- The basis `company` is stored as `on_request` (S02, check `no-crm-code`); notes of S02 and its review stand in the briefs of S07, S09, S14, S16 and S17.
- From the chain session: after S19 the track closes; S20 and S21 become track TWS3B (needs TWS3 and TADI, 2 steps), entered in autobuild/tracks/part-45.json with the closing. TWS12 also changes sites/{pages,register,index}.ts and door/rules.ts, TWS8 adds lines to register.ts, settings.ts, index.ts and door/rules.ts: whoever lands second keeps both.

## Changed after S15 (2 January 2027)

- Order 1574: GitHub's whole run instead of the local verify for two stacks; the check asks GitHub itself and stands in the gate of the next step (S13 for S12, S17 for S16). The reviewers of S13 and S17 read the script.
- S16 is built by a session of chain F on claude/final-build-tws3-f-2 from f397217596 (orders 1569, 1573); its commits are taken in here.
