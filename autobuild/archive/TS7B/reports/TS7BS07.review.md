# Review of TS7BS07

Three problems found and fixed.

1. **Second implementation of an HTTP forwarder (must fix by the brief).** `tools/rehearse/proxy.mjs`, the switch proxy of `pnpm rehearse:upgrade`, already forwarded requests to a local API process with its own hop-by-hop list, 502 and cut handling. The builder's report names installed packages only and does not mention it. The forwarding now lives once, in the new `tools/dev/forward.mjs` (`forwardRequest`), and both tools use it. For the rehearsal this also means that repeated headers stay separate lines, that `proxy-authenticate`, `proxy-authorization` and headers named by `Connection` are dropped, and that a caller who gives up aborts the API request. It still adds no `x-forwarded-for`. New case in `tools/rehearse/test/switch.test.ts`: the 502 names the build and the request no longer counts as in flight.
2. **Answer headers beyond ASCII were changed (minor).** `res.flushHeaders()` writes the header block as UTF-8, so each byte above 127 reached the caller as two; the brief says headers pass unchanged. The headers are now sent as latin1, still before the first body byte. New test.
3. **A POST without a body arrived with `Transfer-Encoding: chunked` (minor).** `node:http` adds it when no length is given. POST, PUT and PATCH without any length are now passed on with `Content-Length: 0`. New test.

With fixes 2 and 3 taken out for one run, their two new tests failed and the other 34 passed; the fixes were then restored.

`docs/DECISIONS.md` has two new lines, `TS7BS07 (review)`, for 1 and 3.

## The brief's two questions

- Can the router reach anything but the two local upstreams? No. The target is only ever one of the addresses that matched `http://127.0.0.1:<port>` or `http://localhost:<port>` in full, checked in code and on the command line. An absolute request target is refused with 400, an upgrade gets 501, CONNECT is closed without an answer, and redirects are not followed.
- Does it hide a wrong route? No. A request goes to one upstream once; when that is down the answer is 502 and the other region sees nothing (tested). A failed lookup goes to `eu` with a log line, as the brief asks. An unknown host, a closed tenant and a region without an upstream go to `eu` without a log line.

## Also checked

- Raw exchanges compared directly and through the router: HEAD, 204, 304, `OPTIONS *`, `Expect: 100-continue`, two `Host` lines. No difference beyond `X-Forwarded-For`. An HTTP/1.0 request without `Host` gets 400 through the router and 200 directly; left as it is.
- Log lines and the router's own answers hold a port and an error code or name only, never an address with a password.
- `x-forwarded-for` holds one entry, which is what `clientIp` of `packages/server` expects with its default of one hop.
- An answer the upstream cuts half way is cut for the caller too, without a log line.
- `PORTS` is read as a whole only by `tools/e2e/reset.mjs`, which now also frees 3110 and 3200.

## Commands

- `pnpm test tools/dev/test/region-router.test.ts tools/rehearse/test/switch.test.ts`: 2 files, 44 tests passed, three runs.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The command with an unknown option: usage, exit code 1.
- `lsof -iTCP -sTCP:LISTEN`: none of 3100, 3110, 3200.

Not run: the full `pnpm verify` (the brief leaves it to the gate) and `pnpm rehearse:upgrade`, whose proxy changed; its proxy is covered by `switch.test.ts` only.

Frozen contract files changed: none. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

For docs: `forwardRequest` in `tools/dev/forward.mjs` is the forwarder for local tools; a new local proxy uses it.
