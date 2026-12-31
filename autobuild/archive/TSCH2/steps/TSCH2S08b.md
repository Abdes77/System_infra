# TSCH2S08b · Independent review B: tokens, connectors, calendar writes, procedures, tables, restore lock

> **Reviewer, before your first command:** the step's commit holds the builder's report. Read the diff with `-- . ':!autobuild'` and open
> nothing in `autobuild/reports/` until your own findings are written down.

## Outcome

An agent that saw none of the work reads the outside-call, permission, table and restore side of the track's diff against `main`
and repairs what it finds (`docs/REQUIREMENTS.md` section 12). You are that agent: you start fresh, with this brief only.
TSCH2S08a reviewed the booking callers, the AI tools, the caller lock and the busy spans; do not redo it. Design
`docs/design/part-37.md` 2 (M2), 5; `autobuild/SPEC.md` Q37.50, Q37.51, Q37.54, Q37.55, Q37.57.

**Model.** This is one of the two reviews of the track that the owner's rule of 22 December 2026 on models requires on Fable (a
change to tenant isolation and permissions). The plan holds it at opus/high; just before it starts the orchestrator switches it to
fable/high by a replan when the account's Fable usage for the week is under 70 % (`autobuild/PLAN_REVIEW.md`, "Order 14"). Your
report has the line `Model: <model>`, as `autobuild/plan.json` holds it for this step. On Opus, add its row to
`autobuild/FABLE_OWED.md` (below).

Examine, in this order, each with the code path named:

1. Tokens and secrets: TOAU's flow is used unchanged (`connectors/oauth/**`); no answer of `schedule.calendars.*`, audit row,
   outbox payload, log line, job failure or `tenant.connector_calls` row holds an access or refresh token, a verifier or a
   state; the calendar operations send the token only as `{{secret:oauthAccessToken}}`.
2. The connectors (`connectors/types/{google,microsoft}-calendar.ts` and the input checks they share,
   `connectors/types/calendar-inputs.ts`; `schedule/calendars/{provider,google,microsoft}.ts`,
   `packages/scheduling/src/calendars/*`): no input or answer reaches a host, path, query or header unchecked (calendar ids,
   page and skip tokens, Graph's next link); the OAuth scopes are the least the features need; no missing `OAUTH_*` variable
   stops an app from starting (the sign-in is refused `oauth_not_configured`).
3. Calendar writes (`schedule/calendars/sync.ts`): each event created once and deleted once across overlapping runs; a hold
   failing for good leaves the selection; only the named booking fields reach the calendar, inert
   (`packages/scheduling/src/text.ts`); the job of A never calls a connection for B; no transaction open during a vendor
   call; an event is left out of the busy time only by the id on a hold of the same tenant, inside that hold's times
   (`bookedEvents`): no event of another tenant's booking is ever left out of a tenant's busy time.
4. `busy_cache` (`tenant.schedule_calendars`): spans only, no event text.
5. The procedures (`schedule/calendars/link.ts`, `procedures/schedule.ts`, `packages/api-contract/src/contract/schedule.ts`):
   feature, grant `customize`, effect; `connect` also requires `config.edit.workflows` and `connectors.oauth` (decided; check
   it holds); only the tenant's own calendar connection; `choose` fills the cache at once.
6. The tables (`packages/db/migrations/tenant/3730_*`, `3731_*`, `3732_*`, `3733_*`): protected, keys starting with `tenant_id`,
   checks that keep text, names and raw tokens out (`caller_key` of `schedule_holds` and `schedule_offers`), restore kind `keep`.
7. The restore lock (`packages/server-admin/src/restore/swap.ts`, `lockBeforeSwap` in `packages/db/src/tenant-tables.ts`):
   taken before any row is replaced, from the manifest only, no deadlock with the hold writers, `chooseCalendar`, the
   calendar job or the built-in replay steps; the `TSCH2S07b` cases of
   `packages/server-admin/test/restore/swap.test.ts` fail without it (try it).
8. Reuse (owner, 15 December 2026): no second OAuth flow, token store or refresh beside TOAU's, no HTTP client beside the
   gate, no third `plainLine`, no connection service beside `connections.*`. A duplicate is a MUST finding: replace it.

Before your own reading, spot-check TSCH2S07a's cases 7 and 9 (`TSCH2 attack 7:`, `9:` of
`packages/server/test/isolation/schedule.test.ts`): revert the guarding line, see the case fail, restore it, and say which line
each guards.

