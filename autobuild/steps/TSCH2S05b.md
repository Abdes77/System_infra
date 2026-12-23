# TSCH2S05b · AI booking tools as a named tool provider of the inbox turn (TSCH2-KS3)

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

When a tenant has `schedule.core` and `inbox.ai.reply` on and its schedule bound, the inbox AI can offer free times, book
the one the customer picks and cancel the lead's meeting, the booked slot always one it offered in this conversation and
free at booking time, never a double booking, never a booking from a draft or from a reply the guard refused
(`autobuild/SPEC.md` Q37.53, Q37.55; KPI TSCH2-KS3). The prompt part and the reply-job run are TSCH2S05c.

**Thin adapters.** Every booking rule is in TSCH2S05a2's `packages/server/src/schedule/booking-callers.ts` (`offerTimes`,
`bookOffered`, `cancelBookings`). A tool checks its input, calls the module as the caller `{ kind: 'inbox_lead', db, features,
leadId, conversationId }` and turns the answer into text for the model. No slot search, offer store, ownership check,
`bookSlot`, `cancelBooking` or `scheduleRecords` call in the inbox. A rule the module lacks is added there, with its case.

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

**Port** (builder rule 15) only the three tools' descriptions and result wording (source `packages/ai/src/tools/
definitions.ts`, `engine/tools.ts`) from https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1` (clone at `/tmp/claude-0/s/951955551850/scratchpad/cs/src` or `git clone --depth 1 --branch
claude/autobuild https://github.com/Abdes77/customer-support <your scratch dir>/cs`); header and `THIRD_PARTY.md` row. Add at the
end of `docs/DECISIONS.md`: `TSCH2S05b: reuse existing turnTools extra hook, inboxModelTurn (AI SDK) and the module
schedule/booking-callers.ts instead of port of the source's engine tool runner`.

The provider `schedule` (`packages/server/src/inbox/ai/tools/schedule.ts`) gives tools only when `schedule.core` and
`inbox.ai.reply` are on and the schedule is bound; otherwise none and the turn is exactly TINB3's. **Decided (plan review
round 1): `book_meeting` and `cancel_meeting` only when `claim.aiMode === 'auto'`; a draft turn gets `offer_times` at most.**
No input schema has an id field other than `slot_id`; other keys are dropped.
- `offer_times({ preference: string | null, count: 1..5 })` → `offerTimes`. The result lists `{ id, label }` (local time with
  its zone) and says to offer only these. `schedule_caller_booked` is `status: rejected` naming the meeting's time; in auto
  mode it says to use `cancel_meeting` first if the customer wants another time.
- `book_meeting({ slot_id })` → `bookOffered` with the lead's name (a catalog fallback when none), email and phone and a
  catalog title. A refusal becomes a rejected result saying what to do (get times with `offer_times` first; offer again;
  cancel first); `repeated` answers "already booked"; any other error is thrown. The turn records the booking it made itself
  (not a repeated one).
