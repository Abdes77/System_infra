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
