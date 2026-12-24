# TSCH2S08a · Independent review A: the booking callers, the AI tools' reach, the caller rule and lock, busy spans

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

An agent that saw none of the work reads the booking side of the track's diff against `main` and repairs what it finds, so the
track's changes to tenant isolation have their independent review (`docs/REQUIREMENTS.md` section 12) before the merge. You are
that agent: you start fresh, with this brief only. A second fresh agent (TSCH2S08b) reviews the outside calls, tokens, procedures,
tables and the restore lock; stay on yours. Design `docs/design/part-37.md` 2 (M4), 5; `autobuild/SPEC.md` Q37.53, Q37.55, Q37.58.

**Model.** This is one of the two reviews of the track that the owner's rule of 22 December 2026 on models requires on Fable (a
change to tenant isolation and permissions). The plan holds it at opus/high; just before it starts the orchestrator switches it to
fable/high by a replan when the account's Fable usage for the week is under 70 % (`autobuild/PLAN_REVIEW.md`, "Order 14"). Your
report has the line `Model: <model>`, as `autobuild/plan.json` holds it for this step. On Opus, TSCH2S08b writes the row of
`autobuild/FABLE_OWED.md`.

Examine, in this order, each with the code path named:

1. The booking callers (`packages/server/src/schedule/booking-callers.ts`, `offers.ts`; its reads `liveBooking` and
   `bookingSeenBy` too), as an attacker of each kind (inbox lead, website visitor, signed-in user): a slot is booked only when
   offered to that same kind and key, unexpired, and free at that moment; a lead or visitor cancels only its own live bookings and
   learns nothing of others (one answer for "unknown" and "not yours"); a user acts only through their own store and actor, never
   the system store, and the module does nothing for them that `schedule.book` or `schedule.cancel` would refuse; the tenant is
   `caller.db`'s; a `commandId` reaches only the user's own bookings; the visitor's token is stored, logged and answered nowhere,
   its hash is no token; nothing of `inbox/` is imported; `liveBooking` answers a lead or visitor their own booking only and a
   user none, `bookingSeenBy` only what the given store reads; what an endpoint over the module still owes (proof of the caller,
   rate limit) is written where S10 finds it. The record store drops a field the caller may not write and does not refuse the save
   (this once let a user free a booking's time while the record stayed confirmed; repaired in `cancelBooking`): for a user whose
   role has the status, the start, the end or the customer fields of the booking type hidden or read-only, on booking (`bookSlot`,
   `bookOffered`, `schedule.book`), no live hold may be left for a record that does not say so, and no answer may claim what was
   not saved (TSCH2S07c's case 24; look for the same effect elsewhere).
2. The tools' reach (`packages/server/src/inbox/ai/tools/schedule.ts`, `tools/providers.ts`, the merge in
   `inbox/ai/reply/generate.ts`, `reply/job.ts`) and what a handover says of a booking (`reply/meeting.ts`, `reply/handoff.ts`,
   `bodyDetail` in `packages/server/src/notifications/{kinds,render}.ts`): the tools hold no booking rule of their own; tenant,
   conversation, lead, mode and features come only from the claim, the context and the run's one runtime row, and the model route
   (`ai.route_eu`) is passed on unchanged; `book_meeting` books only a slot offered in this conversation
   (`tenant.schedule_offers`) and free at booking time; `book_meeting` and `cancel_meeting` exist only in `auto` mode; a turn
   whose guard fails leaves no booking it made when the cancel of it works (when it fails, the run is tried again and the booking
   may stay: the handover then names it) and no other booking cancelled; the notification `inbox.handoff` stores ids only and
   tells a reader nothing of a booking they may not read; `cancel_meeting` reaches only this lead's AI bookings; the tools exist
   only with `schedule.core` and `inbox.ai.reply` on and the schedule bound; no second model loop (only `inboxModelTurn`).
3. The prompt part and its version (`inbox/ai/prompt/build.ts`): the default prompt is byte-identical; the part keeps
   customer text as data and matches the tools' rules; the version rule is deterministic and bounded; the guard's `prompt_leak`
   (`inbox/ai/guard/guard.ts`) also covers the turn's prompt parts.
4. The caller rule and the lock (`packages/server/src/schedule/holds.ts`, `book.ts`): a caller's one future booking is checked
   under the settings row lock, before the write, in the same transaction; `callerBookings` re-checks ids through the store.
   When a caller's booking is live is decided (the table "Decision" in `autobuild/steps/TSCH2S07c.md`): by the record, not the
   hold. Check every row for `offerTimes`, `bookOffered`, `cancelBookings` and `liveBooking`: never told a meeting is live that
   is over, never refused a booking because of one that is over, never a second future booking, also with calls at once.
   The sweep never moves a hold that has ended, so a past meeting a member moved ahead has no hold on its new time: judge
   what a user whose store cannot read it can book there; that code is TSCH's, so a defect goes under `For the chain session:`.
5. Busy spans (`schedule/calendars/busy.ts`, `slots.ts`, `book.ts`): `calendarBusy` is required and reaches `bookSlot`'s re-check,
   not only the offer; a stale or refused calendar blocks more, never less; own events are not counted twice, and an event is
   "own" only by the id on a hold of the same tenant (`bookedEvents` in `calendars/sync.ts`): no event of another tenant's booking
   is ever left out of a tenant's busy time.
6. Reuse (owner, 15 December 2026): no duplicate of a tool runner or model loop beside TINB3's `turnTools` and `inboxModelTurn`,
   of a slot search or preference parser beside `@erp/scheduling`, of a booking path beside `bookSlot`, of a booking rule in the
   inbox beside `booking-callers.ts`, of a token scheme beside the portal's. A duplicate is a MUST finding: replace it with the
   existing code.

Before your own reading, spot-check TSCH2S07a's and TSCH2S07c's work: for cases 1, 3, 4, 6, 15, 16, 18, 20, 22 and 23 of
`packages/server/test/isolation/schedule.test.ts` (`TSCH2 attack <n>:`), revert the guarding line, see the case fail, restore it,
and say which line each guards; confirm that the concurrency cases (`TSCH2 attack 6`, the two-lead TSCH2-KS3 case of
`packages/server/test/schedule/ai-tools.test.ts`, the concurrent cases of `caller-holds.test.ts` and `booking-callers.test.ts`)
really run on separate connections at once. A case that still passes, or does not test what its title says, is a finding: make it
assert what its title says.

Each defect: repair it with a test that fails without the repair. Finding ids are the track's own: the first of `F-3730` to
`F-3739` not yet in `docs/security/findings.json`, the item of an open one `12.<same number>` (`autobuild/steps/TSCH2-common.md`
"Ids carry the track"). A defect rated medium or higher that you cannot repair goes to `docs/security/findings.json` as `"step":
"open"` with a reason, one `docs/HUMAN_TODO.md` item and `node tools/checks/findings.mjs --report --write` (`docs/HOWTO.md` "Close
a security finding"). A finding you repair gets `"step": "TSCH2S08a"` and `closedBy` naming the test file holding its id, and
`docs/security/findings.lock.json` the same step. Problems outside this track: your report under `For the chain session:`
(`autobuild/CHAIN.md` rule 7); flakes and timings near a limit also a line in `autobuild/FINDINGS.md` (id `TSCH2-08a-<n>`).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `docs/design/part-37.md` sections 2 (M4), 5; `autobuild/SPEC.md` "Requirements"
- `git fetch origin main`, then `git diff origin/main...HEAD --stat` (three dots: only the track's own changes; never merge main), then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/inbox/ai/tools/**`, `inbox/ai/reply/{generate,job,meeting,handoff}.ts`, `inbox/ai/prompt/build.ts`, `inbox/ai/guard/guard.ts` (`prompt_leak` only), `packages/server/src/notifications/{kinds,render}.ts` (`bodyDetail` only), `packages/server/src/schedule/{booking-callers,offers,holds,book,slots}.ts`, `schedule/calendars/busy.ts`, with tests under `packages/server/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `autobuild/FINDINGS.md` (dated lines)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack cases of TSCH, TSCH2S07a and TSCH2S07c and the TSCH2-KS3, TSCH2-KS4, TSCH2-KS5 cases (add cases, never loosen one); migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `node tools/checks/findings.mjs --closed TSCH2S08a`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/server/test/inbox/ai` passes
- your report lists each of the six points and the spot-checks with what you checked and found, and `For the chain session:`

## Out of scope

- Tokens, connectors, calendar writes, procedures, tables, restore lock (TSCH2S08b); new features; style.

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs this step made (its diff since TSCH2S07c's commit): each is correct, has a test that fails without
it, weakens no earlier test, and every finding entry is honest. A duplicate of existing code is a MUST finding. Do not read
`autobuild/reports/TSCH2S08a.md` before you have formed your own findings.

## Independence

The step reviewers saw the builders' reports before they had formed their own findings, because the reports are in the same
commits as the code: read every diff with `-- . ':!autobuild'`. This step is the
independent review that counts: form your findings from the briefs and the diff first, and open no file of `autobuild/reports/`
(not by a search over the folder either) until they are written down. Say in the report that you did.

## Left over from the review of TSCH2S07a

`inertLine` (`packages/scheduling/src/text.ts`) still keeps U+00AD, U+2060 and U+061C. Remove them there as the others are, with cases
beside those of `packages/scheduling/test/text-invisible.test.ts`.
