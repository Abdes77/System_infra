# TADH: independent review of the first-hop repair (`8bcec3799`)

**Verdict: the change is right. No changes needed.** Three remarks at the end, none a fault to repair.

## What I checked (by reading, unless a command below says so)

- **Order and form.** `TenantBusyError`, hosting refusal, `logDatabaseMismatch`, then `503 SERVICE_UNAVAILABLE` or `500`: the order of `onError` in `app.ts` and `portal/app.ts`, with the same shared functions. Status, body and `Retry-After` are therefore the same.
- **What a caller learns.** The bodies are fixed: code, status, message, wait in seconds. No tenant, workspace, host, state, code or database id is in them or in the headers; `x-request-id` is the only per-request value. The new answers come only after `oauth_state_peek` found a live state. An unknown, used or expired state still gets the one `400`, before anything of a tenant is read. Who holds a live state learns that its workspace is busy or being moved; the normal `302` already names that workspace's host.
- **Logs.** Never the query, the state or the code. `db.mismatch` holds database ids only.
- **The state.** The hop only calls `oauth_state_peek`, a `stable` select. Nothing updates `created_at`, so a retry cannot stretch the 10 minutes; both peek and take check the age. Only `oauth_state_take` in the finish spends it, by one atomic `delete ... returning`, so a second sign-in is impossible however often the first hop was asked.
- **Headers.** Every return of the first hop's `catch` goes through `privately`; `400` and `302` go through `answer`. All carry `no-store` and `no-referrer`.
- **Other answers.** The diff touches only the first hop's `catch`. Unavailable stays `503` with 60 s, any other error `500`; the finish hop is unchanged.
- **The three tests.** They prove their names: a real refusal by the database (`incoming`, `restored`) and a really full cap, then status, code, wait and both headers, then the sign-in finished with the same state. With the old source all three fail (`500`). Limits, wait and hosting state are put back after each.

## What I changed

Nothing. For the run against the old source I put the old route file in place, then restored it; `git status` was clean afterwards.

## Remarks

1. On a refusal the hop still writes its `oauth callback: ...` line, as before this change; `onError` writes none. For a hosting refusal that line names the tenant id and the database id. Only operators see it.
2. As before this change, the hop does not send its `500` or `503` to the error reporter, which `onError` does.
3. No test covers the `db.mismatch` line or a `moved` tenant on this route. The shared functions are tested for both in `test/request-path/tenant-moving.test.ts` (read, not run).

## Commands

| Command | Exit code |
| --- | --- |
| `pnpm test .../connectors/oauth-tiktok.test.ts` with the old source | 1: the 3 new tests failed, 60 passed |
| `pnpm test` with the change: `connectors/oauth*`, `ads-connectors`, `body-limit`, `isolation/oauth`, `procedures/connections-oauth` | 0: 12 files, 493 tests passed |

Typecheck, lint and check were not run, as nothing was changed.
