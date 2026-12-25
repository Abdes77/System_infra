# T12F contract: what the steps share

Written by the planning agent from `autobuild/SPEC.md`, `docs/design/part-12.md` (2.23, 3.2, 4.3,
5.2, 5.4, 6) and the code of main. Every brief names the sections it needs. Where this file and the
spec differ, this file wins; the reason is a line `- T12F plan:` at the end of `docs/DECISIONS.md`.

## 0. Rules of every code step

**Verify.** `pnpm verify` takes longer than 1,000 s on this container by time only, so the gate does not
run it (owner rule of 18 December 2026; `docs/DECISIONS.md`, "T12F plan"). The gate runs the step's own
checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and wants this
line in your report, copied as it is, from one full `pnpm verify` run to its end after your last change:

`Verify: exit 0 in <s> s`

A shell call is cut at about 600 s, so start it in the background with its output in a file and wait
for it, for example
`(s=$(date +%s); pnpm verify > .tmp/verify-own.log 2>&1; echo "Verify: exit $? in $(( $(date +%s)-s )) s" >> .tmp/verify-own.log)`,
then read `tail -3 .tmp/verify-own.log` until the line is there. Never run it beside another suite
or KPI. A failure in a test outside this track, or a time limit, is run again once at once and noted
in the report and in a DECISIONS line; a failure of this track is fixed in the code, never in the
test. Raise no limit, remove or loosen no test.

**The reviewer** runs a full `pnpm verify` once after the last change, and only when a file was changed. The
review report holds the line `Verify: exit 0 in <s> s`, or `Verify: not run again, no file changed`. This
takes the place of the general reviewer rule to run it before finishing.

**A brief or this file that is wrong** (a name that does not exist, a rule the code makes impossible, two
rules that contradict each other): write `STATUS: BLOCKED` at once with the place and what is wrong. A
retry gets the same brief.

**Tests.** Vitest runs with `isolate: false` for shared files. Every test file makes its own tenants and
grants them the keys it needs (`grantTenantFeature(tenantId, 'signin.network')` of `@erp/db/testing`);
the helper plans hold no `signin.*` key. It never relies on another file having run. A new `testApp()`
has a fresh 30 s cache of tenant state; the policy cache of section 2 is one per process. Always in this
order: grant the key, sign everybody in, insert the policy row, `forgetNetworkPolicy(tenantId)`.
`signInAs` sends no address, so once a row is there it is refused. `packages/server/test/network/support.ts`
(made by T12FS03) has the helpers. Clocks are injected, never waited for.

**Addresses in tests.** The sign-in limits count per address and path in the database
(`auth/rate-limit.ts`): shared by all test files and kept between runs. So every case that touches
`/api/auth` draws its inside and outside address at random per run from `198.19.0.0/16` (a random `/24`
each; `F-03-rate-limit.test.ts` uses `198.18.x.x`). Requests for a code are sent without a cookie and
without the header: they are then neither counted nor checked. Fixed addresses of the documentation
ranges (`203.0.113.0/24`, `198.51.100.0/24`, `2001:db8::/32`) are for `ranges.test.ts` and for cases that
only call `/api/rpc`.

**Before a database command:** `pg_ctlcluster 16 main start`. Stop everything you started.

**No new screen, page or layout; no browser test.** A screen part you notice goes into the report as
a line `UI_DEFERRED:`.

**Decisions** the brief leaves open: one line `- <step id>: <choice>: <why>` at the end of
`docs/DECISIONS.md`.

## 1. Addresses (T12FS02)

`packages/server/src/middleware/client-ip.ts` gains, sharing the parsing of `clientIp` (whose answers do
not change; the route limiter uses it):

`trustedClientIp(request: Pick<Request, 'headers'>, options = clientIpOptionsFromEnv()): string | null`:
the raw address for an access decision, only from the configured source and with no fallback:

- `CLIENT_IP_HEADER` names a valid header: the value of that header alone. Absent, blank or more than
  one comma-separated entry: null (a proxy that appended instead of overwriting proves nothing).
- otherwise the entry of `x-forwarded-for` that is `TRUSTED_PROXY_HOPS` (default 1) from the right;
  a chain shorter than that: null.
- never `x-real-ip`, never the first entry. Vercel overwrites `x-forwarded-for`, so there the one
  entry is both first and last; on a proxy that appends, the first entry is what the client wrote.

`packages/server/src/network.ts` (pure; imports `node:net`, `@erp/egress`, `client-ip.ts`):

