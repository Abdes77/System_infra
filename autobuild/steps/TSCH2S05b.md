# TSCH2S05b · AI booking tools as a named tool provider of the inbox turn (TSCH2-KS3)

## Outcome

When a tenant has `schedule.core` and `inbox.ai.reply` on and its schedule bound, the inbox AI can offer free times, book
the one the customer picks and cancel the lead's meeting, the booked slot always one it offered in this conversation and
free at booking time, never a double booking, never a booking from a draft or from a reply the guard refused
(`autobuild/SPEC.md` Q37.53, Q37.55; KPI TSCH2-KS3). The prompt part and the reply-job run are TSCH2S05c.

**No own AI harness** (owner, 14 December 2026; builder rule 14). The tools are AI SDK `tool()`s with zod inputs, given to
the existing turn through TINB3's hook: `turnTools(actions, extra)` of `packages/server/src/inbox/ai/tools/definitions.ts`
(its `extra` adds tools, never replaces a kept one), called by `decideTurn` in `inbox/ai/reply/generate.ts`, which runs one
`inboxModelTurn` (`inbox/ai/model.ts` → `runModelSteps`, the AI SDK's `generateText` with `stepCountIs(6)`). No second model
call, loop or runner (a check greps the new files for `generateText` and `streamText`).

**Composable providers, minimal change to TINB3's hook.** Add `packages/server/src/inbox/ai/tools/providers.ts`: a
`TurnToolProvider { name, tools(turn): Promise<ToolSet | null> }`, a list of providers, and one merge in `decideTurn` that
passes the union of their tools as `extra` (a name used twice throws, as `turnTools` does for a kept name). TINB4 and TKNW2
add their own provider to the list without touching yours. `turn` carries what the claim and `readContext` know (tenant,
`db`, conversation id, lead id and record, the reply mode `claim.aiMode`, the features, `now`), never what the model says.
Today `decideTurn(tenantId, context, mode, signal, route)` gets no `db`, id or feature: `ReplyContext` gains the conversation
id and what `readContext` already reads of the lead (id, name, email, phone), and `runReply` (`reply/job.ts`) hands `ctx.db`
and the features of the **same** runtime row it read (`activeRuntime`) to `decideTurn`; no second read of the runtime. The
model `route` (T13C: a tenant with `ai.route_eu` is served on the eu route or not at all) is passed on unchanged.

**Reuse first** (builder rule 15), with these paths: `scheduleSlots` and `bookSlot` with the required `calendarBusy` from
`readCalendarBusy` (TSCH2S04); `leadId`, `leadBookings`, `cancelBooking` (TSCH2S05a, `schedule/book.ts`); `scheduleRecords`
(`schedule/records.ts`); `readScheduleSettings`, `readScheduleBinding`; `parsePreference`, `pickOffers`, `localMoment`,
`weekdayOf`, `minutesOf`, `meetingLabel` of `@erp/scheduling`; the lead fields `name`, `email`, `phone` of the inbox binding;
the `inboxText` catalog. Port only the three tools' descriptions and result wording (source `packages/ai/src/tools/
definitions.ts`, `engine/tools.ts`) and the offer and book rules of `scheduling/src/server/bookings.ts` that still apply, from
https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`
(clone at `/tmp/claude-0/s/951955551850/scratchpad/cs/src` or `git clone --depth 1 --branch claude/autobuild
https://github.com/Abdes77/customer-support <your scratch dir>/cs`); header and `THIRD_PARTY.md` row. Add at the end of
`docs/DECISIONS.md`: `TSCH2S05b: reuse existing turnTools extra hook and inboxModelTurn (AI SDK) instead of port of the
source's engine tool runner` and `TSCH2S05b: reuse existing preference.ts, pickOffers, bookSlot and cancelBooking instead
of port of the source's offer and book code in server/bookings.ts`.

The provider `schedule` (`packages/server/src/inbox/ai/tools/schedule.ts`) gives tools only when `schedule.core` and
`inbox.ai.reply` are on and the schedule is bound; otherwise none and the turn is exactly TINB3's. **Decided (plan review
round 1): `book_meeting` and `cancel_meeting` only when `claim.aiMode === 'auto'`; a draft turn gets `offer_times` at most.**
No input schema has an id field other than `slot_id`; other keys are dropped.
- `offer_times({ preference: string | null, count: 1..5 })`: rejected (`status: rejected` with an instruction) when the lead
  has a live future booking (the result names its time; in auto mode it says to use `cancel_meeting` first if the customer
  wants another time). Else the free slots, the preference read by `parsePreference` in the business's zone (the customer's
  is unknown here), `pickOffers` with `spread: true`, count capped at 5; the result lists `{ id, label }` (local time with
  its zone) and says to offer only these. The ids become the turn's offer (the last offer of the turn counts).
- `book_meeting({ slot_id })`: only for an id of this turn's offer or of the conversation's `inbox_ai_turns.offered_slots`
  of the last 7 days, else rejected ("get times with offer_times first"). The same slot already booked for this lead
  answers "already booked" and books nothing. Else `bookSlot` with `scheduleRecords`, `source: 'ai'`, `leadId`,
  `calendarBusy`, `commandId` from `newId()`, the lead's name (a catalog fallback when none), email and phone, a catalog
  title. `schedule_slot_taken`, `schedule_slot_unavailable`, `schedule_day_full`, `schedule_lead_booked` become rejected
  results saying what to do (offer again; cancel first); any other error is thrown. The turn records the booking it made.
