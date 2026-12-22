# TSCH2S08a · Independent review A: the AI tools' reach, the lead rule and lock, busy spans

## Outcome

An agent that saw none of the work reads the AI side of the track's diff against `main` and repairs what it finds, so the
track's changes to tenant isolation have their independent review (`docs/REQUIREMENTS.md` section 12) before the merge.
You are that agent: you start fresh, with this brief only. This review would have run on Fable; under the owner's rule of 9
December 2026 (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high and a Fable pass is owed.
A second fresh agent (TSCH2S08b) reviews the outside calls, tokens, procedures, tables and the restore lock; stay on yours.
Design `docs/design/part-37.md` 2 (M4), 5; `autobuild/SPEC.md` Q37.53, Q37.55.

Examine, in this order, each with the code path named:

1. The tools' reach (`packages/server/src/inbox/ai/tools/schedule.ts`, `tools/providers.ts`, the merge in
   `inbox/ai/reply/generate.ts`, `reply/job.ts`, `reply/commit.ts`): tenant, conversation, lead, mode and features come only from
   the claim, the context and the run's one runtime row, and the model route (`ai.route_eu`) is passed on unchanged; `book_meeting` books only a slot offered in this conversation (`inbox_ai_turns.offered_slots`)
   and free at booking time; `book_meeting` and `cancel_meeting` exist only in `auto` mode; a turn whose guard fails leaves
   no booking it made; `cancel_meeting` reaches only this lead's AI bookings; the tools exist only with `schedule.core` and
   `inbox.ai.reply` on and the schedule bound; no second model loop (only `inboxModelTurn`).
2. The prompt part and its version (`inbox/ai/prompt/build.ts`): the default prompt is byte-identical; the part keeps
   customer text as data and matches the tools' rules; the version rule is deterministic and bounded.
3. The lead rule and the lock (`packages/server/src/schedule/holds.ts`, `book.ts`): the lead's one future booking is checked
   under the settings row lock, before the write, in the same transaction; `leadBookings` re-checks ids through the store.
4. Busy spans (`schedule/calendars/busy.ts`, `slots.ts`, `book.ts`): `calendarBusy` is required and reaches `bookSlot`'s
   re-check, not only the offer; a stale or refused calendar blocks more, never less; own events are not counted twice.
5. Reuse (owner, 15 December 2026): no duplicate of a tool runner or model loop beside TINB3's `turnTools` and
   `inboxModelTurn`, of a slot search or preference parser beside `@erp/scheduling`, of a booking path beside `bookSlot`.
   A duplicate is a MUST finding: replace it with the existing code.

Before your own reading, spot-check TSCH2S07a's work: for cases 1, 3, 4 and 6 of `packages/server/test/isolation/schedule.test.ts`
(`TSCH2 attack <n>:`), revert the guarding line, see the case fail, restore it, and say which line each guards; confirm that
the concurrency cases (`TSCH2 attack 6`, the two-lead TSCH2-KS3 case of `packages/server/test/schedule/ai-tools.test.ts`, the
concurrent case of `lead-bookings.test.ts`) really run on separate connections at once. A case that still passes, or does not
test what its title says, is a finding: make it assert what its title says.

Each defect: repair it with a test that fails without the repair. Finding ids are the track's own: the first of `F-3730` to
`F-3739` not yet in `docs/security/findings.json`, the item of an open one `12.<same number>`
(`autobuild/steps/TSCH2-common.md` "Ids carry the track"). A defect rated medium or higher that you cannot repair goes to `docs/security/findings.json` as `"step":
"open"` with a reason, one `docs/HUMAN_TODO.md` item and `node tools/checks/findings.mjs --report --write` (`docs/HOWTO.md`
"Close a security finding"). A finding you repair gets `"step": "TSCH2S08a"` and `closedBy` naming the test file holding its
id, and `docs/security/findings.lock.json` the same step. Problems outside this track: your report under `For the chain
session:` (`autobuild/CHAIN.md` rule 7); flakes and timings near a limit also a line in `autobuild/FINDINGS.md` (id
`TSCH2-08a-<n>`). You
do not write `autobuild/FABLE_OWED.md` (TSCH2S08b does, for both reviews).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `docs/design/part-37.md` sections 2 (M4), 5; `autobuild/SPEC.md` "Requirements"
- `git fetch origin main`, then `git diff origin/main...HEAD --stat` (three dots: only the track's own changes; never merge main), then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/inbox/ai/tools/**`, `inbox/ai/reply/{generate,job,commit}.ts`, `inbox/ai/prompt/build.ts`, `packages/server/src/schedule/{holds,book,slots}.ts`, `schedule/calendars/busy.ts`, with tests under `packages/server/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `autobuild/FINDINGS.md` (dated lines)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack cases of TSCH and TSCH2S07a and the TSCH2-KS3, TSCH2-KS4 cases (add cases, never loosen one); migrations; `e2e/**`.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `node tools/checks/findings.mjs --closed TSCH2S08a`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/server/test/inbox/ai` passes
- your report lists each of the five points and the spot-checks with what you checked and found, and `For the chain session:`

## Out of scope

- Tokens, connectors, calendar writes, procedures, tables, restore lock (TSCH2S08b); new features; style.

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs this step made (its diff since TSCH2S07b's commit): each is correct, has a test that fails without
it, weakens no earlier test, and every finding entry is honest. A duplicate of existing code is a MUST finding. Do not read
`autobuild/reports/TSCH2S08a.md` before you have formed your own findings.
