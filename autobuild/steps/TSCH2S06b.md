# TSCH2S06b · Integrate: the whole booking flow end to end, the architecture section, brief corrections

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

The pieces of TSCH2S01–TSCH2S06 work together, the seams are fixed, the architecture says what was built, and the later
briefs match the code (an `integrate` step, `autobuild/PLANNING.md` section 4; `autobuild/SPEC.md` Q37.52–Q37.54, Q37.58).

1. **End to end, against the fakes**, in `packages/server/test/schedule/calendars-flow.test.ts`, once per vendor
   (`describe.each` over Google and Microsoft of `packages/server/test/schedule/calendar-fake.ts`), one tenant with
   `schedule.core`, `schedule.calendars`, `connectors.core`, `connectors.oauth` and `inbox.ai.reply` on and a channel in
   `auto` mode:
   `schedule.calendars.connect` → the vendor URL → tokens stored (TOAU's `storeTokens`, as the tests of TSCH2S06) →
   `schedule.calendars.choose` → `runJobsUntilIdle` fills the cache from a busy event of the fake → a scripted AI turn calls
   `offer_times` (no offer on the busy span) and the next one `book_meeting` → the job creates exactly one event at the fake
   with the booking's id on the hold → a scripted `cancel_meeting` → the job deletes it exactly once → a second run of the
   job makes no call. In the same tenant, a website visitor and a signed-in user (TSCH2S05a2's module, called as server code
   would) are not offered the AI's slot or the busy span, and each books another one that gets its event. Through the procedures, `decideTurn` (or `runReply`) and the job as they are, never their internals.
2. **Seams.** Repair what the run shows broken between the steps (names, events, missing wiring), each with the case that
   shows it. A behaviour change inside a step's own code goes into the report under `Plan changes needed:` instead,
   unless it is a plain bug, proven by a test.
3. **Architecture.** Add `## Booking from the inbox AI and connected calendars (track TSCH2)` to `docs/ARCHITECTURE.md`
   (added lines only; TSCH2S10 completes it): the connectors and the provider layer, the two tables and the hold's three columns, the
   job (triggers, event writes once each, the per-hold error code, the busy cache, own events left out), `calendarBusy` as
   a required input, the booking callers module (`booking-callers.ts`: interface, the rules per caller, where offers and
   identity are kept, what an endpoint over it owes), the tool provider list and the three tools (auto mode, guard failure), the
   prompt part and its version rule, the four procedures (feature, grants, the extra grant on `connect`, effect, inputs,
   outputs, codes). Each statement as the code holds it.
4. **Plan changes needed.** Read the briefs `autobuild/steps/TSCH2S07a.md`, `TSCH2S07b.md`, `TSCH2S07c.md`, `TSCH2S08a.md`, `TSCH2S08b.md`,
   `TSCH2S09.md`, `TSCH2S10.md`, `TSCH2-common.md` and list, under `Plan changes needed:` in your report, each statement that no longer
   matches the code (a path, a name, a code, a case), with the correction; or "none". You do not edit the briefs.

Reuse (builder rule 15): only the existing fakes, test support and procedures; no new fake or helper beside them. A
duplicate found on the way is repaired with the existing code and named in the report.

No screen, no browser test. Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-06b-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.52–Q37.54, Q37.58; `autobuild/reports/TSCH2S0*.md` "Deviations" (`grep -n -A8 '^Deviations' autobuild/reports/TSCH2S0*.md`)
- `packages/server/test/procedures/schedule-calendars.test.ts`, `packages/server/test/schedule/ai-tools.test.ts`, `calendars.test.ts` lines 1–80 each (their support)
- `docs/ARCHITECTURE.md`: `grep -n '^## ' docs/ARCHITECTURE.md`, and the TSCH section (`## Scheduling …`) as the model

## Owns

- `packages/server/test/schedule/calendars-flow.test.ts` (new); repairs of seams in `packages/server/src/schedule/**`, `packages/server/src/inbox/ai/tools/**`, `inbox/ai/reply/{generate,job}.ts`, `packages/server/src/procedures/schedule.ts`, each with its case
- `docs/ARCHITECTURE.md` (the new section, added lines only)

## Do not change

- Every frozen file; every test file of TSCH, TINB3, TOAU and TSCH2S01–TSCH2S06 (add cases in your own file only); migrations; the briefs; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/server/test/inbox/ai packages/server/test/procedures/schedule-calendars.test.ts packages/server/test/procedures/schedule.test.ts` passes, `calendars-flow.test.ts` for both vendors among them
- `docs/ARCHITECTURE.md` has the section; your report has `Plan changes needed:` with each correction or "none"
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- Attack cases (TSCH2S07a, TSCH2S07c); the restore lock (TSCH2S07b); the rest of the documents (TSCH2S10).

## For the reviewer

Check that the end-to-end case uses the real procedures, turn and job and asserts exactly one create and one delete; that
each seam repair has its case and changes no step's behaviour silently; that the architecture section says what the code
holds; that `Plan changes needed:` is complete. A duplicate of existing code (a second fake, helper, flow) is a MUST finding:
replace it with the existing code.

## Handovers with a live booking (decided by the orchestrator after the review of TSCH2S05b)

Three cases leave a lead with a live meeting that nobody tells them of: the cancel after a refused reply fails and the retried run
takes the booking for an earlier one; the schedule is unbound at that moment; a turn dies after `book_meeting` and its last attempt
hands over. The turn's own memory cannot cover them, so do not add more of it. The rule: **when an AI turn ends in a handover (guard
refusal, failure on the last attempt, any other), what is live is read fresh** through the callers module for this lead (its live
future AI bookings), after the cancel of a booking made in that turn.
- If one is live, the text that handover already sends to the customer names its time, from the catalog. A handover that sends the
  customer nothing puts it into what it already shows the members (the system note or the notice), never into a new message.
- If reading it fails, the handover still happens and says nothing about a meeting.
- A booking that is live is never called cancelled, and one without a time is not named by a time.
- Cases through `runReply`: a cancel that fails once and a second refused reply; a model error after `book_meeting` until the last
  attempt; an unbound schedule; no booking (texts exactly as today); a draft turn. A `TSCH2S06b:` line in `docs/DECISIONS.md`.
- You may change `inbox/ai/reply/{generate,job,commit}.ts` and `inbox/locales/en.json` for this. TINB3's tests pass unchanged.
