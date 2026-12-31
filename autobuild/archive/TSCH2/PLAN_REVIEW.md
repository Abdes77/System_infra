# Plan review of track TSCH2

One round (18 December 2026). Three read-only critics, all on `opus` at `high` (no Fable: the
completeness critic that would have run on `fable` ran on `opus`, CHAIN.md "Fable reviews wait for
the owner"): completeness and architecture; step design; model, effort and cost. They returned 8
MUST and 25 SHOULD findings in total, merged into the 33 items below with the orchestrator's
decisions. The planning agent applied all of them (27 as written, 6 differently, reasons below);
`node autobuild/ab.mjs validate`: 0 errors, 0 warnings. A second round was not needed.

## Applied differently
- 2: S05b split into S05b (tools, offered slots, KS3) and S05c (prompt part, version rule
  `<base>:schedule.<8 hex>`, `runReply` case); tool providers in `inbox/ai/tools/providers.ts`
  through TINB3's `extra` hook.
- 6: calendly's private `plainLine` moves to `packages/scheduling/src/text.ts`; only `defang` and the
  angle-bracket replacement are ported (`inertLine`); `print/email.ts` untouched.
- 10: the sync job listens to `schedule.calendars.changed`, emitted by `connect` and `choose`.
- 19: the restore-lock test replays `writeHold`'s own LOCK and INSERT statements (no server-admin
  test imports `packages/server/src`); time growth read from the report, at most 20 s.
- 23: new test time per step is recorded in the report (budget about 15 s; over it a FINDINGS line
  and bounded cases), not a hard check, so no builder is pushed to drop cases.
- 31: S10 runs after S09 and writes "not run" for a missing reading.

## Items (full text)
## AI tools (S05b)
1. MUST. `book_meeting` and `cancel_meeting` write real bookings during `inboxModelTurn`, before the guard, and in draft mode. Decided: offer those two tools only when `claim.aiMode === 'auto'`; draft mode gets `offer_times` at most. Decided: when the guard then fails (turn becomes handoff), a booking made in that turn is cancelled through `cancelBooking` (fail closed) and the handoff note names it; a cancel made in that turn stays (customer asked). KS3 cases for draft mode and guard failure; attack 13 extended to draft mode.
2. SHOULD. Split S05b: (i) tools + `offeredSlots` persistence + KS3 through `decideTurn`; (ii) prompt part + prompt-version rule (define it: e.g. base version plus a suffix per optional part present) + the `runReply` case. Make the extra tools a small composable list of named providers merged in `decideTurn`, so TINB4/TKNW2's own additions merge without conflict — keep that change minimal and inside TINB3's existing hook.
3. SHOULD. KS3 case: offer → a manual booking takes the offered slot → `book_meeting` refused → `offer_times` again → book; ends within `stepCountIs(6)`; `offeredSlots` is the last offer.
4. MUST. Nothing proves an AI booking gets its calendar event: add one KS3 case that runs `schedule.calendars.sync` after `book_meeting` and after `cancel_meeting` against the fake (one create, one delete), and a KS4 case with a `source: 'ai'` hold made through `bookSlot`.

