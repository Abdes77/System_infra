# TSCH2S08b · Independent review B: tokens, connectors, calendar writes, procedures, tables, restore lock

## Outcome

An agent that saw none of the work reads the outside-call, permission, table and restore side of the track's diff against
`main` and repairs what it finds (`docs/REQUIREMENTS.md` section 12), and records every Fable-owed review of the track. You
are that agent: you start fresh, with this brief only. It would have run on Fable; under the owner's rule of 9 December 2026
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at high and a Fable pass is owed. TSCH2S08a
reviewed the AI tools, the lead lock and the busy spans; do not redo it. Design `docs/design/part-37.md` 2 (M2), 5;
`autobuild/SPEC.md` Q37.50, Q37.54, Q37.55, Q37.57.

Examine, in this order, each with the code path named:

1. Tokens and secrets: TOAU's flow is used unchanged (`connectors/oauth/**`); no answer of `schedule.calendars.*`, audit row,
   outbox payload, log line, job failure or `tenant.connector_calls` row holds an access or refresh token, a verifier or a
   state; the calendar operations send the token only as `{{secret:oauthAccessToken}}`.
2. The connectors (`connectors/types/{google,microsoft}-calendar.ts`, `schedule/calendars/{provider,google,microsoft}.ts`,
   `packages/scheduling/src/calendars/*`): no input or answer reaches a host, path, query or header unchecked (calendar ids,
   page and skip tokens, Graph's next link); the OAuth scopes are the least the features need.
3. Calendar writes (`schedule/calendars/sync.ts`): each event created once and deleted once across overlapping runs; a hold
   failing for good leaves the selection; only the named booking fields reach the calendar, inert
   (`packages/scheduling/src/text.ts`); the job of A never calls a connection for B; no transaction open during a vendor
   call.
4. `busy_cache` (`tenant.schedule_calendars`): spans only, no event text.
5. The procedures (`schedule/calendars/link.ts`, `procedures/schedule.ts`, `packages/api-contract/src/contract/schedule.ts`):
   feature, grant `customize`, effect; `connect` also requires `config.edit.workflows` and `connectors.oauth` (decided; check
   it holds); only the tenant's own calendar connection; `choose` fills the cache at once.
6. The tables (`packages/db/migrations/tenant/3730_*`, `3731_*`, `3732_*`): protected, keys starting with `tenant_id`,
   checks that keep text out, restore kind `keep`.
7. The restore lock (`packages/server-admin/src/restore/swap.ts`, `lockBeforeSwap` in `packages/db/src/tenant-tables.ts`):
   taken before any row is replaced, from the manifest only, no deadlock with the hold writers; the `TSCH2S07b` cases of
   `packages/server-admin/test/restore/swap.test.ts` fail without it (try it).
8. Reuse (owner, 15 December 2026): no second OAuth flow, token store or refresh beside TOAU's, no HTTP client beside the
   gate, no third `plainLine`, no connection service beside `connections.*`. A duplicate is a MUST finding: replace it.

Before your own reading, spot-check TSCH2S07a's cases 7 and 9 (`TSCH2 attack 7:`, `9:` of
`packages/server/test/isolation/schedule.test.ts`): revert the guarding line, see the case fail, restore it, and say which line
each guards.

Each defect: repair it with a test that fails without the repair. Finding ids: the next free id after what
`docs/security/findings.json` holds then (after TSCH2S08a's; a renumbering gets a DECISIONS line). Open findings, closed
findings (`"step": "TSCH2S08b"`, `closedBy`, the lock) and `For the chain session:` exactly as `docs/HOWTO.md` "Close a
security finding" and TSCH2S08a's brief say; flakes and timings near a limit as dated lines in `autobuild/FINDINGS.md`.

**FABLE_OWED** (reviewers write only their own report, so this step owns the track's rows). In the table of
`autobuild/FABLE_OWED.md`, in its format `| TSCH2 | <step> | <what Fable was to do> | autobuild/archive/TSCH2/FABLE_OWED.md |`,
make sure there is one row for each independent review: TSCH2S01 (tables), TSCH2S02 (Google connector: scopes, token),
TSCH2S04 (sync job: tenant row and connection), TSCH2S05b (AI booking tools), TSCH2S05c (prompt part), TSCH2S06 (procedures,
grants), TSCH2S07b (restore lock order), TSCH2S08a and TSCH2S08b (whole-track reviews), each "done on Opus at high; Fable
second look owed". For a step whose `autobuild/reports/<id>.review.md` is missing or empty, write the row as `| TSCH2 | <id> |
review dropped, covered by TSCH2S08a/TSCH2S08b | … |` and name it in your report.

## Read

- `docs/design/part-37.md` sections 2 (M2), 5; `autobuild/SPEC.md` "Requirements"
- `git fetch origin main`, then `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"; the head of `autobuild/FABLE_OWED.md` and its TSCH rows
- Do not read `autobuild/reports/**` before you have formed your own findings (the `.review.md` files only for the FABLE_OWED rows, after).

## Owns

- Repairs in `packages/server/src/connectors/types/{google,microsoft}-calendar.ts`, `packages/server/src/schedule/calendars/**`, `packages/scheduling/src/{calendars,text}*`, `packages/server/src/procedures/schedule.ts`, `packages/api-contract/src/contract/schedule.ts`, `packages/server-admin/src/restore/swap.ts`, `packages/db/src/tenant-tables.ts`, and new additive migrations `3733_…` to `3739_…` (never an edit of an applied file), with tests under `packages/server/test/**`, `packages/scheduling/test/**`, `packages/server-admin/test/restore/**`, `packages/db/test/**`
- `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding), `autobuild/FABLE_OWED.md` (the rows above), `autobuild/FINDINGS.md` (dated lines)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the attack cases of TSCH and TSCH2S07a, the KS3 and KS4 cases and the `TSCH2S07b` cases (add cases, never loosen one); `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TSCH2S08b`, `--schema` and `--report` exit 0
- `pnpm test` of the isolation file, the connector, sync, procedure and swap test files (the step's check) passes; `pnpm kpi:k1 --gate` passes (run it in the background)
- every row of the FABLE_OWED list above exists, each with its `.review.md` or marked "review dropped"
- your report lists each of the eight points and the spot-checks with what you checked and found, and `For the chain session:`

## Out of scope

- The AI side (TSCH2S08a); new features; style; the acceptance run (TSCH2S09).

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs and rows this step made (its diff since TSCH2S08a's commit): each repair is correct, has a test that
fails without it and weakens no earlier test; every finding entry and FABLE_OWED row is honest. A duplicate of existing code
is a MUST finding. Do not read `autobuild/reports/TSCH2S08b.md` before you have formed your own findings.