- `cancel_meeting({ reason })` → `cancelBookings` (this lead's live future AI bookings); none → rejected.
- **Guard failure (decided)**: when the guard then refuses the reply (the turn becomes `handoff`), a booking made in that
  turn is cancelled again through `cancelBookings` with its id (fail closed) and the handoff note names that cancelled
  meeting: catalog text added to the system text the failed guard gives in auto mode (`ai.handoff.customerNotice` in
  `decideTurn`; `reply/handoff.ts` only picks who is notified and holds no text); a cancel made in that turn stays (the
  customer asked for it).
- **Offers kept**: the module keeps them (`tenant.schedule_offers`, under the conversation, 7 days) at the moment they are
  made; `inbox_ai_turns` and `reply/commit.ts` are not changed. A booking made in a turn lost later (a member took over) stays.

Tests `packages/server/test/schedule/ai-tools.test.ts`, cases titled `TSCH2-KS3`, through `decideTurn` with the AI SDK's
`MockLanguageModelV4` (as `packages/server/test/inbox/ai/conversations.ts`): offer then book an offered free slot (record
with source `ai`, the lead's details, the hold's caller the lead); a slot never offered refused; **offer → a member's manual
booking takes the offered slot → `book_meeting` refused → `offer_times` again → book, all within `stepCountIs(6)`**; a
calendar-busy slot never offered; two leads on one slot at once → one booking; one
lead from two conversations at once → one future booking; a retried `book_meeting` books once; `cancel_meeting` reaches
only this lead's AI booking; **a draft-mode turn has no `book_meeting` or `cancel_meeting` and books nothing**; **a turn whose
guard fails after `book_meeting` leaves no live booking and its decision names the cancelled meeting, and a turn whose guard
fails after a repeated `book_meeting` leaves the earlier booking**; **after a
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
- `packages/server/src/schedule/booking-callers.ts` (the module) and `packages/server/test/schedule/booking-callers.test.ts` lines 1–80
- `packages/server/src/inbox/ai/tools/definitions.ts`; `inbox/ai/reply/generate.ts` lines 48–55, 87–175 and 188–333; `reply/job.ts` lines 110–200; `inbox/ai/model.ts` lines 1–30
- `packages/server/test/inbox/ai/tools.test.ts` lines 1–60, `conversations.ts` lines 1–60 (scripted model, test tenants)
- Source `packages/ai/src/tools/definitions.ts` (the three tools), `engine/tools.ts` lines 130–260

## Owns

- `packages/server/src/inbox/ai/tools/providers.ts`, `tools/schedule.ts` (new); `inbox/ai/reply/generate.ts`, `reply/job.ts` (the wiring above); `inbox/locales/en.json` (additions)
- `packages/server/test/schedule/ai-tools.test.ts` (new) and a support file beside it if needed
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end); `packages/server/src/schedule/booking-callers.ts` only for a bug proven by a case

## Do not change

- Every frozen file; TINB3's tests (`packages/server/test/inbox/**`); TSCH's tests; the tests of TSCH2S01–S05a2; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; `TURN_TOOLS`; the prompt (TSCH2S05c); migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/server/test/inbox/ai` passes, the `TSCH2-KS3` cases of `ai-tools.test.ts` among them
- no `generateText` or `streamText` in `packages/server/src/schedule` or `packages/server/src/inbox/ai/tools`; no `bookSlot`, `cancelBooking` or `scheduleRecords` in `packages/server/src/inbox/ai/tools`; `pnpm check:imports`, `pnpm check:no-crm-code` pass; the `TSCH2S05b: reuse existing …` line is in `docs/DECISIONS.md`
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The prompt part, the prompt version and the reply-job case (TSCH2S05c); procedures (TSCH2S06); moving a meeting.

## For the reviewer (independent: you did not see the work)

This changes what the AI may do with tenant data. Check that the tenant, conversation, lead and mode come only from the
claim, the context and the run's one runtime row, and the model route is unchanged; that the tools hold no booking rule of
their own; that nothing books in draft mode; that a refused guard leaves no booking the turn made and cancels no other; that
the provider merge is minimal and keeps TINB3's turn unchanged when no provider gives tools; that there is no second model
loop. A duplicate of existing code (a tool runner, a model call, any rule of `booking-callers.ts` written again) is a MUST
finding: replace it with the existing code. Do not read `autobuild/reports/TSCH2S05b.md` before you have formed your own
findings. Write only your review report.

## From the build and review of TSCH2S05a2

- `startsAt`, `endsAt` and `label` of an answered booking can be null, and `schedule_caller_booked` can come without a `booking` (a
  member cancelled the record; the hold is freed by the sweep within 10 minutes). Both get a sensible text for the model, with a case:
  it never says a time it does not have and never offers to cancel what it cannot name.
- A repeated call can wait up to about 5 s for another call on the same slot; the turn's own time limit still holds.
