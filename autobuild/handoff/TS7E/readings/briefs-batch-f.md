# Briefs of the last steps: TS7ES09, 10a, 10b, 11, 12, 13 (read-only)

Nothing was run: no test, check, database or server. "Read" = seen at the place named; "inferred" = follows from it.
Brief:line = planfix/steps as of 10:39 (md5 09 d7df4390, 10a 4efaad99, 10b 4a754e96, 11 79602a1a, 12 2b0af567, 13 c6e582f6).
Code = HEAD 782f41ec6 (these tools are not on origin/main). 5 MUST, 19 SHOULD.

## MUST

**F1. plan.json:1545-1546 (TS7ES12) · the gate cannot pass a second time, and it runs twice.** Read:
- The step now has a review (opus, high). autobuild/ab.mjs commits after the build gate (phase `review`, about line 1275), then runs all checks again after the review.
- Check 2 reads `.tmp/verify/vitest.json`. The same gate later runs `node tools/verify.mjs --only typecheck`, and tools/verify-run.mjs:352-354 empties that folder on every start.
- Check 3 wants each suite later than `git log -1 --format=%ct`. After the build commit every reading is older than HEAD.
- The archived accept steps with both checks and `--only` (TS7BS18, TS9AS08a) had `review: null`: one gate. So here every review try fails, and after three ab.mjs keeps the step "as built", listed as not reviewed.
- Change: 12:16, add "copy it at once to `.tmp/ts7e-accept/vitest.json`"; check 2 reads the copy. Check 3: `git log -1 --format=%ct -- packages apps e2e tools package.json ':!tools/accept'`. 12:36 "later than the last commit" becomes "later than the last commit that changed code".

