# TS7BS07 · The stand-in for the hosting provider: a local router by region

**Built before tracks TS6A, TS7A and TS6B are merged.** This branch is `main` without their code: there is no
`packages/db/src/registry.ts`, no `seal.ts`, no schema `hosting`, no target `multi`, no `tools/standby`, no `tools/deploy`,
and `platform.databases` has only `id`, `region`, `note`. Import, copy or imitate nothing of them. They also change
`packages/db/src/{contract,env,index,platform-api,tenant-db}.ts`, `packages/db/src/schema/platform.ts`,
`packages/db/test/client-role.extras.json`, `packages/server/src/app.ts`, `packages/server/src/middleware/rpc.ts`,
`packages/server/src/index.ts`, `packages/server/src/feed/expire-job.ts` and `.env.example`: there, add your lines and move or reformat no other line, so the later merge stays simple.

## Outcome

`tools/dev/region-router.mjs` does locally what the hosting provider does in production: it takes a request on one public port and sends it to the EU or the North American API process by the tenant its hostname names (Q31.48, first half; design 2.17). TS7BS15 starts it with `pnpm dev:stack --regions`.
It is a tool for local runs and tests; no product code uses it.

## Read

- tools/dev/lib.mjs (`PORTS`), tools/dev/stack.mjs lines 1 to 60; tools/idp-mock/server.mjs (the shape of a small local server with `start…({ port })` and a command line)
- packages/db/src/resolve-tenant.ts, packages/db/src/regions.ts; packages/db/src/testing.ts (`createTestTenant`, `withConn`)

## Owns

- tools/dev/region-router.mjs, tools/dev/test/region-router.test.ts (new); tools/dev/lib.mjs (`PORTS`: `regionRouter: 3200`, `clientApiNa: 3110`); docs/DECISIONS.md

## Interfaces

- `startRegionRouter({ port, upstreams, resolve?, log? }): Promise<{ port, close() }>`; `upstreams` is `{ eu: 'http://127.0.0.1:3100', na: 'http://127.0.0.1:3110' }` by serving region; port 0 picks a free one; it listens on 127.0.0.1 only.
- Command: `tsx tools/dev/region-router.mjs [--port 3200] --upstream eu=<url> --upstream na=<url>`; stops on SIGTERM and SIGINT; an unknown option or an upstream that is not `http://127.0.0.1:<port>` or `http://localhost:<port>` is refused with the usage.
- `resolve(hostname)` defaults to `resolveTenant` of packages/db/src (role `client`, the process environment); found: `servingRegion(ref.region)`; nothing found, a closed tenant, an error of the lookup (one log line) or a region without an upstream: `eu`, as the wildcard does. Answers are kept 2 seconds per hostname.
- With `node:http`: method, path, query, body and headers pass unchanged, `Host` included (the APIs decide by it); hop-by-hop headers are dropped, `x-forwarded-for` gets the caller's address; streamed both ways; an aborted request aborts the upstream; redirects are passed on, not followed; upstream down: 502 with a plain text.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS07: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Rule 14: one short look whether an installed package already forwards HTTP this way (vite brings one for its own server); if none is directly usable, `node:http` with about 120 lines is right; add no dependency. Say in the report what you found.

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test tools/dev/test/region-router.test.ts`, with two dummy upstreams on port 0: an `eu`, a `na` and a `ca` tenant made in the test database reach the right one through the real lookup; unknown host and lookup error go to `eu`; a 1 MB POST body and a streamed answer arrive whole; `Host` and several `set-cookie` lines are kept; a 302 is passed on; 502 when the upstream is gone; `close()` frees the port
- the command refuses each wrong option with exit code 1 and starts and stops with a signal (one case with a real process)
- no server of yours is still running at the end (`lsof -iTCP -sTCP:LISTEN` names none of ports 3100, 3110, 3200)

## Out of scope

Starting API processes, the target `regions`, `dev:stack` (TS7BS10, TS7BS15); WebSocket upgrades (answer 501).

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- Can the router reach anything but the two local upstreams? Does it hide a wrong route (for example by retrying on the other region)?
