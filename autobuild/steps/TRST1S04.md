# TRST1S04 · Neon source with recorded answers and the skipped live test

## Outcome

In production a restore reads a Neon branch made at the restore point. The adapter exists and
is proven against recorded answers; no hosted call is made in the build (design 2.3 `neon`,
section 8).

- `packages/server-admin/src/restore/neon.ts`: `neonSource({ apiUrl, apiKey, projectIdFor,
  fetch })` implementing `RestoreSource` of `source.ts` (TRST1S03), registered in
  `restoreSource()` for `RESTORE_SOURCE=neon` with `NEON_API_URL` (default
  `https://console.neon.tech/api/v2`) and `NEON_API_KEY`:
  - `open({ runId, at, databaseIds })`: per Neon project one branch `erp-restore-<run id>` at
    `parent_timestamp = at` with one read-only endpoint (and an expiry 24 hours ahead where the
    API offers it); waits until the endpoint is ready (bounded wait, then `source_failed`);
    answers per database id the override `{ host: <endpoint host> }` (the database names and
    roles are those of the parent). Creating the source registers Neon's endpoint host suffix
    with `registerSnapshotHostSuffix` of `@erp/db` (TRST1S03's host rule), so only Neon endpoint
    hosts pass. Project id: `NEON_PROJECT_ID` for `platform` and `main`,
    `NEON_PROJECT_ID_<ID>` for another tenant database (read by computed name); a database
    without one is `source_unavailable`. `ref` holds project, branch and endpoint ids only.
  - `reopen(ref)` gives the overrides again; `close(ref)` deletes the branches; `window()` is now
    minus the project's history retention; `sweep(olderThan)` deletes `erp-restore-*` branches
    created before `olderThan` and nothing else.
  - The key goes only in the `Authorization` header to the `apiUrl` host. Errors carry a code
    (`source_unavailable`, `source_failed`) and the HTTP status at most: never the key, a URL with
    credentials or a response body.
- One entry in `tools/checks/egress-allow.json` for that file, with its reason (fixed vendor
  host, the platform's own key, no tenant setting chooses the host), as the other vendor entries.
- Recorded answers under `packages/server-admin/test/restore/fixtures/neon/` and
  `packages/server-admin/test/restore/neon.test.ts` with an injected `fetch`: the method, path
  and body of each call; waiting through a pending answer to a ready one; the bounded wait;
  close deletes; the window from the retention; sweep deletes only old `erp-restore-*` branches;
  a missing project id; an error answer gives `source_failed` with no key or body in the
  message; no request carries the key to another host.
- `packages/server-admin/test/live/restore-neon.live.test.ts`, skipped only when `NEON_API_KEY`
  is missing (as `stripe.live.test.ts`; run with `pnpm test:live restore-neon`; a missing
  `NEON_PROJECT_ID` with a key is a failure, not a skip): a branch at ten minutes ago,
  `snapshotPlatformDb` with its override answers `select 1`, the branch is deleted. TRST1S11a
  adds the dry run of tenant number one once the engine exists.
- `.env.example`: `NEON_PROJECT_ID`, `NEON_API_URL`, `NEON_API_KEY` (empty values, comments).
- `docs/HUMAN_TODO.md` already has item 12.TRST1-1 for the live check: add at most one line
  under it if its command differs from what you built (`pnpm test:live restore-neon`).

## Existing code first (builder rule 14)

The Neon calls are written from memory. Neon's documentation site is not reachable here (only
the npm registry and GitHub through `gh api`). One short search: the published
`@neondatabase/api-client` package on npm (its generated types name every path and field) or
Neon's OpenAPI description on GitHub; read it to confirm the paths and fields, without adding
it as a dependency (calls leave only from `neon.ts` through the allow-listed file, as
`packages/server-admin/src/credits/uptime.ts` does with its injected `fetch`). If nothing can
be reached, keep the adapter as designed and say so in the report. Write in the report what
was searched and what was used. Copy nothing from n8n.

## Read


- `docs/design/part-38.md` sections 2.3 (`neon`), 2.10 point 5, 8
- `packages/server-admin/src/restore/source.ts` (TRST1S03)
- `packages/server-admin/src/credits/uptime.ts` (an allow-listed vendor adapter with injected fetch)
- `tools/checks/egress-allow.json` (first entries), `docs/HOWTO.md` "Call an outside system"
- `packages/server-admin/test/live/stripe.live.test.ts` (top), `docs/HUMAN_TODO.md` item 12.TRST1-1

## Owns

- `packages/server-admin/src/restore/neon.ts`, `packages/server-admin/src/restore/source.ts`
  (registration only)
- `packages/server-admin/test/restore/neon.test.ts`, `packages/server-admin/test/restore/fixtures/neon/**`,
  `packages/server-admin/test/live/restore-neon.live.test.ts`
- `tools/checks/egress-allow.json` (one entry), `.env.example` (three lines), `docs/HUMAN_TODO.md` (one line at most)

## Do not change

- The test files of TRST1S01 to TRST1S03 (`packages/db/test/restore/**`,
  `packages/db/test/tenant-tables.test.ts`, `packages/db/test/snapshot*.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`, `source.test.ts`).
- Any check under `tools/checks/*.mjs`: the allow list is the only way in.

## Interfaces

- Consumes: `RestoreSource`, `SnapshotOverride` (TRST1S03).
- Provides: the `neon` source; T11F's `branch.ts` will reuse it (design section 11).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/restore/neon.test.ts packages/server-admin/test/restore/source.test.ts` passes
- `pnpm check` passes (`egress-only`, `env-example`, `db-access` included)
- the live test is skipped without `NEON_API_KEY` and the report says so under `Skipped:` with
  the `docs/HUMAN_TODO.md` item 12.TRST1-1
- `neon.test.ts` proves a Neon endpoint host passes the snapshot host rule and another host is
  refused; the report has the `Fable owed:` line below

## Review (independent) and the Fable line

The adapter holds the platform's Neon key and opens reads of every tenant's data. The review runs
on opus at high by an agent that did not see the work (Fable is not used, owner 9 December 2026):
the key only to the Neon host, no key, URL or body in errors or logs, branches always deleted,
sweep limited to `erp-restore-*`. After the review the orchestrator adds to
`autobuild/FABLE_OWED.md` the line
`| TRST1 | TRST1S04 | second look at the independent review of the Neon source (platform key, outside calls, branch clean-up) (done on Opus at high) | git log --oneline --grep '^TRST1S04' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- Any hosted call; the AWS nightly source (later, design 2.3); the engine.