- `cancel_meeting({ reason })`: cancels through `cancelBooking` with `scheduleRecords` the lead's live future bookings of
  source `ai` (`leadBookings`); none → rejected. Never another lead's, a manual or a Calendly booking.
- **Guard failure (decided)**: when the guard then refuses the reply (the turn becomes `handoff`), a booking made in that
  turn is cancelled again through `cancelBooking` (fail closed) and the handoff note names that cancelled meeting: catalog
  text added to the system text the failed guard gives in auto mode (`ai.handoff.customerNotice` in `decideTurn`;
  `reply/handoff.ts` only picks who is notified and holds no text); a cancel made in that turn stays (the customer asked for it).
- **Offers kept**: `TurnDecision` gains `offeredSlots: string[]` (at most 5), written by `reply/commit.ts` to
  `inbox_ai_turns.offered_slots`; a lost turn writes no row, so its offers do not count. A booking made in a turn lost
  later (a member took over) stays.

Tests `packages/server/test/schedule/ai-tools.test.ts`, cases titled `TSCH2-KS3`, through `decideTurn` with the AI SDK's
`MockLanguageModelV4` (as `packages/server/test/inbox/ai/conversations.ts`): offer then book an offered free slot (record
with source `ai`, the lead's details, the hold's `lead_id`); a slot never offered refused; **offer → a member's manual
booking takes the offered slot → `book_meeting` refused → `offer_times` again → book, all within `stepCountIs(6)`, and
`offeredSlots` is the last offer**; a calendar-busy slot never offered; two leads on one slot at once → one booking; one
lead from two conversations at once → one future booking; a retried `book_meeting` books once; `cancel_meeting` reaches
only this lead's AI booking; **a draft-mode turn has no `book_meeting` or `cancel_meeting` and books nothing**; **a turn whose
guard fails after `book_meeting` leaves no live booking and its decision names the cancelled meeting**; **after a
`book_meeting`, a run of `schedule.calendars.sync` against the fake makes one create, and after `cancel_meeting` one
delete**; the tools absent with `schedule.core` off and with the schedule unbound; an id the model adds is dropped; after
every script every booking's slot was offered in its conversation and no two live holds overlap. Scripted models, one
tenant pair per file.

No `inbox.*` feature key is turned on by any code, seed, template or plan of this track; tests set features on their own
test tenants, as TINB3's do. No screen, no browser test. Flakes and timings near a limit: a line in
`autobuild/FINDINGS.md` (id `TSCH2-05b-<n>`) and your report.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.53, "Decisions taken by default"
- `packages/server/src/inbox/ai/tools/definitions.ts`; `inbox/ai/reply/generate.ts` lines 48–55, 87–175 and 188–333; `reply/job.ts` lines 110–200; `reply/commit.ts` lines 175–216; `inbox/ai/model.ts` lines 1–30
- `packages/server/test/inbox/ai/tools.test.ts` lines 1–60, `conversations.ts` lines 1–60 (scripted model, test tenants)
- `packages/server/src/schedule/book.ts` (`bookSlot`, `leadBookings`), `slots.ts`, `calendars/busy.ts`, `calendars/sync.ts` (the run); `packages/scheduling/src/slots.ts` (`pickOffers`), `preference.ts` lines 1–40
- Source `packages/ai/src/tools/definitions.ts` (the three tools), `engine/tools.ts` lines 130–260

## Owns

- `packages/server/src/inbox/ai/tools/providers.ts`, `tools/schedule.ts` (new); `inbox/ai/reply/generate.ts`, `reply/job.ts`, `reply/commit.ts` (the wiring above); `inbox/locales/en.json` (additions)
- `packages/server/test/schedule/ai-tools.test.ts` (new) and a support file beside it if needed
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; TINB3's tests (`packages/server/test/inbox/**`); TSCH's tests; the tests of TSCH2S01–S05a; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; `TURN_TOOLS`; the prompt (TSCH2S05c); migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/server/test/inbox/ai` passes, the `TSCH2-KS3` cases of `ai-tools.test.ts` among them
- no `generateText` or `streamText` in `packages/server/src/schedule` or `packages/server/src/inbox/ai/tools`; `pnpm check:imports`, `pnpm check:no-crm-code` pass; both `TSCH2S05b: reuse existing …` lines are in `docs/DECISIONS.md`
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The prompt part, the prompt version and the reply-job case (TSCH2S05c); procedures (TSCH2S06); moving a meeting.

## For the reviewer (independent: you did not see the work)

This changes what the AI may do with tenant data. Check that the tenant, conversation, lead and mode come only from the
claim, the context and the run's one runtime row, and the model route is unchanged; that `book_meeting` cannot book an unoffered or busy slot, nor in draft mode; that a refused guard
leaves no booking; that `cancel_meeting` reaches only this lead's AI bookings; that the provider merge is minimal and keeps
TINB3's turn unchanged when no provider gives tools; that there is no second model loop. A duplicate of existing code (a
tool runner, a model call, a slot search or preference parser beside `@erp/scheduling`, a booking path beside `bookSlot`) is
a MUST finding: replace it with the existing code. Do not read `autobuild/reports/TSCH2S05b.md` before you have formed your
own findings. Write only your review report: TSCH2S08b records this review's row in `autobuild/FABLE_OWED.md`.
