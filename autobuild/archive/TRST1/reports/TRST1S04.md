STATUS: DONE

# TRST1S04 · Neon source with recorded answers and the skipped live test

Attempt 2. The adapter, tests, fixtures, live test, allow-list entry, `.env.example` lines and
the HUMAN_TODO line from attempt 1 are kept as they were. Attempt 1 failed only in TRST1S03's
frozen `source.test.ts` ("opens the latest capture ... and closes it", 5 s timeout), not in any
file of this step: the case makes twelve `create database ... template` copies of a capture of
the local `erp_test`, and `erp_test` had grown to 322 MB of rows left by earlier test runs
(audit_log 61 MB, outbox 49 MB, 18 336 test tenants), so the copies took more than 5 s. Fixed
in the environment: `erp_test` dropped and made again with `pnpm db:setup` and
`pnpm db:migrate --target test` (local test data only; recorded in `docs/DECISIONS.md`). After
that the case takes 0.85 s; after one full `pnpm verify` (erp_test back to 79 MB) it takes 1.7 s.

## Done when

- `pnpm verify` exits 0
  - Ran in the background: `pnpm verify` → `Test Files 666 passed | 15 skipped (681)`,
    `Tests 25329 passed | 24 skipped (25353)`, `verify: ok`, exit 0.
- `pnpm test packages/server-admin/test/restore/neon.test.ts packages/server-admin/test/restore/source.test.ts` passes
  - Ran (with `packages/db/test/snapshot.test.ts`, the orchestrator's command) three times, the
    last after the full verify: `Test Files 3 passed (3)`, `Tests 37 passed (37)`; the formerly
    failing case `✓ ... opens the latest capture at or before the moment, and closes it 1681ms`.
- `pnpm check` passes (`egress-only`, `env-example`, `db-access` included)
  - Run inside `pnpm verify`: `db-access ok: 1634 files outside packages/db`,
    `env-example ok: 103 variables declared`, `egress-only ok: ... 9 allowed in
    tools/checks/egress-allow.json` (the new entry for `packages/server-admin/src/restore/neon.ts`).
- the live test is skipped without `NEON_API_KEY`
  - `pnpm test:live restore-neon` → `Test Files 1 skipped (1)`, `Tests 1 skipped (1)`. With a
    key and no `NEON_PROJECT_ID` the test throws (a failure, not a skip).
- `neon.test.ts` proves a Neon endpoint host passes the snapshot host rule and another host is refused
  - Case "registers the Neon host suffix: a Neon endpoint host passes the snapshot host rule,
    another is refused" (and "refuses an endpoint host that is not a Neon host"); both pass.
  - The other cases of `neon.test.ts` (recorded answers under
    `packages/server-admin/test/restore/fixtures/neon/`, injected `fetch`): method, path and body
    of each call; waiting through a pending answer to a ready one; the bounded wait giving
    `source_failed` and deleting the branch it made; retry without expiry; close deletes (twice
    safe, waits through HTTP 423); window from `history_retention_seconds`; sweep deletes only
    `erp-restore-*` branches created before the moment, across pages; a missing project id is
    `source_unavailable` before any call; the computed `NEON_PROJECT_ID_<ID>` name; one branch per
    project; an error answer gives `source_failed` with the status only (no key, body or URL);
    the key only in `Authorization`, only to the API host, `redirect: 'error'`; `restoreSource`
    selects neon with key and project and refuses without them.

## Existing code (rule 14)

Searched the npm registry for `@neondatabase/api-client` (2.7.3, Apache-2.0) and read its
published OpenAPI types to confirm the paths and fields used: `POST /projects/{id}/branches`
(`branch.name`, `branch.parent_timestamp`, `branch.expires_at`, `endpoints[].type`),
`GET /projects/{id}/branches?search&limit&cursor` (`pagination.next`),
`GET/DELETE /projects/{id}/branches/{branch_id}`, `GET /projects/{id}/branches/{id}/endpoints`,
`POST /projects/{id}/endpoints`, `GET /projects/{id}/endpoints/{endpoint_id}`
(`current_state`, `host`), `GET /projects/{id}` (`history_retention_seconds`). Not added as a
dependency; nothing copied (calls leave only from the allow-listed `neon.ts` through the
injected `fetch`). Nothing from n8n.

## Deviations

- `restoreSource()` also passes `projectIds` (every `NEON_PROJECT_ID*` in the environment) so
  `window()` and `sweep()` cover every configured project; `window()` is the latest of the
  projects' starts so every database can reach the moment.
- The expiry is asked for and, when a project refuses the field (400/403/422), the branch is
  made again without it (Neon offers the expiry only on some plans); close and sweep delete it
  either way. `sweep` also skips a default or protected branch.
- Not in this step's files: the local `erp_test` database was dropped and made again (see top);
  no code or test outside "Owns" was changed. Risk for later steps: TRST1S03's copy case grows
  with the size of `erp_test`, which grows by roughly 65 MB per full `pnpm verify`; around
  250-300 MB it passes 5 s again. The orchestrator may want a test-database prune or a fresh
  `erp_test` between runs (tools/db/global-setup.mjs closes old tenants but keeps their rows).
- Three lines added at the end of `docs/DECISIONS.md` (expiry/423 handling, window and sweep
  limits, the test-database reset).

## Skipped

- The live Neon check `packages/server-admin/test/live/restore-neon.live.test.ts` (no
  `NEON_API_KEY` here): `docs/HUMAN_TODO.md` item 12.TRST1-1; the line added under it gives the
  command built: `NEON_API_KEY=… NEON_PROJECT_ID=restless-cell-39913324 pnpm test:live restore-neon`,
  with the admin platform database URL of that project in the environment.

## UI deferred

- none (no screen in this step).

Fable owed:
| TRST1 | TRST1S04 | second look at the independent review of the Neon source (platform key, outside calls, branch clean-up) (done on Opus at high) | git log --oneline --grep '^TRST1S04' |
