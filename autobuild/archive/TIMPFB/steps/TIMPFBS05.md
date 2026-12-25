# TIMPFBS05: Fetch from a fixed host

## Outcome
`fetchLink` gets the bytes of a file from a link a platform's answer gave, only on a host that is a constant of
the caller's code, only through the existing gate, and says nothing about the address to anyone. An address found
in a record, a cell or a file is never fetched (design P20).

## Read
- `docs/design/part-40-settings.md` section 4.2 (`LinkHost` to `fetchLink` and "`fetchLink`, in this order");
  cases 62, 63, 78, 79 and 80 in `packages/server/test/isolation/kept-files.test.ts`.
- `autobuild/reports/TIMPFBS01.md`. In `packages/egress/src`: `types.ts:20-80`, `check.ts:40-125`, `hosts.ts`,
  `request.ts:405-425` and `515-680`, `testing.ts:16-60` and `104-215`. `packages/server/src/adapters/egress.ts:200-255`;
  `packages/server/src/knowledge/crawl.ts:216-245` (how a caller uses the gate and its errors).
- Patterns for what `startTestServer` and `createTestEgress` cannot do: an endless body as in
  `packages/server/test/adapters/vendor-http.test.ts:253-275`, on a small `https` server with
  `packages/egress/src/testing/{cert,key}.pem`; a certificate the gate does not trust as in
  `packages/egress/test/request.test.ts:297-314` (`createEgress` without the test's CA).

## Owns
- `packages/server/src/kept-files/fetch-link.ts`, `packages/server/test/kept-files/fetch-link.test.ts`.

## Do not change
`packages/egress`, `adapters/egress.ts`, the isolation test, `keep.ts`.

## Behaviour: seven steps, in this order
0. Program errors, thrown as `TypeError` before any lookup, naming the setting and never the address: a `LinkHost`
   with `*` or not a normalised host name (`isHostName`, `normalizeHost`); a `pathPrefix` that does not start and end with `/`; `timeoutMs` not in
   1 to `MAX_TIMEOUT_MS` (15,000); `maxBytes` not a positive whole number.
1. The address is text of at most 4,096 characters without `{`, `}`, a backslash, a control character or
   white space. Otherwise `not_allowed`.
2. Parsed once; the parsed form is compared **and** called. `new URL` throws an error that carries the text in
   `input`: catch it, answer `not_allowed`, keep nothing of it.
3. `https:`, no user name or password, port 443, `hostname` exactly equal to one `LinkHost`
   (`example.com.`, a subdomain, a longer name are others; capitals are the same host once parsed). Otherwise `not_allowed`.
4. With a `pathPrefix`: the parsed path starts with it and holds no `%2f`, `%5c`, `%2e` in any case and no `//`.
   An address whose text goes up and comes back (`/a/../a/x`) is judged by what is called. Several entries for one host: allowed
   when at least one entry matches host **and** prefix, whatever their order. An empty list allows nothing.
5. `egress().request` with GET and a policy of exactly that one host (not the whole list), port 443, no redirect,
   `timeoutMs`, `maxResponseBytes: maxBytes`; no header.
6. Only status 200 is a file; every other is `refused`, its body not looked at.
7. An `EgressError` becomes a `LinkRefusal` through one complete `Record<EgressErrorCode, LinkRefusal>`, so a
   new code fails the type check: `response_too_large` → `too_large`; `timeout` → `timeout`; `dns_failed`,
   `connect_failed`, `tls` → `unreachable`; `too_many_redirects`, `body_too_large` → `refused`; every
   other code (address, host, port, private address, secret, header) → `not_allowed`. An error that is
   no `EgressError` is thrown as a new error without message, cause or property of the old one.

`LinkRefusal` has no word for a wrong type: `fetchLink` does not judge it, `keepBytes` does (`file_type`).
The gate resolves a name once, checks every address and pins it, and sets its own `user-agent`; prove
both, build neither again. Nothing is logged here.

## Rules of this step
- No migration, feature key, screen, browser test or frozen clause. Do not edit `files.*`
  (`procedures/files.ts`), anything in `packages/server/src/files`, `files.sweep`, the record store
  or the gate; neither create nor import `packages/intake*`, `packages/server/src/intake` or set-up
  code of part 40. No second store, scanner or fetcher. If one of these seems needed: `STATUS:
  BLOCKED` with the reason.
- No test reaches a real host. Shared documents: added lines only.
- The gate in tests is `createTestEgress` with `setEgressForTests`, set back to `null` after each file.
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **No full verify in this step, for builder and reviewer alike:** do not run it, do not repair it, write no
  `Verify:` line. Red by design after this step, in `isolation/kept-files.test.ts` only: 60, 61b and 77a (TIMPFBS04).

## Done when
- `node autobuild/steps/timpfb-checks.mjs cases green 62 63 78 79 80` and `… frozen` exit 0.
- `fetch-link.test.ts` has a test per refusal, each asserting the exact word, the lookups, and the requests and connections the servers saw:
  redirect to another host and to the same host; private, loopback, link-local and unique-local IPv6 address; a name
  resolving differently the second time; a body over the limit with and without a stated length; an endless fast body
  (`too_large`) and a slow one (`timeout`); a server that never answers; name not found, refused connection and a certificate not trusted (`unreachable`);
  201, 204, 206, 301, 304, 403, 404 and 500 (`refused`); every program error of step 0.
- Two entries of one host with different prefixes: both prefixes allowed, a third refused, in both orders.
- An allowed address with `%2F` in its **query** (signed storage links have it) is `ok`: the design forbids it in the path only.
- A test titled `KTIMPFB1: …`: 500 addresses from a seeded generator (it prints the seed) mixing hosts, look-alikes, ports, user names,
  IP forms, encodings, dot segments, schemes and braces. **Every** host it makes, the look-alikes too, resolves to an allowed
  loopback address and leads to a counting trap server, so only the code can stop a request. The expected verdict comes from a table over the pieces the generator
  put together, never from parsing the address or from `fetch-link.ts`. For each refused address: exactly `not_allowed`, 0 lookups, 0 connections.
  At least 50 of the 500 are allowed and arrive.
- `node autobuild/steps/timpfb-checks.mjs tests packages/server/test/kept-files/fetch-link.test.ts title=KTIMPFB1:` exits 0.
- typecheck, lint, check (`node tools/verify.mjs --only …`) and `node autobuild/steps/timpfb-checks.mjs scope` exit 0.
- The report has the lines `Rule 14:`, `Tests:` and `Generated addresses:` (seed, allowed, refused, lookups, requests).

## Out of scope
Which hosts are allowed (TIMPFV); retries; keeping the bytes; a caller.
