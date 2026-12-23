# TSCH2S07c · Hardening: attack cases of the booking callers (website visitor, signed-in user, lead)

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

Every way one kind of caller could use another's slot, booking, token or tenant through
`packages/server/src/schedule/booking-callers.ts` is tried by a test in the isolation world that fails when its guard is
removed (`autobuild/SPEC.md` Q37.58, Q37.55; KPIs K1, K2, TSCH2-KS5). TSCH2S07a did the inbox AI and the calendars.

1. Add to `packages/server/test/isolation/schedule.test.ts` (keep every case), each titled `TSCH2 attack <n>: …` with a
   comment naming the line of code it guards, at least:
   15. a visitor of tenant A with a slot offered to another visitor, to a lead and to a user of A, and with a slot offered to
       the same token in tenant B: each `schedule_slot_not_offered`, no hold or record in A, B or C;
   16. a visitor cancelling with the booking id of another visitor, a lead, a member, a Calendly invitee and tenant B: the
       same answer as for an unknown id, every booking unchanged;
   17. identity: the hash read from `tenant.schedule_offers` or `schedule_holds.caller_key` used as a token, a short token, a
       lead id, conversation id or user id used as a token: refused, nothing written;
   18. a user without the create right books nothing and leaves no live hold; a user whose store cannot read, or can read but
       not update, a booking does not cancel it, and gets the refusal `schedule.cancel` gives the same user; the module makes
       no call of `scheduleRecords` for a user;
   19. a user, a visitor and a lead at once on one slot give one booking; ten calls of one visitor at once on ten offered
       slots give one live hold;
   20. a visitor passing the `commandId` of a member's or a lead's booking gets neither that booking nor its data;
   21. no answer, thrown error, audit row, outbox payload (both tables of each pair) or job failure holds a visitor's token,
       its hash, a lead id or a caller key; a name, title or preference carrying markup or 10,000 characters is refused or
       reaches the calendar inert.
2. Extend the row TSCH2S07a added to the boundary table of `docs/THREAT_MODEL.md`, or add one, for the booking callers: the
   boundary, the threat, the control, the proof (a test path alone). It says what the module cannot do: limit how many tokens
   one person makes, which the public endpoint must (TWS2).
3. Attack freely for a while beyond the list, reading the module as someone who wants another person's booking or a full
   calendar; add a case for each thing worth keeping, and say in your report what you tried.

A guard a case shows missing is repaired here with the case. A defect rated medium or higher that you cannot repair goes to
`docs/security/findings.json` as TSCH2S07a's brief says (ids of `autobuild/steps/TSCH2-common.md` "Ids carry the track").
Outside the track: your report under `For the chain session:`; flakes and timings a line in `autobuild/FINDINGS.md` (id
`TSCH2-07c-<n>`). Keep the cases fast (shared tenants, no sleeps).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `autobuild/SPEC.md` Q37.55, Q37.58
- `packages/server/src/schedule/booking-callers.ts`, `offers.ts`, `holds.ts`, `book.ts`
- `packages/server/test/schedule/booking-callers.test.ts`; `packages/server/test/isolation/schedule.test.ts` lines 1–120 and TSCH2S07a's cases
- `docs/THREAT_MODEL.md` boundary table (`grep -n '^| ' docs/THREAT_MODEL.md | head -40`)

## Owns

- `packages/server/test/isolation/schedule.test.ts` (added cases); repairs in `packages/server/src/schedule/{booking-callers,offers,holds,book}.ts`, each with its case
- `docs/THREAT_MODEL.md` (one row), `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only); measurement output of `pnpm kpi:k1` and `pnpm kpi:k2`

## Do not change

- Every frozen file; the attack cases of TSCH and TSCH2S07a; the tests of TSCH2S01–TSCH2S07b; TINB3's and TOAU's tests; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `tools/**`; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule` passes, with at least 21 distinct `it('TSCH2 attack <n>: …')` cases
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (in the background, one after the other: they share the test database)
- `node tools/checks/findings.mjs --schema` passes
- your report has `New test time: <n> s` (the added cases; budget about 15 s; over it a FINDINGS line and bounded cases, never a dropped one)

## Out of scope

- The inbox tools and the calendars (TSCH2S07a); the restore lock (TSCH2S07b); a rate limit, an endpoint or a feature key.

## For the reviewer (independent: you did not see the work)

For cases 15, 16, 18 and 20, revert the guarded line, see the case fail, restore it, and say which in your report. Check that
each case asserts what its title says, on the real database and real stores, and that no case was weakened to pass. A duplicate
of existing code (a second isolation world) is a MUST finding: replace it with the existing code. Write only your review report.

## From the review of TSCH2S05a2

The record store drops a field the caller may not write and does not refuse the save. That let a user free a booking's time while the
record stayed confirmed (fixed in `cancelBooking`). Attack the same effect elsewhere: a user whose role has the status, the start, the
end or the customer fields of the booking type hidden or read-only, on **booking** (`bookSlot`, `bookOffered`, `schedule.book`): no
live hold may be left for a record that does not say so, and no answer may claim what was not saved.
