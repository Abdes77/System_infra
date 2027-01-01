# Notes and rulings per step (working notes; newest state in HANDOVER.md)

## MERGE
NEXT MERGE OF MAIN (3dc414200 or newer; chain message 24 Dec 03:22, orders 198, 207):
- audit/schedule procedure tests need the new input calendarBusy; a closed fake gives the shared one back
- new limit webhooks.deliveries_month -> staff limit names (limit-names.ts, zeroMeaning) and `limits.names` in the catalog; new restore kinds; connectors/uses.ts
- leadIsTheirs(), afterAnswer() for sign-in mails (signup code mail?)
- known red on main, not ours: `node tools/checks/report.mjs` line kpi:k1:selftest: record it as main's own; if the gate cannot, tell the chain and wait
- sql-isolation.test.ts over 5 s with our two new tables (5981): do not touch, tell the chain (PR 174)
- bundle: chunk group may be in batch 4: measure main's first load again
After add-s12c and add-s13a at the pause: node protect-check.mjs, before replan (order 213)
- main 3dc414200: first load 331.47 kB (chain C)
Next merge (d156b873 or newer): tools/contract-frozen.json and the CONTRACT lines of docs/DECISIONS.md keep both sides.
CHAIN 24 Dec 06:40: main 6eb2b25d1 (PR 186; 188 to come ~07:10 repairs sso/entry.test.ts, red by chance). Brings: lint rule for unawaited promises for ALL code (repair, never silence); `create index concurrently` needs `if not exists`; test database rebuilt by itself at the start of a run; new chunk groups, first load ~311 kB (measure anew, report, raise nothing). After EVERY merge: (a) order 250: for each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines REMOVED from main's side: explain in the merge note or put back; (b) order 255: `fingerprint` in packages/server/test/isolation/world.ts is main's, whole; kpi:k1 only with --gate. 5982 checked again right before the commit; final content of 5980/5981/5982 in the Deploy line.
PLAN: land S05 and S11 on the old line, then PAUSE, merge main there, then join staff + customer trees on it and run shared verify 3 (so the closing merge is small).
JOINED TREE /home/user/tui08-j (24 Dec 06:52): 441bb39b9 = rehearsed merge of main 6eb2b25d1 (conflicts: page-data ours, audit.ts both, matrix.test.ts both lists, DECISIONS both; nothing of main's side removed; world.ts main's), ce08b872b = v2 base (signup.tsx: S14's form plus main's `void`), then staff S06-S09; typecheck ok, lint ok after a format. STILL TO JOIN: s13 tree (S12, S12b, S13, S13a, S15), s12c (after its review), s12d; then S05's review changes.
At the branch's merge of main: main's limit keys api.calls_month, api.keys_max, webhooks.deliveries_month need their names in admin.limitNames (in tui08-j's catalog; else apps/admin is red). webhooks.endpoints has none yet: S10.
MAIN now cc4631227: at the pause a real merge commit; fingerprint/world.ts main's whole; findings check; see chain 07:22.
Orders 284-288 (08:08): at the pause after S05 cherry-pick 6517794421 unchanged (dialog right-to-left, from claude/final-build-tui01) unless main has it (PR 199); S10 needs it (extend dialog in ar-XB). Closing report: one line on MoneyControl (which page saves money, how it waits). stripe-decimals export line: keep one.
ORDER 338 (12:45): after main holds PR 184, whole.ts refuses each platform/auth table with tenant_id/organization_id/reference_id without an entry in readFingerprint (world.ts, line of two strings) or a reason in NOT_COMPARED. Add entries for OUR 598x tables at that merge; never take a table out. Main at 12:43 = 615c860cc.
JOINED TREE node run 15:58: 9065 passed, 16 red: 2 inventory lists (repaired), rest time limits/side by side, all green alone. cross-cutting network:1 gave 403 once after two timeouts: must be green in the full verify.
FULL VERIFY report to chain: name the 16 reds of 15:58 run and the result now; name packages/db/test/resolve-tenant-domain.test.ts (10 s hook, main's) for the keeper.
K1 24 Dec 17:35-18:40: ours red twice (5, 6 cases), MAIN cc4631227 untouched red too on this machine (3 cases: TKNW2 attack 9, T10B case 3, and case 4 following it). Same speed both sides (T10B 4.5 vs 4.6 s, attack 9 4.6 vs 4.5, signin 11/12 3.27 vs 3.24). Logs .tmp/TUI08-k1-*.log. The step exception does NOT cover it (assertions; not 3 of 3 alone): ruling asked of chain. Never raise the 5 s.
CHAIN RULING 18:42 (order 381): chain runs K1 on tree 6ca554416 on its machine; exit 0 = counts for that tree. After verify: run scratchpad/proof.sh and report. Chain then reads the patch on the stronger model.
K1 COUNTS 18:50: chain's machine, tree 6ca554416: exit 0 in 236 s, 0 leaks, 3,456 cases, 123/123 tables, 294/294 procedures, 65/65 jobs. Ours beside it: red 5 and 6 (time limits and what followed). Stronger-model reading of the patch running at chain; findings must/should/note.
STRONG READING screens 19:05: STRONG-screens.md; must M1-M3, should S1-S5. Builders: client in tui08-us, admin in tui08-pl. Each reviewed by a fresh agent. Verify 4 (tree 6ca554416) is then only a finding run; a NEW full verify is needed after all repairs (also the server list, still coming). Notes to FINDINGS with owner: usage 0/0, joined text, plan description ar fallback, tax sentence, offer defaults in admin bundle. Not read by it: routes/plans/page, routes/trials/page, routes/limits/*, tenants/usage, detail, e2e bodies.
STRONG READING server 19:15: STRONG-server.md; MUST-1 (events.ts client_reference_id), N1 maybe MUST. Orders BRIEF-C.md (tui08-iv), BRIEF-D.md (tui08-e): start when the two page builders are done (at most two side by side). Then reviews, ONE full verify on a pruned database, land, push, chain runs K1.
VERIFY 4 GREEN 19:54: tree 6ca554416 (0429074ed), exit 0 in 4316 s, 85,818 passed, 62 skipped, 2180 files; tenants after 3783. resolve-tenant-domain green. New verify needed after the second reading's repairs.
PROOFS 20:01 sent: network:1 follows signin 11/12 (3 of 3); T10B 4 follows 3 when cut late (5000, 4000), not early.
PAGES CLIENT BUILT 20:15 5d060a16c tui08-us; M3 said not to exist (read, not run). Review running.
5987 is taken by BRIEF-C (billing_unmatched); BRIEF-D uses 5988 if needed. DEPLOY then 5980 to 5987.
PAGES STAFF BUILT 21:00 e4f38d555 tui08-pl; review running. Note for board: credits dialogs Waive/schedule (other track) have no same-staff check.
PAGES CLIENT REVIEWED 21:15 946681e78, joined; 4 sign-up repairs by the reviewer: second look running (a76ad99e58172be9c). M3 state does not exist (run). BOARD: closed trial = 404 everywhere, page says only "Something went wrong", picker still lists it, staff cannot reopen.
CLOSED WORKSPACE (chain 21:00): BRIEF-E.md; design silent -> owner question + default built. Start when a builder slot is free.
SIGNUP second look done 30f6222d8, joined; third reader running (fresh). e2e/signup.spec 3 of 4 under load: heading > 5 s: compare with 0429074ed when calm, nobody else on erp_e2e.
SERVER D BUILT 21:40 37eb7027f tui08-e (5988 tenant_own_plan); N1 was a MUST (run). Review running. DEPLOY 5980 to 5988.
PAYMENTS C BUILT 22:00 640fabfcf tui08-iv (5987 billing_unmatched, billing_current_subscriptions); review running. AT JOIN write: RUNBOOK release step names 5987 and what a new server does before it. Reviewer writes: RUNBOOK close by hand, still read-only; HUMAN_TODO 9.TUI08-1.
SIGNUP third reading 35224c975 joined: sign-in on the page (account-form.tsx, root.tsx): last independent look running, repairs only MUST. Tell chain: stronger look at these files. Findings: /login and invitation silent without network; picker 'no workspaces' to a payer.
SIGNUP page fourth look SHIP f9d0cc855, joined. Closed. Finding: totp without second-step page (HUMAN_TODO 12.T05-1 warned).
SERVER D REVIEWED 22:45 000c65bf7; 2 medium repaired by the reviewer (address behind proxies, plans without 5988). Finding for board: better-auth's per-address limit behind an appending proxy counts nothing (12.T12F-1).
PAYMENTS C REVIEWED 23:00 69a54b20e; reviewer repaired 3 (events.ts): last reader of joined server parts needed. DEPLOY: leave Stripe prices alone on release day; run 9.TUI08-1 (9),(10) before customers.
LAST SERVER READER running in tui08-iv on 126fe8960 (joined).
PAGES STAFF REVIEWED 23:15 85bd0a972. e2e plans-billing 34-41 s under load: measure alone. Board: support sign-in lacks the same-staff check (older).
CLOSED WORKSPACE BUILT 23:25 fdec59ca8 tui08-r16 (5989 removal_started_at, closed_tenants_of); question renamed C59P-3; review running. erp_test holds 5988/5989 of that tree: rebuilt at the verify. TUI01 sentence in report item 7.

## S05
S05: early review fixed ten faults in /home/user/tui08-s05; 253 tests, typecheck, lint, plans.spec 2/2 on the second run (first: 30 s limit under load 9; long test 18.5 s).
Open: setLimit/setFeature take no version (two staff on the same limit overwrite each other): name it as a deviation.
RULING 09:02 intake/decide/speed.test.ts: if red in verify 3b and no other new red: 3 times alone, NOTHING else running (no agent); figures into report + DECISIONS; counts if >= 2 of 3 green and GitHub's run is green. Red 3 of 3: stop, tell chain. Do not touch file. (Chain's own machine: ~1245 ms.)
settings.module.list: independent review PASS (09:0x), all other new procedures checked too; wording "like every other" -> "as get, set and reset do" when it lands (code comment + DECISIONS).
VERIFY 3b (tui08-j ed3991837): exit 1 in 3617 s, 84,721 passed, 1 failed (speed.test), 62 skipped. Alone 3x: 2087 red, 2155 red, 1930 green = ruling NOT met. A/B quiet: main 1772 1967 1888 1741, ours 1782 1740 1798 1812. Asked chain 10:44 whether it counts.

## S06
S06 (offers): trials.offers.end answers the row's current version; an open form must keep the version of the values it started from (S02 review).
S06 early review: five faults repaired in /home/user/tui08-s06, NOTHING RUN YET. After the shared verify: trials + page-data tests, apps/admin + i18n, typecheck, lint, check; the 4 new cases must fail without the repairs.
TO DO before landing: an offer past its date or used up shows "Active" with a copy button though signup refuses it: show "Expired" / "Used up", no copy button (from the fields the list already answers; time from the server's answer if it gives one).
S10: on the local stack the copied link has port 3001, the customers' app is on 3000.
STAFF TREE: /home/user/tui08-s09 = v2 + S06 + S07a + S08 + S09, all after their early reviews, NOTHING RUN since. Run there: biome check --write on changed files, apps/admin + i18n, typecheck, lint, check. S06 to S09 land from there. A named preset's reach cannot be seen (no staff procedure answers the number): report.
page-data.test.tsx (S04's report, 24 Dec): one case walks ALL pages inside one 5 s limit and hit 5,021 ms under load; each new page makes it worse. In the staff tree, before the next shared verify: one case per page (`it.each(PAGES)`), every expectation kept word for word, no limit raised; proof that the number of expectations is the same; the formal reviewer of the step it lands with (S06) judges it. Belongs to S06 (first staff step after the present shared verify).
S10: 30 s for the staff journey may not hold on a cold start (S04's reading 0.44-1.03 s per quick reading; plans-billing.spec 18.2 s cold, then 11.6/10.2/10.8).
SERVER REPAIR (worktree tui08-t6, builder a204b4acd0250be3e): guards filled by the server on every save of an offer; limits had been stored as a JSON STRING since T06B, so none ever held in a trial; same in plans.save description; migration 5984 heals rows. Needs independent review; lands as named change at a pause (S06's protect forbids server code). Deploy line then 5980 to 5984. DB defaults in 0640.
BUILT 24 Dec 13:12, commit eb4d85a1c in tui08-t6 (base 8c14632a2). Under review (worktree itself).
ORDER 367 (14:21): 5984 must run AGAIN after the last old server stopped. After the review of tui08-t6: builder a204b4acd0250be3e adds a named command that runs 5984's repair again (tested; staff read-only queries in RUNBOOK). DEPLOY LINE now: "migrations 5980 to 5985; then the new code everywhere; stop every old server; then run 5984 once more with <command>; check with the two read-only queries that no row has jsonb_typeof = 'string'". Keeper repairs the pool's JSON types by cause later; ::text::jsonb stays right.
REVIEWED 24 Dec 14:50, commit 6e9f9503d tui08-t6: right; 5984 lock order swapped (deadlock reproduced). Next: named command that runs 5984 again.
COMMAND: pnpm db:repair-5984 --target ... (packages/db/src/repair-5984.ts), commit 31421e5e4; in review by ad667df1196324728.
COMMAND REVIEWED 15:05, 6cf39d88b; joined.

## S07
S07a early review: four faults repaired in /home/user/tui08-s07 (local commit), NOTHING RUN. Sticky result box needs a look at desktop and 390 px. Left: setPlan and single overrides take no version (server); /plans not guarded by the restore check; ?tab=plan asks overrides.get twice.
TO DO in S07a when a builder is free (a22b0c1b57f5c2a9f): a limit of 0 does not block. packages/config/src/fair-use.ts: 0 = NO limit for limit.records.count, storage, AI tokens per month; 0 = the built-in default for the rate, import and other keys. Staff who type 0 expect "blocked". Say it at the field and in the row, in the plan's drawer (S05's limit-names.ts, plan-limits.tsx) and the customer's plan tab, read from FAIR_USE, never copied. Check that the customer's usage page (S11) shows 0 as "no limit" (limits.usage answers it?).
S07b reviewed 24 Dec 04:45 (worktree tui08-s07b = STAFF TREE now, S06-S09+S07b). To run: check, e2e overrides.spec. page-data: walk + app load in beforeAll (4.4 s compile). Open: boundary question uses the staff computer's clock; SQL '1 day' in session time zone vs 24 h.
FORMAL REVIEW done 24 Dec 13:25, commit 498cb8fab tui08-r7b: join. overrides.spec 5/5, 3/3.
GRACE REPAIR (24 Dec): fixed grace_until/shut_until outlive the payment; built in tui08-gr on t6, migration 5985; own independent review; lands with the trial limits change.
CHAIN's conditions for 5985's REVIEW: a customer who pays keeps a date in the future set in advance when nothing was owed; paid and failed again months later = full grace period; still in debt keeps the date staff gave. Test the migration through `pnpm db:migrate`.
ORDER 358: tell the chain when 5984 and the two casts are REVIEWED (board waits for that word).
S07a FORMAL REVIEW done 24 Dec 13:45, commit f8bd41b1f tui08-r7a. Keep exports REFUSALS, useReadNow of stage-form.tsx. Open low: the plan question does not name the plan's setting preset (S09).
JOINED TREE tui08-k: staff-page.tsx tabbable() faster (350/350 same answers), billing-policies pointer case split; both land with the named server change or S07a; reviewer to read. Speed to be measured on a quiet machine; page-data.test 'beforeAll' see output.
5985 BUILT 14:22 (tui08-gr, uncommitted, builder ada5a127a0a4779b8): trigger tenant_billing_clock_stopped; now adding: dates before a new debt's start end at the clock's start. Known limits: trials.extend past a stored shut date; an extra paid invoice stops the clock.
5985 BUILT, commit cc0286708 tui08-gr (base eb4d85a1c); under review 14:45.
5985 REVIEWED 15:15, fc1c047b5, joined. OPEN SERVER REPAIR (S12c, serious): a paid one-off invoice without subscription, or any extra paid invoice, stops the overdue clock without asking Stripe; invoiceEvent in billing/events.ts must ask Stripe before stopping a running clock. Limit 1 (trials.extend past a stored shut date closes the workspace for good, 30 days early): staff dialog/ server should refuse or clear: decide.
INVOICE REPAIR BUILT 16:35 59e3704c8 tui08-iv; review by a77e49414e910a0dd. HUMAN_TODO: live Stripe key must be able to list invoices and subscriptions.
INVOICE REPAIR REVIEWED 17:00 c61b55d14; reviewer added invoice.voided + subscription update as openers: second look by ac7533cf8349241e4. DEPLOY: add invoice.voided to the Stripe endpoint's events; key rights. HUMAN_TODO item renumbered 1.TUI08-8 (pl has -6,-7).
SECOND LOOK done 17:15 c145ec0dd, joined.

## S08
S08: early review repaired five faults (local commit in tui08-s08), nothing run. S09 is based on the commit BEFORE the review: join them. Small: usage range over 366 days gives 'Try again' that cannot help; db.concurrent may count twice (HUMAN_TODO 12.T06C-5).
FORMAL REVIEW done 24 Dec 12:50, commit in tui08-r8 (usage.tsx: TableBox, bad range text). To join into tui08-k. Watch: 'without a pointer' cases of billing-policies.test.tsx and trials.test.tsx run 6-8 s under load: measure alone, split if near 5 s.

## S09
STAFF TREE: /home/user/tui08-s09 = v2 + S06 + S07a + S08 + S09, all after their early reviews, NOTHING RUN since. Run there: biome check --write on changed files, apps/admin + i18n, typecheck, lint, check. S06 to S09 land from there. A named preset's reach cannot be seen (no staff procedure answers the number): report.
From S03's review: a reset by a new key does not call onShapeChange([]): the page must drop that field's held problems itself, else Save stays blocked. Check S09 (value-form.tsx) and S15 (form.tsx) with a test: type a wrong shape, reset, type a right value, Save works.
STAFF TREE green 24 Dec: 403/403, typecheck, lint, check. Not looked at: any screen in a browser.
From S04's formal review: every page's save returns its promise and clears the old problem before it starts (a page that starts late can send twice otherwise). Check S05, S06, S07b, S08, S09 in the staff tree before the shared verify.
FORMAL REVIEW done 24 Dec 13:14, commit 7d47c9ded in tui08-r9: join. Open: settings-registry sends code 'custom' instead of duplicate/single_line, so those field texts never show (S15 too): name to chain. billing-policies.test 'works without a pointer' ~5.2 s loaded: split before verify 4.

## S10
S10 written in tui08-s10 (committed), NOTHING RUN; est. 29 of 30 s. Runs: hand-back list (biome; browser project; journey cold+warm; older staff specs incl. overrides.spec; sticky box look at 1600 and 390; then full suite in three parts). Reviewer judges the new biome-ignore in plans/page.tsx. plan-pages.ts: export part(); a page without main must fail, not pass unchecked (from S16).
FORMAL REVIEW S10,S12b,S16 done 15:55, 210b16f90 tui08-r16; gate's 30 s sum is exceeded.
CHAIN 16:14: never raise the 30 s limit; if shortening would drop a check, keep the check and SPLIT the journey instead. (The gate adds all tests of a file: a split into two spec files would each be measured.)
JOURNEYS SHORTENED 17:10 0c20f46b9: cold 33-46 s, warm 26-34 s, never quiet. Measure ALONE before gate; over 30 -> ask chain (warm measure = 'added to the suite').
QUIET 17:34: staff 39.0 (first, cold cache), 29.7; customer 28.8, 28.3. Gate S10: run the file once before (warm transform cache), alone.

## S11
S11 early review: five faults fixed in /home/user/tui08-pre4 (nothing run). TUI08S11.patch holds them; run pnpm i18n:test-language first.
Land over the finished S03 (its fixes are newer than this worktree's base commit).
QU08.8 "not measured is said, never shown as 0": limits.status never sends null although its contract allows it. Default taken:
 in packages/server/src/procedures/limits.ts only, `used: null` when a quota that is not a month's sum has no measured row.
 A month's sum without a row stays 0 (nothing was counted). usedOf and checkQuota (what refuses) stay as they are.
 Needs a server test, a DECISIONS line, and an existing test must not be loosened: if one asserts 0 for this case, stop and say so.
Links to /settings/modules open "not found" until S15: S11 shows no link to it; S15 adds the link with the page.
Second pass done: 287/287, typecheck, lint ok. Server change for null NOT made (status.test.ts:217 expects 0); DECISIONS line written. access-problems.ts is also in S14's patch: keep one.
Landing: bundle:report showed the client's first load at 325.16 kB, over this track's own 320 (limit 350): find what S11/S14 put into the first load. Baseline before: read facts/baseline.md.
S11 lands with S11-router.tsx, S11-en.json, S11-ar-XB.json (first load 322.65 kB, 29 files, without S14) AND apps/client/test/access-problems.ts. usage.tsx from tui08-v2. S14 lands after S12 and S12c.
FORMAL REVIEW done 24 Dec 14:30, commit 3b5548006 tui08-r11. Watch page-data-builder, shell-feed, signup-offer-link (load).

## S12a
S12a: reviewer's repairs in /home/user/tui08-s12a, uncommitted, NOT RUN (list in its hand-back: db:migrate, checkout-once, billing/billing-stage/signup/api-contract/db platform, isolation/fleet/stripe-mock/db, typecheck, lint, check; prove new cases fail on HEAD's sources).
At landing: a FRESH Opus reviewer (neither abdad7e60e3e6055c nor the builder). Send chain the fields of billing_unattached for TUI19.
HUMAN_TODO line: enable bank debit at Stripe only after the open point (a) is closed.
Deploy line: migrations 5980, 5981 before the code.
ALERT SHAPES (send to the chain session after the runs):
billing_duplicate: rule billing_duplicate; code billing_duplicate (kind second_checkout) or billing_duplicate_late (kind late_payment); key billing_duplicate:<duplicateSubscriptionId>; subject tenant/tenantId; params tenantId, keptSubscriptionId, duplicateSubscriptionId, invoiceId (id or none; for late_payment from subscription.updated Stripe's latest invoice, may not be the paid one), kind second_checkout|late_payment (fixed at opening), state not_cancelled_yet (critical) | cancelled (warning, stays open) | kept (resolved).
billing_unattached: rule and code; key billing_unattached:<subscriptionId>; subject tenant; critical; params tenantId, subscriptionId, invoiceId (id or none), reason workspace_closed|other_customer|customer_of_another_workspace; resolves when attached or cancelled by the webhook; if staff cancel in Stripe it stays open, acknowledge only.
Neither mailed.
5981 is being folded into 5980. Kept test databases must be rebuilt after any run of S12a.

## S12c
S12c: written in /home/user/tui08-s12c (local commit), NOTHING RUN; list of runs in the builder's hand-back (a390fffeb47838d20). Migration 5981. Review started.
SERVER TREE: /home/user/tui08-s12c = e8e712abd + plan + S12a + S12c, both after their early reviews, NOTHING RUN since. Rebuild erp_test and the multi/moved databases first. Test S12a and S12c together there; S12a lands from commit 6ed43ad2d plus fixes the runs find in its files (a repair of cancelDuplicate, S12a's code, is in S12c's commit).
Runs: db:migrate; typecheck, lint, check; server billing, billing-stage, signup, api-contract, db platform; isolation, auth, db/test, server-admin fleet + restore; e2e signup.spec; new cases fail on old code.
Third alert for TUI19: billing_unprovisioned (paid signup whose workspace cannot be made; address_taken | failed; resolves once the workspace exists).
Open: two signups of one person for one address: both paid, the second only an alert. Fresh reviewer at landing (sign-up code).
RUNS 24 Dec 04:30 green in tui08-s12c (after repairs A: customer read before the look for another subscription; B: cancelDuplicate looks twice in S12a alone). S12a alone: S12a-final.patch on 47c6cd2a7. Weak: `payment_failed` "dies right after" fails on step count, not effect. Three older cases that also fail on eb9382a68: reason not looked at. To be merged into tui08-s13 after S13a's builder is done there.
CHAIN 04:32, before S12c closes: (a) payment_failed "server dies right after" tests the EFFECT: applied exactly once after the restart, state right (reviewer a8d3437185a346aeb has it as point 7). (b) HUMAN_TODO in plain words: what staff do on billing_unprovisioned / address_taken (refund by hand, whom to tell); owner's list: that refund is not automatic. (c) Deploy line: migrations 5980+5981 first, then the code, no old server left running once applied (an old one can lose a failed event or keep two subscriptions).
CHAIN 04:32: S04, S05, S11 close on the line of 3113935c6; each report says in one line that page-data.test.tsx changed after it (one case per page, every expectation kept). A page alone near 5 s: tell the chain which.
FRESH REVIEW done 24 Dec 07:55 (commit in tui08-s12c). Not yet removed parts (resume a8d3437185a346aeb after the verify): audit lock, written-row look, cancelled-trace return; clock and old-event rules in events.ts; recording first; settling as kept; idempotency key parts, 409, 404, race 8, overdue and expiry rules; signup.status limits and finish; 5980 version/current/settle checks; 5981 paid, ended, mark, trigger, seen, foreign-tenant, plan checks. Reordered "dies right after" test not rerun on the old sources.
HUMAN_TODO: 1.TUI08-3 stands twice (S12c: address_taken steps; S13a: yearly plan): renumber when joined. KNOWN LIMIT to the chain: billing.change saves without the state check: a cancellation in the same instant could be overwritten (older code).
REVIEW FINISHED 24 Dec 13:20 (commit 67bc189d5 tui08-ra), join.

## S12d
CHAIN 04:47: 5982 accepted (free on origin/main 70fff32f and all branches, checked 24 Dec 04:50; check again before the commit). In DECISIONS the reason: a cancelled Stripe subscription is final, so a billing_duplicate closed by hand never opens as not_cancelled_yet, anew only after kept; test: a late event for the cancelled subscription after the hand-close leaves it closed and WRITES NOTHING ("closed by hand, the event again opens nothing" exists: check it also asserts nothing written). New reason reopens (workspace_closed -> other_customer): test exists. S13a: HUMAN_TODO line "checked against Stripe's pages only, not against a real call" stays until the hosted check. S04/S05/S11 reports: name the hook's default limit (vitest browser default).
To review after a8d3437185a346aeb is done: merge its changes, rebuild nothing unless 5980/5981 changed; 5982 is applied by the first pnpm test.
24 Dec 08:0x: S12d newest state = tui08-k (export in server-admin/src/index.ts removed; tui08-s12d is OLD, never land from it). NOT RUN there: typecheck, lint, server-admin/test/fleet, billing/events-again.
FRESH REVIEW, reading round done 24 Dec 09:10 (reviewer a8b67432b1bb4e2e3, resume for runs; 15 removals listed in its hand-back): 5982 now compares subscriptionId too (serious: second payment of the same signup was silent after the first was closed by hand). Contract unchanged; tell TUI19: put "no name, e-mail or card number" beside the note.
KNOWN LIMIT (default: keep, name in the report and to the chain; no new scope): billing_duplicate/_late `not_cancelled_yet` and billing_unprovisioned `failed` can stay open for good after staff cancelled by hand (events.ts secondInEvent returns `over` without settling the trace); acknowledge only. Two unprovisioned subscriptions of one signup share one alert, which names the latest.
FORMAL REVIEW accepted 24 Dec 13:00, commit 84af218f7cabba48a543ed8d007862c666771523 (tui08-rd, holds rb too): join.

## S12
S12: early review fixed six faults in /home/user/tui08-s12 (430 tests, nonpayment.spec 3/3). NOT TO BE LANDED before the double-charge gap (createTenantCheckout / attachTenantCheckout) is decided by the chain session (asked 24 Dec, 02:10).
CUSTOMER TREE: /home/user/tui08-s13 = v2 + S15 + S12 + S12-firstload + plan. S12 and S15 land from there.
24 Dec: S12 newest state = tui08-k: billing.status gets optional portal; one filled button per state; server/test/billing/procedures.test.ts toEqual gained portal:true (reviewer judges). NOT RUN. Open for report: subscription ended without self_service has no way to subscribe again on the page (was so before).
FORMAL REVIEW S12 + S13a last part done 24 Dec 14:40, commit 76553e8ed. OPEN serious: ended subscription without self_service cannot pay -> S12-subscribed.patch (server+contract).
ORDER 387 (15:43): nothing kept or waiting on the client may be shown/sent for another user; builder a6757f2e524a2e74a in tui08-us (kept.ts keyed by user, networkMode always in billing-page + admin default). Tell chain in one line: it was not covered before.
387 BUILT and joined d08f66e22; review in tui08-us with billing.status.subscribed.
JOINED REVIEW done 16:55 22d3a8461 (7 faults repaired). Known limits for report: free/outside-Stripe workspace is offered Add payment; unpaid + open page can charge twice (refund by hand); offline saves of other tracks' settings pages; one round trip user check.

## S12b
S12b: after its early review in /home/user/tui08-s12b (local commit), based on tui08-s13 BEFORE S13. NOTHING RUN. Join onto the customer tree.
TO DO with the runs: after an ended trial members read "Ask ... to update the payment details", though none exist: say "to add a payment" for that reason.
Report: records.chat.error.readOnly (another track) is wrong after an ended trial.

## S13a
RULINGS of the chain session (24 Dec 03:40) for the S13a builder (a2e5c6464505be2c2), after the review (ad59b548ce890f669):
1. always_invoice for every change between prices of different intervals, both ways, now. One function builds the parameter sets of preview and change; a test proves them equal. Do not set or change the billing mode. A citation of the reviewer against it wins: tell the chain.
2. Hosted check as its own numbered line (Claude's work, test mode): month to dearer year, month to cheaper year, year to month; what is invoiced at once and the next date against the preview. One line on the owner's list in plain words: do not publish a yearly plan beside a monthly one before check N has passed. Report whether main has public plans of different intervals in seed or catalog (if yes: tell the chain at once).
3. Currencies: three-decimal as the page says, else unchanged, never refused. Thirteen two-digit ones converted, page cited per group. Places outside (service credits ...): list with file and line to the chain, change none.
4. Citations with the date read in the step report.
S13a second review done 24 Dec 07:35 (41 parts removed, all red). NOT run: apps/client billing-change.test.tsx, typecheck, check, i18n on this state.
24 Dec 07:52: STRIPE-DEC-6 repaired (other currency refused; billing.plans marks otherCurrency), NOT RUN and not reviewed: to a reviewer after the runs; list in the builder's message = billing, billing-stage, isolation/billing, api-contract, i18n, client billing-change + billing-page, typecheck, lint, check.

## S13bc
S13b/S13c: briefs in worktrees tui08-s13b, tui08-s13c; plan by scratchpad/add-s13bc.mjs (after add-s13a, build paused). Builders not started (two builders run: S10, S16).
Chain 08:07: change of the seat-count test APPROVED on conditions (old set-up kept as new test); platform migrations 5980-5989 are TUI08's; Deploy line 5980 to 5983. Review of S13b judges that test change.
S13b HEAD in tui08-s13b after ruling; tui08-s13c is based on the older e6bda12cf: merge after its builder ends. erp dbs must be rebuilt (5983 changed).
READING ROUND 24 Dec 09:12 (reviewer ac7533cf8349241e4, resume for runs + 19 removals, listed in its hand-back): no high fault; repaired: movedOn in change.ts (cancellation between two previews). Seat-count test change judged RIGHT. Low, open, for the report: (a) after a stored 500 the next try says "updated in the meantime" once; (b) same change sent twice: one charge, two audit rows; (c) other event paths read Stripe with 80 s/2 retries instead of 10 s; (d) outdated comment in events-again.test.ts.
FORMAL REVIEW accepted 24 Dec 12:55, commit f695e0699a76acac6aeee085db25e2bf1db52128 (tui08-rb), join into tui08-k: 22 removals all red; parallel run 80 workspaces ok; low open (a),(b); nothing alerts staff about billing_event_failures (RUNBOOK query).

## S13
S13 after its early review in /home/user/tui08-s13 (local commit), NOTHING RUN. CUSTOMER TREE = tui08-s13; S12b to be joined from tui08-s12b.
Asked the chain session (24 Dec 03:28): previewChange says "due now 0" for month -> year (stripe.ts); HUF/ISK/UGX decimals at the Stripe border: step TUI08S13a?
CUSTOMER TREE green 24 Dec: 601/601, first load 323.3 (limit 323.48), typecheck, lint, check. Not run: server, browser. S13 needs one export in packages/blocks/src/fields/index.ts (protected: amend). access-problems.ts names a wrapped button by its label: formal reviewer to judge it is no loosening.
FORMAL REVIEW done 24 Dec 14:40, commit 40ce77c0a tui08-r13 (networkMode always on preview/change). Open: formatMoney shows RSD (and like) without decimals = less than charged; page-data-chunks slow; checkout/portal networkMode (S12).
FOR CHAIN at closing: apps/admin/src/routes/credits/queries.ts line 64 divides by the BROWSER's digits: in Chromium RSD shows 100 times too much (credits, not ours).

## S14
S14 early review (read only, nothing run): six faults fixed in /home/user/tui08-pre3; TUI08S14.patch holds them.
When landing: run signup-offer.test.tsx first, then the list in the brief.
Still to do by the builder:
 a) an offer code in the address that reads as JSON (true, null, 1e10, long digits) is lost or altered by the router: read the raw text, with a test
 b) SignupPending has no role="status"
 c) back from payment through the browser cache may leave the button disabled (as before this step): check, fix if inside the screen
Order 160: one test with oRPC's link faked under the real client where the page shows success after a call.
Second pass done: 55/55, apps/client 303/303, typecheck and lint ok. FOR THE FORMAL REVIEW: router.tsx now has app-wide parseSearch/stringifySearch (only ?offer= differs): every other address must read and write as before (saved views, filters, JSON values); prove it with a test over the existing routes' search values.
Landing: bundle:report showed the client's first load at 325.16 kB, over this track's own 320 (limit 350): find what S11/S14 put into the first load. Baseline before: read facts/baseline.md.
FORMAL REVIEW done 24 Dec 14:20, commit 54101ddca tui08-r14. Open: page-data-chunks (client) over 5 s under load; signup.start accepts retired/non-public plans and ignores seat bounds (server, older).
OPEN FOR CLOSING REPORT + docs/HUMAN_TODO.md (told to the chain 14:25): signup.start takes retired/non-public plans and ignores the plan's seat bounds; billing.checkout checks both. Not repaired by us (signup code, older, no new scope) unless the chain orders it.
RULING 14:20 (chain): REPAIR signup.start in our branch as a named change (worktree tui08-pl): retired refused; seats outside bounds refused; one shared function with billing.checkout + comparing test; non-public = as checkout today + owner question in docs/OPEN_QUESTIONS.md; own refusal codes/texts, refused signup creates NOTHING; price always the plan's current one. Own independent review, FABLE_OWED line; no migration without saying so first. Tell the chain the commit and what checkout does for a non-public plan. Order 317 lifted "no new scope" of 293.
RULING 14:21: (a) default plan not public/active = clear failure + staff alert, never another plan; doctor/start-up line if nothing guarantees it. (b) valid offer code opens ONLY the non-public plan it names; retired refused even with code unless deliberate today. Builder aa61a072b4d4e6b38.
14:26: signup repair needs migration 5986 (platform_api.plan_by_offer); chain told, building in tui08-pl. Prospect offers open their plan by my default (one condition). Known limits: first payment page of a restarted signup stays payable; last place of an offer can go to two.
AGREED 14:24 by chain; conditions for the REVIEW of 5986: plant each case of plan_by_offer as "answers" -> red; no other column; no oracle beyond signup; rate limit named; prospect only for the same normalised address and nothing effective before the address is confirmed; `pnpm kpi:k1 --gate` exit 0 with the function in the isolation inputs; price refusal leaves no row; FABLE_OWED line. DEPLOY: "5980 to 5986 first; new code; stop every old server; run 5984 again; the two read-only checks".
5986 BUILT 16:25, 64b849cfc tui08-pl (base 95c030c47); in review. Second function signup_plan_by_offer.
RULING 16:14: both additions of 5986 OK with conditions (own signup id only; rate limit counts every start with a code, before the plan is looked up). Finding for board if signup.start without a code has no limit.
5986 REVIEWED 5d3b3c7bc, joined; k1 --gate still owed. Report lines: checkout for existing workspaces can use a price up to 5 min old; limits per server process; new server before 5986: private/unknown plan gives 500.

## S15
S15 pre-build in /home/user/tui08-s15 (local commit), NOTHING RUN; early review started. After S12 on the branch: navigation/router may conflict; first load to be measured with S12+S14.
Early review: six faults repaired (local commit), nothing run. Leaving with unsaved changes drops them without a question: the client has no guard anywhere (report as open). A staff preset reads "From your plan".
SETTINGS: 'sensitive' declared settings are hidden only from the audit; settings.module answers their value to the page (no such setting exists today). Closing report + DECISIONS: a module must not declare a secret as a setting.
CUSTOMER TREE: /home/user/tui08-s13 = v2 + S15 + S12 + S12-firstload + plan. S12 and S15 land from there.
From S03's review: a reset by a new key does not call onShapeChange([]): the page must drop that field's held problems itself, else Save stays blocked. Check S09 (value-form.tsx) and S15 (form.tsx) with a test: type a wrong shape, reset, type a right value, Save works.
FORMAL REVIEW done 24 Dec 14:55, commit e194bcd7a tui08-r15. Open: S09's form with an over-size value not looked at; settings 'custom' codes.

## S16
S16 written in tui08-s16 (committed there), NOTHING RUN. Est. 29 s of 30 (at risk). Journey e2e/plan-and-settings.spec.ts.
Repairs in it: language switch + main on /signup and /done; member search 44 px; names for webhook/API-key quotas on the usage page.
OPEN: (a) in a trial /billing shows TWO filled buttons and "Open the payment page" can only answer "no payment page yet" -> S12's page: repair there before landing (hide it until there is something to manage). (b) speed table may scroll sideways at 390 px in ar-XB. (c) plan-pages.ts: export part(); warn/fail when a page has no main (sizes would pass unchecked) -> S10.
To run: list in the builder's hand-back (biome, typecheck, lint, check, 3 component files, browser project, journey alone on fresh db, signup+nonpayment, seats+navigation, a11y/client, bundle:report).
FORMAL REVIEW S10,S12b,S16 done 15:55, 210b16f90 tui08-r16; gate's 30 s sum is exceeded.