- `parseAddress(text): string | null`: trims; accepts `v4`, `v6`, `v4:port`, `[v6]`, `[v6]:port`
  (port 1 to 5 digits); refuses anything with `%` (a zone id is link-local, never a client), any
  other text, IPv4 with leading zeros or fewer than four parts (`node:net` refuses them). Answers the
  canonical text: IPv6 lower case and shortened (`new SocketAddress({ address, family: 'ipv6' })`),
  and an IPv4-mapped IPv6 address in any spelling as its IPv4 address. NAT64 and 6to4 stay IPv6.
- `clientAddress(request: Pick<Request, 'headers'>): string | null` =
  `parseAddress(trustedClientIp(request))`.
- `parseCidr(text): ParsedRange | 'invalid_cidr'`, `ParsedRange = { family: 'ipv4' | 'ipv6'; prefix:
  number; text: string }`, `text` the canonical `<address>/<prefix>`. Trimmed, at most 64 characters,
  exactly one `/`, prefix `0` or without a leading zero, at most 32 or 128, every host bit zero.
  `invalid_cidr`: a bare address without a prefix, a zone id, brackets, a port, an IPv4-mapped range
  (`::ffff:…`: write it as IPv4), anything else. `0.0.0.0/0` and `::/0` are valid; neither holds the
  other family. Host bits: the groups of `ipv6Groups`, today private in `packages/egress/src/ranges.ts`,
  exported there and from `@erp/egress`; no second parser.
- `inRanges(address: string | null, ranges: readonly string[]): boolean`: `parseAddress` first, then a
  `BlockList` of the ranges of that family. Null, an unreadable address, an empty list and a range that
  does not parse match nothing.

## 2. The policy and the one decision (T12FS03)

`packages/server/src/network-policy.ts` (imports nothing of `auth/`, `billing/` or `procedures/`):

- `FEATURE_SIGNIN_NETWORK = 'signin.network'`, `NETWORK_POLICY_TTL_MS = 30_000`.
- `networkPolicyReader({ now?, read? })` over `ttlCache` of `middleware/cache.ts`:
  `get(tenantId): Promise<readonly string[] | null>` (the row's `cidrs`; null without a row, which is
  cached too) and `forget(tenantId)`. A read that began before a `forget` never fills the cache after
  it (compare a counter raised by `forget`). A read that fails throws and is not cached: the request
  ends in a 500 (or `429 TENANT_BUSY`), never open. An entry past its 30 s is never served.
- One shared reader per process behind `forgetNetworkPolicy(tenantId)` and
  `networkRefuses(input): Promise<boolean>`, `input = { tenantId, features, request:
  Pick<Request, 'headers'>, supportStaffId?: string | null, kind?: 'member' | 'portal' }`. In this order:
  `kind: 'portal'`: false; a support session (`supportStaffId` set): false; `features` without the key:
  false; all three before any statement. Then the row: none: false; else
  `!inRanges(clientAddress(request), cidrs)`. A row with an empty list refuses everyone (only a hand
  edit makes one).

This function is the only place that decides. Every entry point of section 4 calls it.

## 3. The order of the checks on a request (T12FS03)

`authenticate` (`middleware/session.ts`) gets a last optional parameter `features?: readonly string[]`:
the tenant's features as the caller already read them. Absent, it reads them itself
(`runtimeReader().get(tenantId)`), so a caller that forgets them is still checked. Order inside:

1. no session: `401`; 2. workspace host and another session host: `401`; 3. `session.tenantId` is not
the host's tenant: `401`; 4. on a tenant host `networkRefuses(…)` with the session's `supportStaffId`:
`{ ok: false, status: 'NETWORK_NOT_ALLOWED', session }`; 5. enrolment-only session: `SIGNIN_REQUIRED`;
6. not a member: `FORBIDDEN`.

`middleware/rpc.ts` passes `runtime?.features ?? []` in both calls, and asks `switchedOff` for the session
of a `NETWORK_NOT_ALLOWED` outcome too, so a session whose method was switched off answers `401`
wherever it comes from. The refusal is then answered where every other session refusal is.

Error code `NETWORK_NOT_ALLOWED`: status 403, message `Not allowed from this network`, no data; last in
`ERROR_CODES`.

## 4. Every entry point that takes or makes a session