**F2. plan.json:1609, 13:31 (TS7ES13) · the gate is red before the step begins.** Read: `git diff --numstat 8a8fd3a7b HEAD` gives `58 1 docs/ARCHITECTURE.md`. The removed line is TS7B's (the `signup` row of the procedure table), and TS7B is not in main. The merge of main may remove more (forecast 1.1: one sentence of ARCHITECTURE has to be made true).
- Change: compare with `HEAD` (as TS9AS09's gate did), in the plan and in 13:31: "no line that stood there when the step began".

**F3. 13:31-32 · "added lines only" and `report.mjs` exit 0 can exclude each other.** Read: tools/checks/report.mjs wants in docs/BUILD_REPORT.md the verdict of each suite and KPI as in the readings, and TS7ES12 writes new readings just before. Today `kpi:k1` and `standby` are `fail` in docs/acceptance/suites.json and `pass` in the report, and `blocks:chat` has no row. The line `- Security:` is also rewritten in place (`findings.mjs --report --write`).
- Whether a row is still wrong after TS7ES12 depends on its readings (inferred). If one is, this step has no legal way out.
- Change 13:11 and :31: "except in BUILD_REPORT the rows of the suite and KPI tables and the line `- Security:`, which follow the readings"; the gate leaves out removed lines of that file that begin with `| ` or `- Security:`.

**F4. 11:18-23 · the big isolation tables never run while the copies are read.** Read:
- packages/server/test/isolation/regions.test.ts holds the cases that a request at the wrong deployment is refused: every procedure (748, 752), host and sign-in routes (790, 794), hand-off (831, 866), invitation (913), company sign-in (963), API key and directory token (1029), webhooks (1202, 1240), sweep and cron (351).
- They run with the default, reads from the platform. No brief from 02a to 11 asks for them with `REGION_READS=copies`; `stubCopies()` (03c:22) is named by no isolation case.
- So jobs, files, webhooks, API keys and company sign-in are proven for the mode that will not be used.
- Change 11:22, add: "and the cases of this file in which `na` is asked for a tenant of `eu`, and its cron, run once more with `stubCopies()`, the copies filled by one round (16)". Raise the counts in 11:18, 11:36 and the gate's loop. Say the seconds added to K1 in the report.

**F5. 10a:23 · KRG7 can be measured without the sender.** Read: the members screen of a North American workspace is served in the region, and there `pullCopies` (08b:19-20) writes the copy itself after a removal or an ended session. The brief does not say where the change is made. Made through the workspace address, the number is good with the sender off.
- Change: "the change is made in the control plane (SQL on the platform, or the EU process), never through the North American one". Same words for KRG4 (10a:21).

## SHOULD

**TS7ES09**
- **F6. 09:12, 19.** 04 makes endpoints.ts "the one reader of these variables for the whole track" and lists four. `CONTROL_PLANE_URL` and `REGION_SIGNING_KEY` are not among them, and 09's Owns lacks the file. Change: Owns + `regions/endpoints.ts` (`controlPlaneUrl()`: an origin only; `regionKey()`; unset or unfit: null, one log line, nothing sent); 09:33 + a case for each unset and unfit, with no part of the value in the log line.
- **F7. 09:21.** "had nothing to send" should be "nothing **due**": usage waits up to an hour by design. Else `last_push` stands still in a region where only usage is counted, and the heartbeat stops after 15 minutes (inferred).
- Otherwise sound: signatures match 02c, 03b and 04; refusals and crash cases have tests; the folders of the gate exist.

**TS7ES10a**
- **F8. 10a:28, 41.** Same trap: "the region owes a report and its last one is older than 15 [minutes]". With `platform.region_inbound.last_issued_at` (3120:58-62) as "last report", a region with only usage waiting is an alarm for most of each hour. Change: "last report = `last_push` of `region.state`; usage counts as owed only when its hour is over by 15 minutes". Test: usage 30 minutes old, exit 0.
- **F9. 10a:28 "the key ids in use on both sides".** No table holds one: `region_inbound` has region and two times (3120:58-62), `last_delivery` is a time (03a). The command runs as the migrator, without the two projects' variables. Change: drop it, or "the key ids this shell's variables name, if any".
- **F10. 10a:21, 23 `--quick`.** With a cron of 5 s the limit stays 65 s, so a delivery that needs twelve rounds passes, and the gate runs only `--quick`. Change: "limit = interval + 5 s (65 s, quick 10 s)". For KRG7, "at once" needs a number, since another process keeps the state 5 s (07a): "at most 10 s".
- **F11. 10a:21 "delivery p95 at most 5 s" has no beginning.** From the claim it hides the waiting. Change: "from the commit of the change to the applied copy, less the wait for the next cron call".
- **F12. 10a:25 KRG11, the insert.** The brief does not say whose sessions; for a regional tenant the trigger writes a mark. Two runs after each other on a busy machine differ by more than what is measured (inferred; K4's p50 went from 2.7 s to 10.5 s between recorded runs). Change: "sessions of a tenant of `eu`; in one database, blocks of 50 with the triggers on and off in turn; the medians compared".
- **F13. 10a:40 "sees exit 1 on the verdict function".** That tests the comparison with numbers made up, not the measure. Change, add: "and each fault once for real with `--quick`; the reading goes into the report".
- **F14. 10a:11, 17, 23 · the stack cannot do it yet, and the file is not owned.** Read: tools/dev/regions-stack.mjs has four fixed programs, no admin API, no second North American process, no option for a gate or the cron's interval; `processGroup` (processes.mjs) stops everything when one process ends, so "started again after 6 minutes" ends the stack. Only 10b owns the file. Change: Owns + tools/dev/{regions-stack,processes}.mjs (options; a restart that is asked for); "`tenants.close` is called in a child process with the admin's variables and the sender's".

**TS7ES10b**
- **F15. 10b:21, 32 · the picture can come from the device.** Read: with a built web app the client starts from a device copy and a service worker (apps/client/src/device.ts, pwa/register.ts). A list on the screen does not prove that the API answered. Change: "each step also waits for its `200` from `/api/rpc`, and the company is read once from the database `erp_reg_na`; the reload runs in a new browser context with the same cookies".
- **F16. 10b:12, 34.** Read: the demand that playwright.regions.config.ts exists makes the `suite()` helper of e2e-gate.test.ts red, so the helper needs the new file and list; docs/HOWTO.md:443 names the list word for word. The five fixtures of tools/checks/fixtures/e2e-gate stay green (selftest only looks for the expected text). Change: Owns + docs/HOWTO.md (that one line); 10b:34 "but for the third entry and the helper's new file".
- **F17. 10b:21, 38.** The texts exist: `members.loadFailed` ("The members could not be loaded. Try again.", settings/members.tsx:271) and the toast `serviceUnavailable`. Name both, else the builder looks for a sentence that is not there and calls it a finding.
- Browser rule: kept and said openly (own configuration, `test:e2e` unchanged). CHAIN.md:240 says "New tracks add no browser tests"; the DECISIONS line should name that sentence as the exception made.

**TS7ES11**
- **F18. 11:22 · the deleted tenant has no case.** It is tested in the store (03a) and the sender (04), not over two deployments. Change case 14: "… and so is a tenant removed by `deleteTenant`: host, cookie, API key and cron, also with an older `tenant` body arriving last".
- **F19. 11:41 "forge a copy … until the next round" may be untrue.** 03a rule 2 leaves a session with an open touch out of a complete set, and no revocation ever comes for a session the platform never had. With a small `idle_seconds`, steady use keeps a touch open (inferred). Change, add a case: "a forged session with `idle_seconds` 600, touched every minute of a moved clock, through two rounds: either it ends, or THREAT_MODEL says that it lives as long as it is used".
- **F20. 11:41 · a restored home database is tested for usage only (03b).** Change, add a case: "copies put back to an earlier state: a member removed and a session ended since are refused after one round".
- **F21. 11:37 · findings at high.** "No security finding of the track is open at high" (CHAIN.md, "A track is finished when") is asked by no gate, and builders may not write autobuild/FINDINGS.md (RULES.md, rule 11). Change: the report has the line `Open at high: none` or the list, with the text for FINDINGS.md; TS7ES11's gate greps for `none`.

**TS7ES12**
- **F22. 12:3, 10, 36 · K1 will probably be cut off, and the step then stops.** Read: `kpi:k1` has 360 s; 392, 357 and 352 s are recorded on three other machines (keeper-budget-table.md:16); this track adds cases. The gate wants `pass`, the brief says BLOCKED; the way out stands only in the orchestrator's notes (line 43). Change 12:10: "K1 or K2 cut off by the limit alone: `pnpm kpi:k1 --gate` to its end, line `K1: 0 leaks, <s> s, not met on time`"; check 3 takes that line for a suite with `timedOut`.
- Otherwise sound: suite ids, caps (12,590 and 15,915 s), the K3 to K7 comparison (shapes of kpi.json agree), hold mode of K4 (it finds the six migrations by itself). `standby` was red for a list of roles, repaired in main and merged (TS7E-F3).

**TS7ES13**
- **F23. 13:18, 20 · opening the region misses this track's variables.** After 06b `regionsOffered` leaves out a region without endpoint or key. The runbook's "Open the North American region" (RUNBOOK:3417, steps 3 and 6) and item 9.TS7B-1 do not name them, so `regions:set --open true` succeeds and nobody is offered the region. The section's end also says "every request still reads the EU platform database until track TS7E". Change: add below that section what TS7E needs on the regional, the EU client and the admin project before step 8, and that the sentence ends with `REGION_READS=copies`.
- **F24. 13:18 "The home database was restored" · a tenant deleted since the backup comes back.** Read: the round marks tenants that exist (02a, `region_reconcile_mark`), so no `removed` is sent again; `region:status` only lists "tenants only one side has". Change, add to the runbook: "for each id only the region has: as the migrator on the platform, `select platform.region_mark('<id>', 'removed', 'na')`" (3120 takes the region as given; the snapshot of an unknown tenant is `removed`), and try it once on the local target.
- Also: plan.json:1610 looks for five of the seven runbook headings. Add "The platform database was restored" and "A workspace is not finished".

**TS7ESVF: sound.** Paths and ids agree with ts7e-batch.mjs; it repairs only by cause.

## Gate limits
From the files of the running verify's log so far (1,180 files; sum of test times, 4 processors): 09 163 s of 1,200; 10a and 10b 79 s of 900; 11 930 s of 2,400; isolation 575 s of 1,800. None looks too tight (inferred: the log was incomplete, and imports come on top). Folders named in the gates exist, or are made by the steps.

## SPEC and KPIs
- Each of Q31.60 to Q31.72 has a step. KRG2, 3, 5, 6, 10: the measure fits the target. KRG4, 7, 11: F5, F10 to F12.
- Not on this machine's speed: KRG2, 3, 5 (10 s a call), 6, and 10 (250 deliveries a pass are enough, sender-scale.test.ts already demands 500). KRG11's second half is.
- Deploy line (notes:49): complete for migrations and variables.

## The design reading's 14 findings: who proves them
| # | Step and test | Open |
| --- | --- | --- |
| 1 session rules | 08a session-parity, session; 08b copies; 02c report-functions | - |
| 2 comes back | 03a store; 08b copies; 09 push (sign-out reaches the platform) | after a restore: F20 |
| 3 parts | 02b snapshot-functions (4,500, one removed); 03a store | - |
| 4 revocations | 02a queue-functions (4,500; late commit) | - |
| 5 marks | 01 triggers, marks | `truncate` is only written down (3120:14); both application roles are refused it (marks.test.ts:946) |
| 6 state in time | 03c `billingAt`; 07a copies-state | - |
| 7 removals wait | 02a order; 04 sender, sender-scale; 10a KRG4, KRG7 | F5, F10 |
| 8 `app.tenant_id` | 03a store, store-catalog; 03b; 03c search | - |
| 9 client role | 02a to 02c grants; 07b forged template; 11 threat model | the forged session: F19 |
| 10 envelope | 05 apply-route; 09 push; 04 (`200` with other content) | 10.2, one key pair per environment: **text only**, no test and no way to see it (F9) |
| 11 usage, quota | 03a rule 9; 03b store-usage; 07a; 08c; 09 | a move between regions: known limit in SPEC |
| 12 missing | 07c home-only; 07a (no copy: 404); 07b switch; 09 heartbeat | 12.5, rights after a restore: F20, F24 |
| 13 EU not harmed | 01 marks; 04 sender (variables unset, 0 statements); 03b K4 | - |
| 14 small | 03b housekeeping; 03a catalog; 02a codes; 02b named list; 06b setup | 14.1, comparing the region's tenants with the control plane's: **nobody** (F24); 14.2 Canada: text only, by design |

Not checked: the briefs 02a to 08c beyond their interfaces and "Done when"; whether 02a to 08c still change; run times after the merge of main.
