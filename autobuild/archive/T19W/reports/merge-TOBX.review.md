# Independent review: T19W merge of main (TOBX), commit a9a50d70

Reviewer: an independent Claude agent that did not see the work (docs/REQUIREMENTS.md section 12).
Scope: the merge of origin/main (track TOBX: open-route limiters, `health-ready`, client-address
handling) into T19W (the `workspace` option of `createApp`).

## What I read

- `git show --cc a9a50d70` (only `packages/server/src/app.ts` and
  `packages/server/test/workspace/host.test.ts` carry merge-resolution hunks under `packages/server`).
- `git diff a9a50d70^1 a9a50d70 -- packages/server` (what main brought) and
  `git diff a9a50d70^2 a9a50d70 -- packages/server` (what T19W adds on top of main).
- `packages/server/src/app.ts` in full; `middleware/workspace.ts`, `middleware/host.ts`,
  `middleware/route-limiter.ts`, `middleware/client-ip.ts`, `routes/health.ts`, `routes/index.ts`,
  main's change to `routes/hooks.ts` and `middleware/errors.ts`.
- docs/contracts/tenancy.md §4.4; the three `T19W merge of main (TOBX)` lines of docs/DECISIONS.md
  (lines 2722 to 2724); `packages/server/test/workspace/host.test.ts`.

## Checks and findings

1. **Nothing dropped from either side.** For every file either side changed since the merge base
   (0d894360, excluding `autobuild/`), I checked that every line that side added is present in the
   merge. The only misses are (a) main's old comment line in `app.ts` ("any database read and the
   route's handler (route-limiter.ts).") which the merge rewords to add the workspace sentence, and
   (b) timing readings in `docs/acceptance/suites.json` (a readings file; one side's readings win,
   no code). `AppDeps` keeps both `workspace` and `openRouteLimits`; `domain.ts` keeps main's
   exported `refusalApplies(env)` and T19W's hostname helpers; `routes/index.ts` keeps
   `readinessRoute`.

2. **Order in `createApp` (workspace app).** request id → settings refusal (503 first, as §4.4
   says) → `otherHostRefusal` (404 for every other hostname, every path) → origin check → body
   limits → build check → open-route limiters → open routes (`servesOpenRoute`: only `health`) →
   host stage (`resolveWorkspace(tenantHost)`, no preview tenant, 404 when `host` is itself a
   tenant's address or the tenant is not active) → `staffGate` → usage → host routes → Stripe
   webhook refusal → `/api/auth/*` → `/api/rpc/*` → 404. No tenant read happens before the host
   stage, and no host route, auth or rpc handler runs before the staff gate. An unauthenticated
   request on another hostname never gets past `otherHostRefusal`. Matches §4.4.

3. **TOBX routes on the workspace host.** `GET /api/health/ready` (module `health-ready`, stage
   `open`) is not mounted there because `servesOpenRoute` keeps only the module named `health`;
   the path falls through to the host stage and staff gate and answers 404 for a staff and a
   non-staff tenant alike (pinned by the test "/api/health/ready is not served on the workspace
   host"). The other open routes (cron, email events, inbox hooks) stay unmounted there as before.
   No open route outside `packages/server/src/routes` exists (`grep "stage: 'open'"`).

4. **Limiters across hosts and tenants.** On the workspace app the limiters run after
   `otherHostRefusal`, so another hostname is never counted (pinned: 3 calls from one address on
   four other hostnames, then 200, 200, 429 on the workspace host). Limiters answer 429 before the
   host stage and the staff gate read anything (pinned: 404, 404, 429 for a non-staff tenant). A
   429 there writes no usage (no tenant set yet). Each `createApp` builds its own limiters, so a
   workspace app and a client app in one process never share counts. The workspace app serves one
   tenant only, so a count there cannot spill into another tenant; the per-address, cross-tenant
   counting of the provider prefixes on the client deployment is main's recorded decision and is
   unchanged.

5. **Client deployment (no `workspace`).** Compared with main's `app.ts` the only changes with no
   option are: `auth` is computed up front through `appAuth(deps.auth, null)` (returns the given
   instance, or throws if it was made for a workspace address, which no client caller does), the
   tenant-state reader is built once and shared by the oRPC stage (same reader, same clock as
   before), `hostStage(null)` (the unchanged non-workspace path), and `servesOpenRoute(m, null)`
   (`m.stage === 'open'`, as main). No staff gate, no other-host refusal, no Stripe refusal. The
   only production caller, `apps/client/server/index.ts`, passes neither `workspace` nor `auth`.

6. **Nit, pre-existing in main, not a merge defect.** `routeLimiter` with `keyByHost`
   (`/api/hooks/*`) keys by `hostnameOf`, which lower-cases and drops the port but keeps a trailing
   dot, so `host` and `host.` count separately (an address gets at most twice the per-host limit).
   On the workspace host both spellings are accepted (`normaliseHost`). The database counter of the
   endpoint (120 a minute) stays the real bound, and there is no cross-tenant effect. Left as is;
   a later TOBX follow-up could key by `normaliseHost(hostnameOf(...))`.

No real defect found.

## What I ran

| Command | Exit |
| --- | --- |
| `pg_ctlcluster 16 main start` (already running) | 0 |
| `pnpm db:setup` | 0 |
| `pnpm test packages/server/test/workspace packages/server/test/isolation` (34 files, 1538 tests passed) | 0 |
| `pnpm typecheck` (26 tasks) | 0 |
| `pnpm test packages/server/test/request-path packages/server/test/health` (12 files, 139 tests passed) | 0 |

No server was started.

## Result

No changes needed.
