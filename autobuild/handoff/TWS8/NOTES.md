# TWS8: rulings and answers (31 December 2026)

## From the chain session, 21:26 UTC
- The clause of docs/contracts/permissions.md 6.1/6.2 is allowed (standing consent): reason in docs/DECISIONS.md, read in S03 by an independent agent, and part of the Fable review. The job's store has create, and find by e-mail or phone, nothing more.
- The page "Enquiries" is not needed for go-live. It is recorded as owed with TBLK2, TBLK3 and TBLK5 on the board's list; in docs/HUMAN_TODO.md only if a person must do something.
- Nothing a stranger sent may be lost without a person seeing it: a `suspect` form, an entry whose lead could not be made (`failed`) and one without a binding give the admins a notice with what was sent, as plain text, and how to accept or discard it, and are counted where staff look.
- When the binding finds nothing, the form still stores the entry and the admins get the notice.

How it is built (track session): the row of a notification holds identifiers only (notifications/notify.ts, design part 7, 2.4), and a copy would survive an erasure. So the text is NOT stored: the kind's `bodyDetail` (notifications/kinds.ts) reads the entry when the notice is opened, for a reader who still has the grant `customize`, plain text, cut to a stated length, the newest few and "and n more". Still at most one notice a day with a number (Q45.804). It must not leave in e-mail or push, which nobody can erase: if delivery would carry `bodyDetail`, those channels get the number only.

## From TWS1, 21:23 UTC
- All list lines: no objection. A tenant table also needs export-columns.ts and the restore's lists. Erasure lines run in key order: `entries` before `outcomes`.
- e2e/sites.spec.ts and `removeSite` are free for S06: keep one test and every assertion that is there; test:e2e stands at about 2,378 of 2,400 s.
- serve.ts, refusal `site_presentation_only` (about line 391): this track may change it. Only the BODY may differ, by Accept; place in the order, 403, no-store and the JSON for whoever accepts JSON stay. The page has the site app's usual headers, its text from the catalog, says nothing about why; a case for both; the independent review reads it.
- Do not take merge 12 (788bd8dbcf). Merge 13 (main 2efc83bb8f, restore rule 3811 to 3815) is being made. S11a and S11b add only files under tools/kpi; S12 may repair anything in sites/, TWS1 tells us if a signature changes.

## After the plan's second round, 31 December
- An entry whose lead could not be made stays `received` with an `error_code`; `failed` is only an end without a lead.
- `bodyDetail` goes into the instant e-mail, so S04 adds an optional `openDetail`, asked only in `notifications.list` for a reader with `customize`.
- Whole verify at S03, S06, S08: the track session runs `bash autobuild/handoff/TWS8/verify-run.sh <step>` between build and gate; `verify-check.sh` proves it.

## Decided for TWS8S01a after its first build (part of the step; for its builder and its reviewer)