| Entry point | What happens | Step |
| --- | --- | --- |
| `/api/rpc/*`, scope `tenant` | `authenticate` | S03 |
| `/api/rpc/*`, scope `public` (`branding.get`) | reads no session: not checked | — |
| `/api/rpc/*`, scope `app`; the platform address | session without a tenant: not checked | — |
| `/api/auth/*` on a tenant host: routes that sign in (`POST /sign-in/email-otp`, `POST /sign-in/email`) | `networkGate`: outside: 403 before the library, whatever the cookie and the credentials | S03 |
| … `POST /two-factor/verify-totp`, `POST /two-factor/verify-backup-code` | `networkGate`: outside: 403, but a live support session of this tenant goes on to the library, which refuses it as today (`support_not_allowed`) | S03 |
| … every other route the router lets through, with a cookie | `networkGate`: outside, with a session of this tenant that is no support session: 403 | S03 |
| … `POST /sign-out`, `POST /stripe/webhook` | always pass | S03 |
| `GET /api/connections/oauth/finish` | `authenticate`; 403, the state not taken | S03 |
| every session a route of the library creates or replaces on a tenant host | the session hook, the second layer behind `networkGate` | S04 |
| `GET /api/handoff/redeem`, `self` | after the tenant comparison, before membership and policy; the token is spent as by every refusal | S04 |
| `GET /api/handoff/redeem`, `support` | exempt; the tenant's `staff_access` row is written as today | S04 |
| `GET /api/signin/options` | public sign-in page data and `none`, `pending` or `full`: not checked | — |
| `/api/files/:id`, manifest, branding colours, webhooks, cron, health, signed file links | no session: not checked | — |
| the portal API (`createPortalApp`) | its own sessions, no members: does not call the check | — |
| `/api/inbox/widget/*` | visitor sessions of a website's chat, no members: not checked | — |

**`networkGate`** (`middleware/network.ts`) runs inside the router: `routerOver` and `authRouter`
(`auth/router.ts`, `auth/index.ts`) take an optional last parameter `beforeLibrary(request, route):
Promise<Response | null>`, asked after the three conditions of tenancy §7.1 and before
`instance.handler`. So everything §7.1 answers with `404` (a route not allowed, a platform-only route on a
tenant host, a method switched off) stays `404` from every address, with no session read. The gate reads
the features from the app's cached tenant state; without the key it asks nothing more. It must refuse
sign-in before the library, or a wrong password would answer 401 and a right one 403, a code would be
spent and a user row written.

A refusal under `/api/auth/*` has the library's body, `{ code: 'NETWORK_NOT_ALLOWED', message }`; the
others the oRPC error body (`fail`). The staff workspace's host (`createApp`'s `workspace`) runs the same
code for its tenant.

## 5. The procedures (T12FS05)

In `packages/api-contract/src/contract/signin.ts` and `packages/server/src/procedures/signin-network.ts`
(spread into `signin`), both `{ scope: 'tenant', grant: 'manageMembers', feature: 'core' }`:

- `signin.networkGet` (effect `read`) → `{ cidrs: string[], version: number, active: boolean, address:
  string | null }`: the stored list, 0 without a row, whether the tenant holds the key now, and the
  address the server sees for this request.
- `signin.networkSet` `{ cidrs: string[], version?: number }` (effect `change`) → `{ cidrs, version }`.

The gate, first in both handlers: **the key is off and no row exists: `NOT_FOUND`**, as for an unknown
path. The key is off but a list is kept: both work. That is the way out of a lock-out: staff switch
the key off, the admin corrects or empties the kept list, staff switch it on again. With the key alone in
the `meta`, the admin could not touch the list while it is off, and would be locked out again as
soon as it is on.

`networkSet`, in this order: the gate; a support session: `FORBIDDEN` (its address says nothing about the
admins, and staff write no tenant table); `assertFreshSignIn(…, SIGNIN_FRESH_SECONDS)`:
`SIGNIN_REQUIRED` `reason: 'fresh'`; a stale `version` (absent counts as 0, "no list yet"): `CONFLICT`
`reason: 'version'`; more than 50 entries: `VALIDATION` path `cidrs`, code `too_many_ranges`, before any
is parsed; each entry that does not parse: path `cidrs.<index>`, code `invalid_cidr`; then canonical
texts, duplicates removed, order kept; a list that is not empty and does not hold
`clientAddress(request)`: path `cidrs`, code `would_lock_out` (also with the key off).

One `commitChange`: action `signin.network_set`, object `{ kind: 'network_policy', id: <tenant id> }`,
audit `{ old: string[], new: string[] }`, event `signin.network_changed` `{ version }` (no handler), the row
read `for update` and the version compared again inside. An empty list deletes the row and answers version 0;
an empty list without a row writes nothing. After the commit: `forgetNetworkPolicy(tenantId)`, so the
next request in this process sees the new list; other processes within 30 s.

**Versions never repeat.** A new row's first version is `1 + floor(random() * 1000000000)::int`, computed in the
insert; an update adds 1. An emptied list deletes the row, so a count from 1 would let a form opened on the old
list overwrite a later one. The clock's seconds would not do: two saves can fall in one second. The version has
no meaning to a caller but "the one I read".