Each defect: repair it with a test that fails without the repair. Finding ids are the track's own: the
first of `F-3730` to `F-3739` not yet in `docs/security/findings.json` (after TSCH2S08a's), the item of an open one `12.<same
number>` (`autobuild/steps/TSCH2-common.md`). Open findings, closed
findings (`"step": "TSCH2S08b"`, `closedBy`, the lock) and `For the chain session:` exactly as `docs/HOWTO.md` "Close a
security finding" and TSCH2S08a's brief say; flakes and timings near a limit as lines in `autobuild/FINDINGS.md` (id
`TSCH2-08b-<n>`).

**FABLE_OWED.** Only this review and TSCH2S08a may be owed on Fable; the reviews of the other steps are final on Opus and get no
row. Read `model` of both steps in `autobuild/plan.json`. For each of the two that is not `fable`, add one row to the table of
`autobuild/FABLE_OWED.md`: `| TSCH2 | <step> | independent review (section 12, isolation and permissions) of <its scope>, done on
Opus at high because Fable usage was at 70 % or more; owed on Fable after the reset | autobuild/archive/TSCH2/ |`. For one that
ran on `fable`, write no row. The gate compares the rows with the plan.

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `docs/design/part-37.md` sections 2 (M2), 5; `autobuild/SPEC.md` "Requirements"
- `git fetch origin main`, then `git diff origin/main...HEAD --stat` (three dots: only the track's own changes; never merge main), then the files named above
- `docs/HOWTO.md` "Close a security finding"; the head of `autobuild/FABLE_OWED.md`
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/connectors/types/{google,microsoft}-calendar.ts`, `packages/server/src/connectors/types/calendar-inputs.ts`, `packages/server/src/schedule/calendars/**`, `packages/scheduling/src/{calendars,text}*`, `packages/server/src/procedures/schedule.ts`, `packages/api-contract/src/contract/schedule.ts`, `packages/server-admin/src/restore/swap.ts`, `packages/db/src/tenant-tables.ts`, and new additive migrations `3734_…` to `3739_…` (never an edit of an applied file), with tests under `packages/server/test/**`, `packages/scheduling/test/**`, `packages/server-admin/test/restore/**`, `packages/db/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `autobuild/FABLE_OWED.md` (the rows above), `autobuild/FINDINGS.md` (dated lines)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack cases of TSCH, TSCH2S07a and TSCH2S07c, the TSCH2-KS3, TSCH2-KS4 and TSCH2-KS5 cases and the `TSCH2S07b` cases (add cases, never loosen one); `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `node tools/checks/findings.mjs --closed TSCH2S08b`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/scheduling/test packages/server/test/connectors packages/server/test/procedures/schedule-calendars.test.ts packages/server-admin/test/restore packages/db/test/schedule-calendars.test.ts packages/db/test/tenant-tables.test.ts` passes; `pnpm kpi:k1 --gate` passes (run it in the background)
- `autobuild/FABLE_OWED.md` has a TSCH2 row for exactly those of TSCH2S08a and TSCH2S08b that did not run on Fable, and none for another step
- your report lists each of the eight points and the spot-checks with what you checked and found, and `For the chain session:`

## Out of scope

- The booking side (TSCH2S08a); new features; style; the acceptance run (TSCH2S09).

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs and rows this step made (its diff since TSCH2S08a's commit): each repair is correct, has a test that
fails without it and weakens no earlier test; every finding entry and FABLE_OWED row is honest. A duplicate of existing code
is a MUST finding. Do not read `autobuild/reports/TSCH2S08b.md` before you have formed your own findings.

## Independence

The step reviewers saw the builders' reports before they had formed their own findings, because the reports are in the same
commits as the code: read every diff with `-- . ':!autobuild'`. This step is the
independent review that counts: form your findings from the briefs and the diff first, and open no file of `autobuild/reports/`
(not by a search over the folder either) until they are written down. Say in the report that you did.

## Left over from TSCH2S07b: judge these three restore gaps

Read in the code, not reproduced: `autobuild/FINDINGS.md` TSCH2-07b-2 (a swap that commits between `bookSlot`'s hold and its record
leaves a live record without a hold) and TSCH2-07b-3 (a tenant without a live `schedule_settings` row gives the swap nothing to lock),
and the low finding of `autobuild/reports/TSCH2S07b.review.md` (a waiting holds sweep applies its old plan to restored holds). For each:
can it end in a double booking or a lost one, how likely, and is the repair small and inside this track's code? Repair with a test if
so; otherwise a `For the chain session:` line in your report that says what it takes.

## For the reviewer: repair finding TSCH2-08b-2 (decided by the orchestrator, 23 December 2026)

`writeEvents` (`packages/server/src/schedule/calendars/sync.ts`) stops at the first failure that may pass, so one booking whose event
always answers such a failure holds back every later booking's event. Without a new column: a run that meets such a failure on one hold
goes on to the next one and throws the first failure at the end of its batch, so the queue still tries again. It stops at once after
three such failures in a row (the vendor is down), and a refused connection still ends the run as today. Cases, both vendors: the first
of three bookings always answers 503 → the other two get their events, the job still fails and is tried again; everything answers 503 →
at most three calls in the run; one create and one delete per booking hold as before. Change the line in `autobuild/FINDINGS.md` to
"repaired" and add a `TSCH2S08b:` line to `docs/DECISIONS.md`.