## Sync job and events (S04)
5. MUST. Per-hold failures that are not transient (`schedule_calendar_event_deleted`, a 400/404 on create, refused create) are unspecified and can starve the 20-writes batch forever. Decided: additive migration `3733` `schedule_holds.calendar_error_code` (or fold into S01's migrations if S01 has not run — it has not: put it in S01); a non-transient per-hold error stores its code, the hold leaves selection; selection is ordered (`created_at`, id). Tests: 21 holds, first 20 fail permanently, the 21st still gets its event; the event-deleted path.
6. MUST. Duplicate `plainLine`: main has it in `packages/server/src/print/email.ts:46` (exported) and privately in `packages/server/src/schedule/calendly-events.ts:138`. Do not port a third copy: move calendly's into one shared schedule text helper, port only `defang` and the angle-bracket replacement into it, use it for both. DECISIONS "reuse existing plainLine instead of port"; update S07a attack 11 and S10's THIRD_PARTY list.
7. SHOULD. Own events read back as busy: the busy sync leaves out the system's own events (Google: id derived from the booking id; Microsoft: an extended property set at create) — the hold already blocks that time. This also covers events orphaned by a tenant restore (holds are `restore`, `schedule_calendars` is `keep`) or a `choose`/`connect` of another calendar. S10: RUNBOOK and DECISIONS lines on calendar events left behind after a restore or calendar change (deleted by hand; no automatic cleanup in this track unless cheap).
8. SHOULD. `calendarBusy` becomes a required `readonly Interval[]` input of `scheduleSlots`/`bookSlot`/`scheduleSearch` (callers pass `[]` explicitly), so a caller cannot silently ignore the calendar.
9. SHOULD. Name exactly the fields copied to the outside calendar (title, customer name, phone/email; no lead report, no unbound field), read through the record store; test that a value in any other field never reaches the fake.
10. SHOULD. `choose`/`connect` clear `busy_cache`, leaving up to 300 s with no spans. The S04 job also subscribes to a topic (e.g. `schedule.calendars.changed`) emitted by S06's `connect`/`choose` `commitChange`; S06 test: `choose` → `runJobsUntilIdle` → cache filled → busy slot not offered.

## Connectors (S02, S03)
11. MUST. Remove both live checks with `needs_env` (`pnpm test:live schedule-google` / `schedule-microsoft`): no live third-party calls with real keys by the build. Keep the skip-line checks, the live test files and the HUMAN_TODO lines.
12. SHOULD. Pure ported code (`normalizeGoogleEvent`, Graph `statusOf`/`allDayDate`/`normalizeGraphEvent`, `defang`) goes in `packages/scheduling/src/calendars/*` with fast unit tests there (part-37 M1); only provider wiring stays in the server. Narrow the `packages/scheduling/test` protect entry to TSCH's existing files so new test files can be added.
13. SHOULD. Negative tests on the outgoing-call boundary. S02: calendarId with `/`, `..`, `?`, `#`, `%2F` stays one encoded path segment on the fixed host; 501 chars refused; pageToken of 2,049 chars or containing `&x=` refused or encoded. S03: a nextLink on a foreign host refused; a skiptoken with `&`/`#`.
14. SHOULD (S03 stays sonnet/high only if): write into the brief what a repeated `create_event` answers when the earlier `transactionId` event was deleted/cancelled (same as Google: `schedule_calendar_event_deleted`) and how `get_event` maps `isCancelled`. If you cannot pin both down, move S03 to opus/medium.
15. SHOULD. Labels go in `en.json` and the test language is regenerated with `pnpm i18n:test-language`; never hand-edit `packages/i18n/locales/ar-XB.json`.

## Procedures (S06)
16. MUST. Decided: keep grant `customize` on the procedures (Q37.54), but `schedule.calendars.connect`'s handler also requires `config.edit.workflows` and feature `connectors.oauth` before `startOAuthFlow` (same as `connections.oauth.start`); a member with `customize` only gets FORBIDDEN and nothing is written (test). The reviewer checks it, it does not decide it. Effort high (was medium).
17. SHOULD. Billing-stage: "add `schedule.calendars.list` to the read-procedure list in `packages/server/test/billing-stage/matrix.test.ts` (lines ~142–143)"; in the read-only stage `list` answers `calendars: null` without a vendor call failing.

## Restore lock (S07b)
18. SHOULD. Opus at xhigh with a `why` (intricate lock-order repair in a shared transaction).
19. SHOULD. Case 3 ("tenant without schedule tables") cannot exist: restate as "a `lockBeforeSwap` flag on a manifest table that does not exist live is skipped", injected through `ctx.manifest`. Name the helpers for case 1: `bindSchedule` (`packages/server/src/schedule/binding.ts`) and `writeHold` (`packages/server/src/schedule/holds.ts`); say importing from `packages/server/src` in a server-admin test is allowed if other server-admin tests do (check). Cases 1 and 2 share one added tenant, staged once, and run only the swapping phase, not a whole restore run; a check that the file's duration grew by at most ~20 s.

## Integrity, protect, checks
20. MUST. Protect gaps: add to `protect` of S04–S07b as they apply: `packages/server/test/procedures/schedule.test.ts`, `packages/server/test/isolation/{jobs,procedures}.test.ts`, `packages/server/test/billing-stage/{read-only-display,unclassified}.test.ts`; S07a protects `google-calendar.test.ts`, `microsoft-calendar.test.ts`; S07b protects `packages/server-admin/test/restore` except `swap.test.ts` and `swap-support.ts`.
21. MUST. Shallow checkout: every `git diff origin/main...` check gets `git fetch -q origin main && { [ "$(git rev-parse --is-shallow-repository)" = false ] || git fetch -q --unshallow origin; } && git merge-base origin/main HEAD >/dev/null && git diff --quiet origin/main...HEAD -- e2e` (same shape for the apps/UI check); the `frozen.mjs --reviewed` check gets the same unshallow prefix.
22. SHOULD. S07a case count: `test $(grep -oE "it\(['\"]TSCH2 attack [0-9]+:" packages/server/test/isolation/schedule.test.ts | sort -u | wc -l) -ge 14` (adjust the file path to the real one).

## Verify time and cost
23. MUST. `pnpm verify` sits near/over its 1,000 s limit on 4 CPUs. Do NOT raise the limit or pause: the owner's "Keep going" rule says a timed-out gate is simply run again and timings near a limit go to FINDINGS. Give each test-adding step a "Done when" item: the new test files' durations (vitest JSON reporter) and a per-step budget (about 15 s total new test time), recorded in the report; over the budget → a FINDINGS line and a bounded case, never a dropped one. Where cheap, make it a check reading the vitest JSON duration.
24. SHOULD. Checks list only new or changed test files, not whole folders verify just ran; drop K1 from S05b (it adds no table/procedure/job). S01: K4 runs at the gate only; the builder's Done-when keeps the narrow table tests.
25. MUST/SHOULD. S09: set `"skip_verify": true` (it has its own checks and review) so verify does not run three times; the builder runs `accept:run` once and the gate does not repeat a 75-minute run needlessly (design the checks so the gate reads the recorded result or runs it once, not twice). When a reading fails, the builder writes `STATUS: BLOCKED` naming the failing command and output (S09 may not repair code). A verify timeout is recorded as a reading. Builder may drop to sonnet/medium; review stays opus/high.
26. SHOULD. FABLE_OWED rows: reviewers write only their own report (RULES reviewer rule 5). So S08 (a builder of kind harden) owns `autobuild/FABLE_OWED.md`: it confirms rows for 01, 05b(i/ii), 06, plus 02, 04, 07b (see 27), each with its `.review.md`, adding a missing row with a note; a dropped review is recorded "review dropped, covered by TSCH2S08". Give S08 the grep loop as a check; S09 reads it as a reading, not a failure it cannot repair.
27. SHOULD. S02 (OAuth scopes, where the token goes), S04 (job reads a tenant row and calls out with its connection, Q37.55), S07b (lock order in the generic restore swap) get the "independent: do not read the builder's report first" reviewer paragraph and a FABLE_OWED row.
28. SHOULD. S05a to opus/high (changes `writeHold`, the lock every hold writer uses).
29. SHOULD. Split S08 into two fresh independent opus/high reviews: S08a (AI tools, the lead lock, busy spans, spot-checks 1/3/4/6), S08b (tokens, connectors, calendar writes, procedures, tables, restore lock, spot-checks 7/9). Each gets `findings.mjs --closed <id>`. S08a or S08b (say which) owns FABLE_OWED per item 26.
30. SHOULD. Add an opus/high `integrate` step after S06 (PLANNING §4): run connect → sync → offer and book → event → cancel → delete once end to end against the fakes, bring ARCHITECTURE in line, correct the S07a/S08 briefs if the code moved.
31. SHOULD. S10 depends on S09 (it writes S09's readings), or writes "not run" when S09's report is missing.

## Documents
32. SHOULD. `autobuild/SPEC.md` (the track copy) contradicts `plan.json` (accounts.google.com, migrations 3730–3733, `slot_id`, Q37.55 extras, Q37.57, the step outline). Rewrite its requirements, KPI table and step outline from `plan.json`. Do not touch `autobuild/specs/TSCH2/SPEC.md`.
33. SHOULD. Lead merges (TINB4's `inbox.leads.merge`): S10 adds a `For the chain session:` line and a row in `autobuild/designs/tinb.md` (or modules-cs.md) shared-files list: TINB4's merge repoints `schedule_holds.lead_id` under the booking lock.


# Second look after the merge of main (22 December 2026)

`origin/main` (1,273 commits) was merged into the branch before the first step was built. The planning agent compared the plan
and all 15 briefs with the merged code (`git diff ORIG_HEAD HEAD`). What is required, the steps, their order, models, efforts,
reviews and everything marked "Decided" above stay. `node autobuild/ab.mjs validate`: 0 errors, 0 warnings.

## What did not move
`packages/scheduling`, `packages/server/src/schedule`, `packages/server/src/connectors` (TOAU included), the schedule and
connector tests, `procedures/schedule.ts`, `isolation/schedule.test.ts` and the schedule entries of the isolation folders are
byte-identical, and main has no `373*` migration. Nothing the track builds exists on main or on another remote branch (searched:
`schedule_calendars`, `google_calendar`, `leadBookings`, `lockBeforeSwap`), so no step was dropped.

## What was corrected
1. **S01, would have failed its own check:** `create index` on the existing `schedule_holds` inside `3731` is refused by `pnpm
   check:migrations` (tried in a scratch folder). The index is now `3733_schedule_holds_lead_idx.sql`, `-- erp:no-transaction`,
   `concurrently`; four files `3730`–`3733`, repairs from `3734`. Q37.51 and K4's target say so.
2. **S02:** the case "feature keys" of `packages/api-contract/test/contract.test.ts` lists every key, so the new key goes into
   that list too (file added to Owns). The connector's `OAUTH_*` variables are not the member sign-in's (T05).
3. **S04:** only `procedures/schedule.ts` calls `scheduleSlots` and `bookSlot`; the sweep and the Calendly events need no change.
4. **S05b, S05c:** `decideTurn` has a fifth argument, the model route (`ai.route_eu`, T13C), passed on unchanged; `runReply`
   reads the runtime row once, and the providers' features come from that row. `reply/job.ts` was missing from Owns.
   `reply/handoff.ts` holds no text: the note that names the cancelled meeting is the system text of the failed guard in `decideTurn`.
5. **S07b is still needed:** on main the swap still takes no lock on `schedule_settings` before `RESTORE_SWAP_SQL`. Its new
   built-in step `records.imports.stop`, `OUTBOX_TABLES` and the feed event change nothing about that; the brief names them.
   `swap.test.ts` now imports from `packages/server/src` itself, so the test uses the real `writeHold` instead of a copy of its
   statements (changes "19" above; DECISIONS line `TSCH2S07b: reuse existing writeHold …`). `stagePages` only counts pages:
   the brief names `realRun`, `stepUntil`, `step` and `runToEnd`. `imports.test.ts` is protected.
6. **S07a, common rules:** audit and outbox rows now have dated twins (`audit_log_v2`, `outbox_v2`); a test looking for a token
   reads both; product code never names them (`check:log-tables`).
7. **S10:** `report.mjs --extras` fails on main today for another track (`no row for suite kpi:ai`); the brief says how to pass honestly.
8. Line numbers, reading lists and check commands in all briefs; `git diff origin/main` became `origin/main...HEAD` in S08a and S08b.

## Rules in force since the plan was written
- **Gates (T12G arrangement).** S01 to S08b: `skip_verify`, the three `verify.mjs --only` phases, the step's checks and the
  report line `Verify: exit 0 in <s> s` from one full run. The gate no longer runs the whole suite, so item 24 above ("only new
  or changed test files") no longer holds: each gate runs the test folders its step can break (35 to 85 s each, measured).
- **S09:** the full `pnpm verify` runs directly, to its end: as a suite of `accept:run` it is stopped at 1,000 s. The other seven
  suites are unchanged. The gate's freshness test compared with the last commit; after the step's own commit the review's gate
  would always have failed. It now compares with the last commit that changed code or a test.
- **S10** (documents only) also skips the full verify: the check phase, the test that reads the architecture, its greps.
- **Ids.** `findings.mjs` accepts only `F-<digits>` and items `<n>.<n>`, so `F-TSCH2-1` is refused, and a track does not change a
  check. The security findings take the track's migration block: `F-3730`…`F-3739`, items `12.3730`…. Everything else carries the
  track id: `TSCH2-<step>-<n>` in `FINDINGS.md`, items `12.TSCH2-1` and `-2`, KPI ids `TSCH2-KS3`, `TSCH2-KS4`, `TSCH2-E2E`.
- **Start-up and deploy.** No missing variable stops an app; S06 tests `oauth_not_configured`; S10 reports the line `Deploy: …`.
- **No merge of main** during the build; the reviewer of S01 reviews the builder's own commit only.
- **At the same time:** independent checks yes, two database suites never.
- These shared rules are in `autobuild/steps/TSCH2-common.md`, first in every brief's reading list; each brief's "Done when" names the
  full verify. `commit_trailer` names the current model.

## Tested, and not finished
On the merged tree (22 December 2026, before any step): the phases `typecheck`, `lint` and `check` pass (about 150 s together);
`pnpm test` passes for `packages/server-admin/test/restore` with `tenant-tables` (83 s), `packages/server/test/schedule` with
`packages/scheduling/test` (35 s), `packages/server/test/inbox/ai` (55 s), the isolation, procedure, matrix and connector files
(84 s) and the schedule and inbox tables (7 s). Not run: the full `pnpm verify`, K2, K4, the browser suite. `pnpm kpi:k1` was
stopped unfinished after about 220 s when the track was paused, so there is no reading; its limit in `accept:run` is 240 s and the
last recorded run took 218.8 s, so TSCH2S09 may pass it by time.


# Order 14 (22 December 2026)

The owner's order 14: "TSCH2 (booking tools callable by website and assistant)". The website's booking part is track TWS2 of
part 45, the assistant is part 46; neither exists yet and nothing of them is planned here. The models follow the owner's rule
of the same day (`autobuild/COORDINATION.md` section 13 of the board's branch). 17 steps now (15 before);
`node autobuild/ab.mjs validate`: 0 errors, 0 warnings. Everything marked "Decided" above holds for the inbox caller.

## Change 1: one module for three callers (Q37.58, KPI TSCH2-KS5)
- **New step TSCH2S05a2** builds `packages/server/src/schedule/booking-callers.ts` (`offerTimes`, `bookOffered`,
  `cancelBookings`; nothing of `inbox/`), before the inbox tools. **TSCH2S05b** is now thin AI SDK adapters over it. The step
  numbers after it did not move, so older references stay true.
- **Where things are kept.** Offers: a new tenant table `3732_schedule_offers.sql` (caller kind, key, slot id, expiry; nothing
  of the customer) instead of `inbox_ai_turns.offered_slots`; `inbox/ai/reply/commit.ts` and that table are no longer touched.
  Who a booking belongs to: `schedule_holds.caller_kind` and `caller_key` (`3731`) instead of `lead_id`, written under the
  booking lock; the index `3733` follows. Still four migrations, none applied before this change.
- **Identity.** Lead: ids of the inbox's claim (offers under the conversation, the booking under the lead). Visitor: a
  43-character random token, the portal's scheme reused; only its hash is stored, so an id that analytics or a page shows opens
  nothing. User: `actor.userId`, with the user's own store and actor.
- **What belongs to a signed-in user** is what their own store lets them read and update, exactly as `schedule.cancel` today:
  less would take from the user, more would pass their permissions. The one-booking rule is not theirs.
- **A visitor's booking** has the source `manual` (no new template choice, which existing tenants would lack); the hold says
  `website_visitor`, and the calendar event's line says the website.
- **Changed for the inbox:** an offer counts from the moment it is made, also when the turn is lost later. Harmless: the slot
  is checked again at booking, only the same conversation can use it, and nothing books without the customer's next message.
- **New step TSCH2S07c**: attack cases 15 to 21 for the three callers, split from TSCH2S07a (14 cases already) so that each fits
  one attempt. TSCH2S06b, TSCH2S08a, TSCH2S09 and TSCH2S10 (HOWTO "Book for a caller") cover the module.

## The design read once as an attacker, and what it changed
1. A system caller's `commandId` shares one namespace (`created_by` null), so a visitor who names another booking's
   `commandId` would be answered that booking: it is ignored for leads and visitors (attack 20).
2. After a repeated `book_meeting`, a failed guard would have cancelled the earlier, wanted booking: only a booking the turn
   itself made is cancelled (KS3 case).
3. "Unknown" and "not yours" give one answer for slots and bookings (attacks 15, 16).
4. `db`, `store` and `actor` are one typed caller, and TSCH2S10 says they come from one request context: mixing two tenants
   would write a hold in one and a record in the other.
5. The visitor's preference text runs through patterns: at most 200 characters; every other input is bounded.
6. An anonymous page loaded again and again would write a row, an audit row and an event each time: nothing is written while
   the stored offers have over half their life left.
7. **Not solved here:** one person can make many tokens and fill a tenant's calendar. The module cannot see it; TWS2's endpoint
   must limit per address and refuse bots. It is in the HOWTO text of TSCH2S10 and the threat model row of TSCH2S07c.

## Change 2: models
- opus/high: TSCH2S01 (was medium: on the database), S02, S04, S05a, S05a2, S05b, S06, S06b, S07a, S07b (was xhigh), S07c, S08a,
  S08b. sonnet/medium: S03 (was high), S05c (was opus/medium: one package, tests named), S09, S10. Every step review: opus/high.
- TSCH2S03 also adds one pure file outside `packages/server`; it stays on sonnet because it follows TSCH2S02 file by file. If its
  first attempt fails, the orchestrator may move it to opus/high (the table: a step that failed once).
- `models` stays `["haiku","sonnet","opus"]`: `ab.mjs` escalates to the top of that list, and Fable builds nothing.
- The step reviews are final on Opus. The rows of `autobuild/FABLE_OWED.md` for them, and the checks for those rows, are gone.

### The one Fable review: for the orchestrator
After TSCH2S07c is done and before `next` hands out TSCH2S08a, read the account's Fable usage of the week.
- **Under 70 %:** in `autobuild/plan.json` add `"fable"` to `models`, set `model` `fable` and `effort` `high` on TSCH2S08a and
  TSCH2S08b, and run `node autobuild/ab.mjs replan`. Their `review` stays opus/high. Look at the usage again before TSCH2S08b: at 70 % or more, set
  TSCH2S08b back to opus and replan. When TSCH2S08b is done, take `"fable"` out of `models` again, set both steps' `model` back to
  `opus` (the validator refuses a model that is not in the list) and replan, so that no later step can escalate to Fable. The
  model that ran is the line `Model:` of each report.
- **At 70 % or more:** change nothing. TSCH2S08b writes a row of `autobuild/FABLE_OWED.md` for each of the two that ran on Opus
  (its gate compares the rows with the plan).

## At closing (order 13)
The orchestrator deletes `autobuild/specs/TSCH2/`, repoints every link to it and archives no patches of failed attempts;
TSCH2S10's report repeats it with the links found.

### The Fable switch, done (23 December 2026, 16:04 UTC)
The account's Fable meter read 45 % of the week (all models 92 %), under the owner's 70 %: TSCH2S08a and TSCH2S08b run on `fable` at `high`.
Both ran on `fable` (their reports' `Model:` lines); no FABLE_OWED row is due. On 23 December 2026, 19:20 UTC, `fable` left `models` again and
both steps' `model` went back to `opus` in the plan, so that no later step can escalate to it.
