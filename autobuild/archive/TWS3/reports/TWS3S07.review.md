Changed outside `autobuild/` and `docs/`: `packages/server/src/sites/visits/route.ts`, `packages/server/test/sites/visits/route.test.ts`.

# Review of TWS3S07 · The beacon's address

## Found and changed

1. **An address had 600 messages a minute for each name of the site, not for the site** (medium; Q45.305: "A site takes at most 3,000 a minute in a process, of which one address has at most 600"). The limit of the route counts by address and host, as the brief asks. A site with a free name and own domains answers `POST /_s/v` at each of them, and an IPv4 sender has no /56 or /48 that would stop it: with five names one address could use up the site's 3,000, and nobody else would be counted. `room` in `visits/route.ts` now counts the address at the site too, after the visitor and before the networks; above it the answer is the same 204. The limit of the route is unchanged. New test: "an address has 600 at a site, by whichever of its names it asks" (fails without the line). Line in docs/DECISIONS.md.
2. **Two claims of the builder's report had no test** (small): a change the database ended (`55P03`, `57014`, `TRANSACTION_TIMEOUT`) is 503 without a cookie, and the company's cap met while reading the visitor is let go with 204. Taking the list of codes out of the route left all tests green. Both have a test now; the code was right.

## Seen and left

- A message with a referrer asks `resolveSiteHost` once; a name that is no site of ours is not kept, so this is one platform statement for each such arrival. It is behind all limits (at most 3,000 a minute and site), and it is needed: a second own domain is served as it is, without being sent on to the main one. Whoever measures load (S17) should know of it.
- `cut.from` holds the path a stranger names, and `seen:<word>`, `p` and `utm_*` any word of the right form. That is the design (Q45.305: dropped when folding, at most 25 hours).
- The 601st message of an address at one host is 429 by the route's own limit, not 204: so the brief has it.

## Tried against it

Read in the code and its tests:
- Without a yes: no cookie, a malformed one, a signal, `not_asked` from a country that asks, a visitor gone before or between reading and writing: 0 rows.
- Another site's cookie, and another company's with the same site id: 0 rows, for `standingOf` and `insertBeacon` both ask by tenant and site. Tenant and site come from the host alone.
- Another page of the web: foreign `Origin`, `Origin: null` with a foreign or no `Referer`, none of both: 403.
- Whether a visitor exists: only the holder of a 32-byte token learns it; no address, token or text of a message in a log line or an error (`insertBeacon` names the member, never the value).
- The largest valid message fits the limits of `insertBeacon` and of migration 4522 (events 3,360 of 4,000 bytes; source 2,000 ASCII characters).

By changing the code and running the tests (each change undone): no /56 limit, no /48 limit, the site counted before the networks: each fails a test.

## Run

- `pnpm test packages/server/test/sites/visits packages/server/test/sites/consent packages/server/test/isolation/sites.test.ts`: `Test Files 13 passed (13)`, `Tests 344 passed (344)`, on the final code.
- `pnpm test packages/server/test/sites packages/server/test/isolation/sites tools/kpi/test/sites.test.ts`: `Test Files 51 passed (51)`, `Tests 1063 passed (1063)`; after it only the line breaks of one comment changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each; lint once more on the final code.
- `pnpm verify` was not started (brief).

Callers followed: `visitRoutes` (apps/site/server/routes/visit.ts, tests), `readMessage` (route.ts, tests), `withCookies` (consent/routes.ts, visits/route.ts).

Only read, not run: `packages/db` (`insertBeacon`, migration 4522), `serve.ts`, `app.ts`, the door's `request.ts` and `sender.ts`.

Frozen files: none changed, by the step or by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## For the chain session

Nothing.

Verify: exit 0, code f53b2dc05e857281, 5600 s, 2027-01-01 13:36 UTC, 1 commands of the brief