1. **`personKeys` hangs on no secret of a process.** The website server has `SITES_SIGNING_KEY`, the client app and the worker have not, so an erasure or a match from there would find nothing, without an error; a changed key would have the same effect. The row holds the plain e-mail and phone for exactly as long as it holds the keys, so a secret protects nothing there. Make the key SHA-256 over a fixed label, the tenant's id, the kind (e-mail or phone) and the normalized value, as JSON (`JSON.stringify` of the parts, as `mac` does), without `counterKey`. Tests: the same keys with `SITES_SIGNING_KEY` alone, with `AUTH_SECRET` alone and with neither; other keys for another tenant. Every change that empties the answers empties the keys in the same statement, and the table refuses keys without answers: check it, add the check to 4510 if it is missing (4510 is not merged anywhere).
2. **The GIN index on `person_keys` goes**: row security keeps `&&` and `@>` out of an index for the app's role, so it costs writes and helps nobody. Say in a comment at the query how it reads (the tenant's rows), and measure once as `erp_client` with 365,000 entries of one tenant (a year at the day's limit); write the figure into the report. If it is over 200 ms, say so under "For the chain session:", with what you would do.
3. One line for each in docs/DECISIONS.md.

## To be written into briefs BETWEEN two steps (never while a step is open: the gate takes it for tampering)
- S03: every measurement of a look-up runs as `erp_client` after `analyze`, never as the superuser: row security keeps `&&`, `@>` of arrays and `@@` out of an index for the app's role. The `explain` stands in the report.
- S03, board order 1294: in part d the entry is read again under its lock; the text is in commit 97fb6b7ff6 (`git show 97fb6b7ff6:autobuild/steps/TWS8S03.md`).
- S03, S05: the keys of a person come from `personKeys` without a secret; no index on them.
- The look by key without an index: 62 to 126 ms over 365,000 entries with parallel workers, 261 to 272 ms in one process. Accepted: only the job and an erasure look, nobody waits. S03 measures part b as a whole (500 ms); if that is missed because of this, 4511 adds the two ordinary indexes named in TWS8S01a's report (0.1 ms).
- The text of those two indexes, from the report of S01a's second attempt (the script removes a report when a new attempt is issued): on `(tenant_id, (person_keys[1]))` and on `(tenant_id, (person_keys[2]))`, asked with `person_keys[1] = any($2) or person_keys[2] = any($2)`. Equality of texts is leakproof, so row security lets it into an index. Tried once as `erp_client` in a rolled-back transaction with 365,000 entries: both used, 0.1 ms.
- archive.test.ts (packages/server-admin): its cause IS known: it takes the time of the run and adds one and two hours, so it is red in the last two hours of a month (UTC).
- Attempts 1 and 2 of S01a reported no refused command.
- Before every gate the track session runs the step's first check itself and copies the report to its scratchpad.

## Two machines (offered to the chain session, 1 January 2027, 00:55 UTC; holds once it starts the second)
- Second machine, claude/final-build-tws8-f-b: S01b, S02. Here: S03, S05. Meeting before S04.
- When S01a is closed: replan here. S01b and S02 become one step that merges the other branch's reviewed head (covers what they covered); S03 depends on S01a alone; S04 on the merge and S05; the whole verify of S03 moves behind the merge (order 1263: after the third step). If no second machine starts, the plan stays as it is.
- 03:35 UTC: S01a closed at cc18ecabdb. The plan now has 8 steps: S01a, S03, S05, S02m (the joint, after the merge of the second machine's reviewed head), S04, S06, S07, S08. The run files of the second machine (its plan.json, state.json) are never taken; its reports are. Main and TWS1's newer reviewed head are merged at S02m, not before.

## Ruling of the chain session, 1 January 2027, 06:24 UTC (written into S04 and both specs at 07:20 UTC)
- Q45.804 is corrected: **the phone decides only when the entry or the lead has no e-mail, or when both e-mails are the same; with two different e-mails a new lead is made.** Two leads for one person can result and are joined by hand. It holds for a lead that is there and for one that another entry is making.
- S04 changes `packages/server/src/sites/entries/{records,match}.ts` for it, with tests: both e-mails differ, one of the two missing, upper and lower case, several leads with the number. One plain line in docs/DECISIONS.md; autobuild/SPEC.md and autobuild/specs/TWS8/SPEC.md say the same.
- S04 shows on an entry that another lead has the same number, only to a reader who may see that lead and its number.
- S04 shows entries whose search for a lead has not finished (`lead_search`) among those that wait.
- 07:15 UTC, for S05: the check entry by an independent reviewer (done, b4f3424fcb); `leadKeys` allowed, with its tests; the ticket of packages/site/src/client/ticket.ts on a 429 is ours, built in S02m. All written into the briefs. S05 was replanned under its own id.
- 1 January 2027, 08:39 UTC, order 1420: chain E takes the track over. Everything for it: HANDOVER.md.
- 13:00 UTC, orders 1473 and 1479: the track stays with chain F. Main 5a021f0f7d merged (2b0ea2c34f), the short gate of order 1454 taken (59ac544988). Order of worth if the account gets tight: S02m, S04, S06, then the rest. Unfinished work is pushed every hour. No Fable here.
- 17:41 UTC, S02m: the whole verify was green, but the gate refused the step: its `protect` list forbade serve.ts and all migrations. Ruling of the chain session: both are allowed and the step is built again as TWS8S02n, with brief, checks and review word for word. Reason for serve.ts: the ruling of 09:18 asks for a page on the route's 429, and that limit stands in `aroundSite`. Reason for 3817: `site_entries` has a guard, so the rule of a restore must refuse it by name (packages/db/test/restore/rule.test.ts, with main since the merge); the number stands in the row of that function, so that a later one of another track is not undone by 4511.
- The run marks every step behind a blocked one as skipped for good, so S04, S06, S07 and S08 are now S04n, S06n, S07n and S08n: same briefs, same checks; only S04n's "Owns" also names job.ts and store.ts of the entries, and their pure package tests carry `package_tests` (order 1454).
- 16:11 UTC, order 1524: T12H takes `site_entries` into its own newer `rule_of_restore` (4588) if this track is in main first. If T12H lands before, 3817 must not go in as it is, for it would undo T12H's function: the change then gets a new number behind 4588, made from the newest body.
- For the merge at the closing: TWS1's repairs (52540888d9 on claude/final-build-tws1-f) change domains.ts, health.ts, host.ts, routes.ts and store.ts of packages/server/src/sites, and perhaps serve.ts; main stood at 13f5841fd8.

## 2 January 2027
- 01:30 UTC: S04n closed (9b6795e8e8). The script issued S06n at once; no agent was started for it before main was merged, so the merge lies inside S06n's range. The step's own changes begin AFTER the merge and the KWS8 files: `git diff <commit "TWS8: KWS8 of the second machine"> <built>`.
- Main cd920b8bac merged (TWS1's repairs, TWS12, TOF2, T12I, keepers 65 to 75): 28 files in conflict, nearly all lists that both sides grew. ab.mjs and its test are main's. The seams of a process are ours and `look` (register.test.ts). In the isolation world the live version is made by a yes now, no longer written by the migrator. TWS8's first merge line for docs/contracts/permissions.md became a change line, for a hash is a merge parent once.
- Order 1574 (from S06n on): a whole green GitHub run on exactly the commit that closes a step stands in place of its local package tests. The plan cannot be changed inside a step, so S06n keeps its local ones; S07n and S08n are changed openly by `pause` before S06n's closing gate, then `replan`, then `resume`. ci.yml runs only for a pull request or main, so the draft pull request is opened for it before S07n closes; it does not join the lane by that.
- Board 1555: TWS3's tenant 3818 names `site_consents` and `site_beacons` in `rule_of_restore`, from the body of 3816; T12H's 4588 does the like. Whoever lands second takes a new number and makes the function from the newest body, with every table of both.
- Once TWS3 is in main: a table that names a visitor (`site_entries`) needs its part in packages/server/src/sites/visits/keep.ts; a test is red without it.
- The chain session's ruling of 21:34: notices of new enquiries at most once an hour once the day is over its limit: built in S04n.
- S07n builds "the one waiting run that stands for all" of `sites.entries.tell` and measures it with many leads on a day over its limit: a condition before `sites.forms` goes on.
- KWS8 was built on the second machine (claude/final-build-tws8-f-2, a702e5a2de, on S04n before its review): seed 20270101 in 8 min 35 s, seed 424242 in 8 min 6 s, 1,000 histories each, all four figures 0; 23 planted faults seen (10 lost, 2 twice, 3 doubled, 4 changed, 4 traces). To be run again on the merged code by S06n. Two things it showed: after a withdrawal that is under way an entry may say `unknown` with its address cut; a withdrawal of advertising alone leaves the visitor and cuts the address (Q45.803).
- 2 January, S06n: the review found no fault and approved permissions.md 2.18. It added one test case (the number of a new lead is written in E.164), so the whole verify runs a third time before the closing gate.
- 12:20 UTC, S06n closed (115d80bae1). Of four whole verifies one was red by chance: packages/posts/test/stand-in/words.test.ts, repaired by keeper-82. Main 9b0cbaafe0 and keepers 81 to 83 joined (3db2ddf9cc): typecheck, lint, check and 43,401 tests green.
- Order 1657: see "The join" in HANDOVER.md.
- 13:00 UTC, the plan changed while the run was paused: S07t is new, the eleven shards of S07n and the verify-check of S08n gave way to run-check.sh. A run of a pull request tests its head merged with main, so run-check.sh also asks that the head holds the main of the moment the run began.
- 13:41 UTC, run 53300198289 of the draft (400): one red of all, our own erase-race.test.ts, "a booking released at the same time as the erasure": that both orders came up was left to milliseconds. Repaired in 9ca952ac93; the code was right.
- Order 1666 (chain E): see "Forgetting a visitor by the record" in HANDOVER.md. Goes into S07n's brief between S07t's closing gate and S07n (pause first).
- S07t built (9ef034b73c), review since 14:25 UTC. Run 53309590264 on it: all green but part-15-invoicing.test.ts, a chance red of main (repaired in keeper-84): it asked the change feed once while another file had a transaction open.
- 15:10 UTC: the account is at 95 percent: S07t is finished if its review and one run allow it, nothing new begins, no join with TWS3.
- 15:23 UTC: TWS3 landed (7f32f7bd38) while the last local checks of S07t ran. The draft conflicts with main, GitHub starts no run, and no join with TWS3 was to begin before the rest. S07t stays open, paused; HANDOVER.md says how it closes.
- run-check.sh tried on real runs: takes 53305916746 on its own code, refuses 53309590264 (one job red) and a changed file.
