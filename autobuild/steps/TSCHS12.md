# TSCHS12 · Independent review of the whole track

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it
finds, so the track's changes to tenant isolation and permissions have their independent review
(`docs/REQUIREMENTS.md` section 12) before the merge. You are that agent: you start fresh, with
this brief only. This review would have run on Fable; under the owner's rule of 9 December 2026
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high and a Fable
pass is owed. Design `docs/design/part-37.md` 5; `autobuild/SPEC.md` Q37.34, Q37.36, Q37.39.

Examine, in this order, each with the code path named:

1. The route map (`packages/db/migrations/platform/3722_*.sql`, `packages/db/src/platform-api.ts`,
   `packages/server/src/schedule/calendly.ts`, `tenant.schedule_calendly`): one tenant per route key, no take-over or release
   by another tenant, claim before the subscription, release on every failure.
2. "Verify, then write" in `packages/server/src/routes/schedule-hooks.ts`: nothing read beyond
   the route, the `tenant.schedule_calendly` row and the box, and nothing written, before the
   signature is proven. The route reads `tenant.schedule_settings` and the binding only after
   the signature is proven;
   unknown key and bad signature indistinguishable; exact bytes; constant time; 180 s both sides.
3. The signing key and the token: sealed, never in an answer, audit row, event, log line, job
   failure or call record (`ConnectorCallInput.clean` in `packages/server/src/connectors/call.ts`).
4. The system store: only `packages/server/src/schedule/records.ts` imports
   `@erp/records/system` among the schedule's files, it serves only the bound booking type, and
   the shared `packages/server/src/binding/by-keys.ts` changed nothing of the inbox's behaviour.
5. The slot race (`packages/server/src/schedule/holds.ts`, `book.ts`, `calendly-events.ts`,
   `sweep.ts`): every insert or move of a non-cancelled hold goes through `writeHold`, which
   locks the tenant's settings row before its overlap query (buffers and every source) in the
   same transaction; there is no other writer; a refused record write releases the hold; a
   repeated `commandId` books once, also for the system (`created_by` null).
6. The procedures (`packages/server/src/procedures/schedule.ts`): member procedures only through
   `ctx.store`; grants and features as `packages/api-contract/src/contract/schedule.ts` states.
7. The jobs (`packages/server/src/schedule/sweep.ts`, `calendly-sync.ts`): the run's tenant only;
   the sweep never cancels a live booking's hold.
8. The role rights (`templates/crm/objects/roles.json`, `schedule_booking.json`): each role's
   rights on `schedule_booking`, `when` conditions included, equal its rights on `task`; no
   `fields` map; no page, navigation or layout entry was added.
9. Reuse (owner, 15 December 2026): no duplicate of code main already had (zone arithmetic beside
   `@erp/formula/dates`, an HMAC check beside `verifyWebhookSignature`, an HTTP client beside the
   gate, a binding beside `by-keys.ts`). A duplicate is a MUST finding: replace it with the
   existing code.

Before your own reading, spot-check TSCHS11's work (it had no reviewer of its own): for cases 1,
2, 5, 7 and 8 of `packages/server/test/isolation/schedule.test.ts`, revert the guarding line, see
the case fail, and restore it (say in the report which line each guards); confirm the
concurrency case (8) and KS2 of `packages/server/test/schedule/book.test.ts` really run on
separate connections at once; confirm `packages/permissions/test/matrix/part-37-oracle.ts` is
written from the spec, not copied from `roles.json`. A case that still passes, or does not test
what its title says, is a finding: make it assert what its title says.

Each defect: repair it with a test that fails without the repair. A defect rated medium or higher
that you cannot repair here goes to `docs/security/findings.json` (`docs/HOWTO.md` "Close a
security finding"; `"step": "open"` with a reason) with one `docs/HUMAN_TODO.md` item and
`node tools/checks/findings.mjs --report --write`. Each finding you repair is recorded with
`"step": "TSCHS12"` and `closedBy` naming the test file that holds its id, and
`docs/security/findings.lock.json` gets the same step. Problems outside this track go into your
report under `For the chain session:` (not repaired here, `autobuild/CHAIN.md` rule 7). Finally
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSCH | TSCHS12 | independent whole-track review (route, signature, system store, slot race) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md |`.

## Read

- `docs/design/part-37.md` sections 5, 6; `autobuild/SPEC.md` Q37.34–Q37.39
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/schedule/**`, `packages/server/src/binding/**`,
  `packages/server/src/routes/schedule-hooks.ts`, `packages/server/src/procedures/schedule.ts`,
  `packages/server/src/connectors/{call,registry}.ts`, `connectors/types/calendly.ts`,
  `packages/scheduling/src/**`, `templates/crm/objects/roles.json`, `schedule_booking.json`, and
  new additive migrations `3725_…` to `3729_…` (never an edit of
  an applied file), with tests under `packages/server/test/**`, `packages/db/test/**`, `packages/scheduling/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `node tools/checks/findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `autobuild/FABLE_OWED.md` (one row)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack and matrix cases of TSCHS11 (add cases, never loosen one); `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TSCHS12`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/permissions/test/matrix/part-37.test.ts` passes
- `pnpm kpi:k1 --gate` passes (run it in the background)
- your report lists each of the nine points and the spot-checks with what you checked and found, and `For the chain session:`

## Out of scope

- New features; style changes; the acceptance run (TSCHS13).

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs this step made (its diff since TSCHS11's commit): each is correct, has a
test that fails without it, weakens no earlier test, and every finding entry is honest. Do not
read `autobuild/reports/TSCHS12.md` before you have formed your own findings.
