# TINTS13 · Independent review of the whole track

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it
finds, so the track's changes to tenant isolation and permissions have their independent review
(`docs/REQUIREMENTS.md` section 12) before the merge. You are that agent: you start fresh, with
this brief only. This review would have run on Fable; under the owner's rule of 9 December 2026
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high and a Fable pass
is owed.

Examine, in this order, each with its code path:

1. **Mapping limits** (`packages/server/src/integrations/mapping.ts`,
   `packages/server/src/procedures/integrations.ts`): a rule's mapping and conditions name only
   fields the saver could read at save time and the rule's role does not hide; a hidden field is
   refused exactly like an unknown one; the saver must hold all of the role (`coverIssues`).
2. **Hidden fields at delivery** (`integrations/records.ts`, `deliver.ts`): every push re-reads
   the record through the role's store; a field hidden later never leaves; nothing imports
   `@erp/records/system`; `docs/contracts/permissions.md` §6.1 is unchanged.
3. **The journal's re-check of ids** (`procedures/integrations.ts`): `events.list`, `.retry` and
   `rules.test` answer only for records `ctx.store` returned in that call; nothing of another
   tenant is reachable by any id (rule, connection, event, record).
4. **Tokens and secrets**: tokens only as `{{secret:…}}` placeholders in the vendor connectors
   (`packages/server/src/connectors/types/{hubspot,gohighlevel,housecall-pro}.ts`); no token in
   an answer, audit row, event, journal row, call record, job failure or log line; vendor answers
   reduced to ids and codes.
5. **Exactly-once and bounds** (`plan.ts`, `deliver.ts`, `sweep.ts`): one row per event and
   rule, one push per row, one vendor object per record and rule, retries end within 24 hours of
   `created_at`, the call quota counted.
6. **The check exception and the call source** (reviewed in TINTS04 and TINTS01; read again) (`tools/checks/no-crm-code.mjs`,
   `packages/db/migrations/tenant/3752_connector_calls_source_integrations.sql`): narrow, recorded.
7. **Reuse**: any second copy of code main already has (an HTTP client, a phone or email
   normalizer, a store, a retry loop, a stable-JSON hash) is a MUST: replace it with the existing
   code.

TINTS12 had no review of its own: you are it. Before your own reading, spot-check **every**
attack of `packages/server/test/isolation/integrations.test.ts`: revert the guarding line in the
code, see the case fail, and restore it (name the line in the report). A case that still passes
is a finding: make it assert what its title says. Also check the save check uses both halves
(`coverIssues` and publish-check's `conditionIssues`), the sweep leaves no row pending for ever,
and every commit of the jobs names an event.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair here goes to `docs/security/findings.json` (format of
`docs/HOWTO.md` "Close a security finding"; `"step": "open"` with a reason, a `docs/HUMAN_TODO.md`
item and `node tools/checks/findings.mjs --report --write`). Each finding you repair is recorded
with `"step": "TINTS13"` and `closedBy` naming the test file that holds its id, and
`docs/security/findings.lock.json` gets the same step. Problems outside this track go into your
report under `For the chain session:` (not repaired here, `autobuild/CHAIN.md` rule 7). Finally
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINT | TINTS13 | independent whole-track review (mapping limits, hidden fields, journal re-checks, tokens) done on Opus at high; Fable second look owed | git log --oneline --grep '^TINTS13' |`.

## Read

- `autobuild/SPEC.md` Q37.72, Q37.74, Q37.75, Q37.77; `docs/design/part-37.md` sections 2 (M1, M2), 5
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/integrations/**`, `packages/server/src/procedures/integrations.ts`,
  `packages/server/src/connectors/types/{hubspot,gohighlevel,housecall-pro}.ts`,
  `packages/server/src/connectors/call.ts`, `tools/checks/no-crm-code.mjs`, and new additive
  migrations `packages/db/migrations/tenant/3753_…` to `3759_…` (never an edit of an applied
  file), with tests under `packages/server/test/**`, `packages/db/test/**`, `tools/checks/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `node tools/checks/findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding)
- `autobuild/FABLE_OWED.md` (one row)

## Do not change

- Every frozen file; `tools/kpi/**`; the attack cases of TINTS12 (add cases, never loosen one); `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TINTS13`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/integrations.test.ts packages/server/test/integrations` passes (without `INTEGRATIONS_KPI`)
- `pnpm kpi:k1 --gate` passes (run it in the background)
- `autobuild/FABLE_OWED.md` has the TINTS13 row; your report lists each of the seven points with what you checked and found, and `For the chain session:`

## Out of scope

- New features; style changes; the acceptance run (TINTS14).

## For the reviewer (independent: you did not see the work)

Review only the repairs TINTS13 made: its commits (`git log --oneline --grep '^TINTS13'`) and the
tests it added or changed. Each repair is correct, has a test that fails without it, weakens no
earlier test or attack, and each finding entry is honest. If TINTS13 made no repair, confirm that
from the diff and stop. Always write `autobuild/reports/TINTS13.review.md`, even with no
findings. Do not read `autobuild/reports/TINTS13.md` before you have formed your own findings.
