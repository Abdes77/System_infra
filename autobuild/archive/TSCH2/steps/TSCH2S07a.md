# TSCH2S07a · Hardening: the attack cases of Q37.55 for the inbox AI and the calendars

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

Every way the track could let the AI book or cancel outside its tenant or lead, read another
tenant's calendar, leak a token or keep calendar text is tried by a test that fails when its
guard is removed (`autobuild/SPEC.md` Q37.55; design `docs/design/part-37.md` 5; KPIs K1, K2). The website visitor, the signed-in
user, the members' notification of a handover, and the rule of when a caller's booking counts as live are TSCH2S07c's.

1. Add to `packages/server/test/isolation/schedule.test.ts` (TSCH's file; keep its cases), each
   case titled `TSCH2 attack <n>: …`, with a comment naming the line of code it guards, at least:
   1. the AI tools of a turn of tenant A book only in A: after `book_meeting`, B and C hold no new
      hold or record, whatever ids the model adds to the input;
   2. a slot id offered in a conversation of tenant B (its rows of `tenant.schedule_offers`) is
      refused by `book_meeting` in A;
   3. a slot id offered in another conversation of A (another lead) is refused in this one;
   4. `cancel_meeting` in lead L1's conversation leaves L2's AI booking, a member's manual booking
      and a Calendly booking of the same tenant untouched;
   5. a model input naming a booking id, a lead id, a conversation id or a tenant id is dropped,
      and the action still acts on the turn's own lead;
   6. two conversations of one lead booking at once give one future booking (`schedule_caller_booked`);
   7. the job `schedule.calendars.sync` of A with a row of B naming A's connection id (planted as
      the migrator) never calls A's connection for B: B's run fails closed (no connection of B) and
      records only a code;
   8. `schedule.calendars.connect` and `choose` of B with A's connection id or A's calendar id
      answer `NOT_FOUND` or the validation code and write nothing in A or B;
   9. no answer of `schedule.calendars.*`, no audit row, outbox payload (both dated twins too: `AUDIT_LOG_SOURCE`,
       `OUTBOX_SOURCE` of `@erp/db`), job failure or
      `tenant.connector_calls` row holds the access token, the refresh token, a PKCE verifier or a
      state (`packages/server/test/connectors/needles.ts`);
   10. events of the fake calendar carrying titles, attendee addresses and a prompt-injection text
       leave only `start` and `end` in `busy_cache`, and nothing of them reaches the AI's prompt;
   11. customer text written into a calendar event (name, phone, email) is inert: angle brackets, control
       characters, links, and invisible and direction-changing characters (point 2) are dealt with by the shared
       `inertLine` of `packages/scheduling/src/text.ts`, each value is on its own capped line, and no other field of
       the booking (notes, location) reaches the event;
   12. a member without `customize` gets `FORBIDDEN` on every `schedule.calendars.*` procedure, and
       every procedure answers `NOT_FOUND` with `schedule.calendars` off;
   13. the booking tools are absent from the turn with `schedule.core` off, with the schedule
       unbound, and for a tenant without `inbox.ai.reply` (the job does not run); in a `draft`-mode turn
       `book_meeting` and `cancel_meeting` are absent and a model call of them books or cancels nothing; a turn whose
       guard fails leaves no booking it made when the cancel of it works; when that cancel fails, the run is tried again
       and the booking may stay live, and then the handover names it (`inbox/ai/reply/meeting.ts`);
   14. a calendar refusal (401) never lets slots go unchecked: the stale cache still blocks its
       spans, and a booking on a cached busy span is refused at `bookSlot`'s re-check.
2. `inertLine` keeps invisible and direction-changing characters (U+200B to U+200F, U+202A to U+202E, U+2066 to U+2069)
   that a customer can type into a name and that reach the company's calendar. Remove them in `inertLine` only, before it
   breaks links, so that a host name split by one is still broken (`plainLine` keeps its behaviour). Fast test in the new file
   `packages/scheduling/test/text-invisible.test.ts` (`text.test.ts` is protected).
3. The guard's `prompt_leak` rule (`leaksPrompt` in `packages/server/src/inbox/ai/guard/guard.ts`) compares a reply with the
   core prompt only. Let it also compare with the prompt parts of the turn (`inbox/ai/reply/generate.ts` passes
   `provided.parts` to `guardReply`), by the same measure and without a second rule. Cases, in the new file
   `packages/server/test/schedule/guard-booking.test.ts` (`packages/server/test/inbox` is protected, new files included): a
   reply that quotes the booking part is refused; an ordinary booking reply ("Tuesday 10:30 is free, shall I book it?") is
   not. TINB3's guard tests pass unchanged.
