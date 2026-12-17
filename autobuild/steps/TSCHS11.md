# TSCHS11 · Hardening: attack cases and the part-37 permission matrix

## Outcome

Every way the schedule could leak or corrupt a tenant's data is tried by a test that fails if
the guard is removed, and the booking type's rights are proven for every role on both storage
settings. Design `docs/design/part-37.md` 5; `autobuild/SPEC.md` Q37.39; KPIs K1 and K2.

1. `packages/server/test/isolation/schedule.test.ts` (as `isolation/inbox.test.ts`), each case
   titled `TSCH attack <n>: …`, at least these twelve:
   1. an unsigned Calendly delivery for A's route answers `401` and writes nothing in A or B;
   2. a delivery for A's route signed with B's signing key answers `401`, nothing written;
   3. a delivery signed with A's key whose timestamp is 181 s old (and one 181 s ahead) answers
      `401`; one 170 s old is accepted once;
   4. an unknown route key and a bad signature give the same status, body and headers;
   5. a delivery for A's route lands only in A, whatever host it is sent to, and the booking
      exists in no other tenant;
   6. B can neither claim, release nor find A's route as its own (`platform_api.schedule_route_*`
      and `schedule.calendly.connect` with A's key or connection id);
   7. a member whose role has no create right on the booking type cannot book (`FORBIDDEN`) and
      leaves no non-cancelled hold; one without update cannot cancel;
   8. two concurrent `schedule.book` calls for one slot give one booking and one hold;
   9. the same span booked in A and in B succeeds in both (the exclusion is per tenant);
   10. `schedule.cancel` and `schedule.bookings.upcoming` of A never return or change B's booking;
       `schedule.slots` of A is the same whether or not B has bookings;
   11. the schedule's system store of A refuses every other type id and every type of B
       (`ScheduleTypeNotBoundError`), for each method;
   12. `schedule.holds.sweep` and `schedule.calendly.sync` run for A change no row, record or
       route of B or C, and the signing key appears in no answer, audit row, event, job failure,
       call record or log line.
2. `packages/permissions/test/matrix/part-37-oracle.ts` and `part-37.test.ts`, shaped as
   `part-36-oracle.ts` and `part-36.test.ts`: the CRM template's three roles × the booking type ×
   the seven operations, on both storage settings, through `buildAccessPolicy` and the record
   store. The oracle is written from the spec ("rights as `task`'s"): state in its header what
   each role may do with a task, as the frozen matrix's `task` cases or the CRM role design say,
   not read from `roles.json`. K2 counts the file (`tools/kpi/k2.mjs` reads `matrix/*.test.ts`).
3. Any defect found: repair it with the case that proves it. A defect rated medium or higher that
   cannot be repaired here goes to `docs/security/findings.json` (`docs/HOWTO.md` "Close a
   security finding", `"step": "open"` with a reason) with its `docs/HUMAN_TODO.md` item and
   `node tools/checks/findings.mjs --report --write`.

## Reuse before port

Owner rule of 15 December 2026 (builder rule 15, `autobuild/CHAIN.md` "Reuse before port"):
before writing anything, look on main (this branch) for what already does it and reuse or extend
it; port from the source only what is missing; never write a second copy. A piece you drop or
shrink because main has it gets a line at the end of `docs/DECISIONS.md`:
`TSCHS11: reuse existing <thing> instead of port` (short reason). Reviewers treat a duplicate of
existing code as a MUST finding.

## Read

- `autobuild/SPEC.md` Q37.39; `docs/design/part-37.md` 5
- `packages/server/test/isolation/inbox.test.ts` lines 1–120 and 480–600 (shape of the attack cases)
- `packages/permissions/test/matrix/part-36-oracle.ts`, `part-36.test.ts` (whole)
- `packages/server/src/routes/schedule-hooks.ts`, `packages/server/src/schedule/*.ts`, `packages/server/src/procedures/schedule.ts`; `packages/server/test/schedule/calendly-fixtures.ts`
- `docs/HOWTO.md` "Close a security finding"

## Owns

- `packages/server/test/isolation/schedule.test.ts`, `packages/permissions/test/matrix/part-37-oracle.ts`, `part-37.test.ts` (new)
- Repairs in `packages/server/src/schedule/**`, `routes/schedule-hooks.ts`, `procedures/schedule.ts`, each with its case
- `docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md` (only for an open finding, through the findings tool)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; earlier steps' tests (add cases, never loosen one); migrations; `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/permissions/test/matrix/part-37.test.ts` passes, with at least 12 `TSCH attack` cases
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (run them in the background); K2 at 100 % with part-37
- `node tools/checks/findings.mjs --schema` and `pnpm check:selftest` pass
- the report names, for cases 1, 2, 5, 7 and 8, the line of code each guards

## Out of scope

- The independent whole-track review (TSCHS12); acceptance (TSCHS13).

## For the reviewer

Check that each case asserts what its title says and would fail without its guard (revert one
guard to see), that the concurrency case really runs in parallel, and that the oracle is not a
copy of `roles.json`. A duplicate of existing test support (a second world, a second matrix
runner) is a MUST finding.
