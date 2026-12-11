# TRST1S04 review · Neon source with recorded answers and the skipped live test

Reviewed `git diff be96692..b204f4f`: `neon.ts`, the `source.ts` registration, `neon.test.ts`, the
fixtures, the live test, the egress allow entry, `.env.example`, the `docs/HUMAN_TODO.md` line and
the `docs/DECISIONS.md` lines.

## Problems found and changed

1. **Calls to Neon had no time limit (medium, correctness).** `fetch` had no `signal`. A hung TCP
   connection or a stalled body would block `open`, `close` and `sweep` with no end, so the
   brief's "bounded wait, then `source_failed`" did not hold. Changed in
   `packages/server-admin/src/restore/neon.ts`: each call now gets
   `AbortSignal.timeout(callTimeoutMs)` (new option, default 30 s), and that signal also covers
   reading the body. An aborted call ends as `source_failed` with no URL or key in it. New test:
   "bounds each call: a hung answer ends as source_failed with no key or URL".
2. **`sweep` with an invalid date deleted every restore branch (medium, correctness/safety).**
   `created >= olderThan` is false for every branch when `olderThan` is an Invalid Date, so each
   `erp-restore-*` branch would be deleted, including those of runs still going. `sweep` now
   refuses an invalid moment with `source_unavailable` before it makes any call. New test: "sweep
   refuses an invalid moment before any call, so it never deletes every branch".

## Checked, no change needed

- The key goes only in the `Authorization` header, only to the origin of `apiUrl`. There is an
  origin check on every call, redirects are refused (`redirect: 'error'`), and `NEON_API_URL`
  must be https with no credentials, query or fragment.
- Errors carry a code and the HTTP status at most. A network error's message is dropped, and no
  body, URL or key appears in any message. The tests prove this for `window`, `open`, `sweep` and
  `close`.
- Branches are always deleted: on any failure inside `open` (timeout, non-Neon host, no
  endpoint), `close` deletes every branch of the ref, a 404 counts as deleted, and a 423 is
  retried within a bounded wait. The live test closes in `finally`.
- `sweep` deletes only branches whose name starts with `erp-restore-`, that were created before
  the given moment, and that are not default or protected. It only looks in the configured
  projects.
- Neon endpoint hosts are checked by the host pattern and the `.neon.tech` suffix, which is
  registered with `registerSnapshotHostSuffix`. A test shows that a Neon host passes the snapshot
  host rule while `db.evil.example` and `neon.tech.evil.example` are refused. The ref holds only
  project, branch and endpoint ids.
- Project ids come from `NEON_PROJECT_ID` (for `platform` and `main`) and
  `NEON_PROJECT_ID_<ID>`, read by the computed name. A missing id gives `source_unavailable`
  before any call. `restoreSource()` refuses the `neon` source when the key or the project id is
  missing, or when the URL is bad.
- `.env.example` has the three lines; the egress entry follows the pattern of the other vendor
  entries; `docs/HUMAN_TODO.md` got one line under 12.TRST1-1. Nothing was copied (the paths
  were checked against the `@neondatabase/api-client` types), so `THIRD_PARTY.md` needs no row.
  Nothing comes from n8n.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed, and
  no test from TRST1S01 to TRST1S03 was changed.
- Note, no change: the suffix `.neon.tech` is wider than `.aws.neon.tech`. It is kept because
  Neon also hosts on Azure, and the host only ever comes from Neon's API answer for the
  platform's own project.

## Commands run

- `pnpm test packages/server-admin/test/restore/neon.test.ts packages/server-admin/test/restore/source.test.ts`
  gave `Test Files 2 passed (2)`, `Tests 28 passed (28)`.
- `pnpm verify` exited 0 with `Test Files 666 passed | 15 skipped (681)`,
  `Tests 25331 passed | 24 skipped (25355)` and `verify: ok`. The checks it runs reported
  `egress-only ok`, `env-example ok` and `db-access ok`.
- `pnpm test:live restore-neon` without `NEON_API_KEY` gave `Test Files 1 skipped (1)`.