4. One row in the boundary table of `docs/THREAT_MODEL.md` (columns boundary, threat, control,
   proof; the proof a test path alone, no note inside the backticks: TKNW's finding in
   `autobuild/FINDINGS.md`): the AI booking tools and connected calendars, proof
   `packages/server/test/isolation/schedule.test.ts`.
5. Run `pnpm kpi:k2 --gate`: no record type or role right changes in this track, so it must stay
   at 100 %; a failure there is recorded, not hidden.

A guard that a case shows missing is repaired here with the case. A defect rated medium or higher
that you cannot repair goes to `docs/security/findings.json` as an open finding with its
`docs/HUMAN_TODO.md` item (`docs/HOWTO.md` "Close a security finding"); its id is the track's own, `F-3730` and up, and its
item `12.3730` and up (`autobuild/steps/TSCH2-common.md` "Ids carry the track"). Something broken outside this track
goes into your report under `For the chain session:` (`autobuild/CHAIN.md` rule 7) and, if it is a
flake or a timing near a limit, a line in `autobuild/FINDINGS.md` (id `TSCH2-07a-<n>`).

Keep the cases fast (shared tenants per file, scripted models, no sleeps): `pnpm verify` is over
its 1,000 s limit on this machine already.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.55; `docs/design/part-37.md` section 5
- `packages/server/test/isolation/schedule.test.ts` lines 1–120 (its world and style)
- `packages/server/src/inbox/ai/tools/schedule.ts`, `packages/server/src/schedule/calendars/{busy,sync,link}.ts`, `packages/scheduling/src/text.ts`, `packages/server/src/inbox/ai/tools/providers.ts`, `schedule/booking-callers.ts`, `schedule/book.ts` (`callerBookings`)
- `packages/server/src/inbox/ai/guard/guard.ts` lines 105–230; `inbox/ai/reply/generate.ts` lines 280–345; `inbox/ai/reply/meeting.ts`
- `packages/server/test/schedule/ai-tools.test.ts` lines 1–80 and `calendar-fake.ts` (the scripted model and the fake)
- `docs/THREAT_MODEL.md` boundary table (`grep -n '^| ' docs/THREAT_MODEL.md | head -40`)

## Owns

- `packages/server/test/isolation/schedule.test.ts` (added cases); the new `packages/scheduling/test/text-invisible.test.ts` and
  `packages/server/test/schedule/guard-booking.test.ts`
- `packages/scheduling/src/text.ts` (`inertLine`), `packages/server/src/inbox/ai/guard/guard.ts` (`prompt_leak`)
- Repairs in `packages/server/src/inbox/ai/tools/**`, `inbox/ai/reply/{generate,job,meeting,handoff}.ts`, `packages/server/src/schedule/**`, `packages/server/src/procedures/schedule.ts`, each with its case
- `docs/THREAT_MODEL.md` (one row), `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only); measurement output of `pnpm kpi:k1` and `pnpm kpi:k2`

## Do not change

- Every frozen file; TSCH's attack cases (add cases, never loosen one); the tests of TSCH2S01–TSCH2S06b (`google-calendar.test.ts`, `microsoft-calendar.test.ts` and `calendars-flow.test.ts` included), TINB3's and TOAU's tests; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `tools/**`; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/server/test/procedures/schedule-calendars.test.ts packages/scheduling/test/text-invisible.test.ts` passes, both new test files exist, with at least 14 distinct `it('TSCH2 attack <n>: …')` cases (the check counts `it(` titles)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (in the background, one after the other: they share the test database)
- `node tools/checks/findings.mjs --schema` and `pnpm check:selftest` pass
- your report has `New test time: <n> s` (the added cases' durations from vitest's JSON reporter; budget about 15 s;
  over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The cases of the website visitor and the signed-in user, the notification `inbox.handoff`, and when a booking counts as live (its record's end or its hold's) (TSCH2S07c); the restore lock (TSCH2S07b); the independent review (TSCH2S08a, TSCH2S08b); new features.

## For the reviewer

For a sample of five cases, revert the guarded line, see the case fail, restore it, and say which
in your report. Check that each case asserts what its title says, on the real database and the
real gate, and that no case was weakened to pass. A duplicate of existing code (a second isolation
world or fake beside the existing ones) is a MUST finding: replace it with the existing code.
