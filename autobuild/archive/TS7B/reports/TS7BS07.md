STATUS: DONE

`tools/dev/region-router.mjs` is the local router by region; `tools/dev/test/region-router.test.ts` proves it; `PORTS` has `regionRouter: 3200` and `clientApiNa: 3110`.

## Done when

1. `pnpm verify` exits 0: one full run to its end, in the background, output in `.tmp/ts7b-verify.log`. The log ends `Test Files  1537 passed | 26 skipped (1563)`, `Tests  59423 passed | 48 skipped (59471)`, `verify: ok in 1234.1 s`.

Verify: exit 0 in 1234 s

2. `pnpm test tools/dev/test/region-router.test.ts`: `Test Files  1 passed (1)`, `Tests  34 passed (34)`. It covers: `eu`, `na`, `ca` tenants of the test database through the real lookup (two dummy upstreams on port 0); unknown host, closed tenant, lookup error and a region without an upstream go to `eu`; answers kept 2 s (clock spied, no sleep); 1 MB bodies with a length and chunked; a streamed answer; caller abort and upstream cut; `Host`, two `set-cookie` lines, a 302; 502 with the upstream gone and no try on the other region; 501 for an upgrade; `close()` frees the port.
3. The command refuses each wrong option with exit code 1 and starts and stops with a signal: in the same run. Each wrong option is checked on `parseRouterArgs` (15 cases); one real process shows exit code 1 and the usage; real processes start, route a `na` tenant through their own lookup and stop with exit 0 on SIGTERM and on SIGINT.
4. No server left: `lsof -iTCP -sTCP:LISTEN -P -n` lists postgres (5432) and two ports of the session's own processes; none of 3100, 3110, 3200.

Flaky: none.

## Rule 14

Looked at the installed packages only. Vite declares `http-proxy-3`, but it is bundled into vite and not installed; `http-proxy-agent` and `https-proxy-agent` are for clients of a proxy. So the router is `node:http`, with no new dependency.

## Choices (also in docs/DECISIONS.md)

`x-forwarded-for` is replaced, not appended to; an absolute-form request target is refused with 400; `eu` is a required upstream and `na` optional; a failed lookup is not kept for the 2 seconds.

## For the reviewer

- The router connects only to `127.0.0.1` or `localhost` upstreams, checked in `startRegionRouter` and in `parseRouterArgs`. A request is sent once, to one upstream.
- `tsc -p tools/dev/tsconfig.json` is not part of `pnpm typecheck`; run by hand it names the untyped `.mjs` imports of the new test (the same pattern as `tools/idp-mock/test`).

Deviations: none.

Skipped: none.

For docs: HOWTO or RUNBOOK: `tsx tools/dev/region-router.mjs [--port 3200] --upstream eu=http://127.0.0.1:3100 --upstream na=http://127.0.0.1:3110` is the local stand-in for the hosting provider's routing by region (`startRegionRouter`, `PORTS.regionRouter`, `PORTS.clientApiNa`); it answers 501 to WebSocket upgrades, and a lookup that fails or finds nothing goes to `eu`.
For HUMAN_TODO: none
For THREAT_MODEL: none
