# TIMPVHS03, second independent review (sign-in and isolation)

Commit c9e7041b0, read in the frozen copy `/tmp/claude-0/s/907884968384/scratchpad/s03-tree`.
Nothing was run against the repository, a database or a server. Pure runs are in
`/tmp/claude-0/s/907884968384/scratchpad/s03-try/` (`t1.mjs`, `t2.mjs`, `t3.mjs`: the real
`account.ts`, `registry.ts`, `secret-box.ts`, `oauth/flow.ts` with stubs for `@erp/*`).
Paths below are under `packages/server/src/connectors/`.

## Verdict

**Accept. No must, no finding of high or medium severity.** I could not make a code, a token, a
refresh token or the platform's client secret reach another host, connector, connection or tenant
by any path a tenant, a browser or a vendor controls. Four low findings follow (two need a writer
of a table, one is a deviation from the brief's table of answers, one is a known limit without an
end), then remarks, the moments and the mutants.

## Findings, worst first

### L1 (low): a refresh marks a failure on a row that no longer names the host that refused

- Lines: `oauth/refresh.ts` 204 (the only host check, before the call), 239-240 and 207-211
  (`refused` → `markRefreshFailed`), `oauth/store.ts` 433-450 and 489-511 (`lockLeased` looks at the
  lease only, then the mark and the notification to the administrators).
- How: the row is changed in the database only while the vendor answers (the brief's own O06/O07
  writer), and the vendor's answer is a refusal (`invalid_grant`). Line 240 goes to
  `markRefreshFailed`; nothing compares the row again. `refresh_failed_at`/`_code` are set, the
  administrators get `connections.oauth.failed`, the answer is `oauth_refresh_failed`.
- Against: the brief's table ("refresh: `secrets_unavailable`, a lease given back, no failure
  marked") and the code's own comment at refresh.ts 203 ("Before a failure can be marked: a row that
  names another host says nothing of the vendor"). With a good answer the same moment is refused
  correctly (store.ts 249).
- Proof: a trace, no run (needs the database). No assumption in it: 197 read, 204 passes, 230 call
  held, row changed, 239 `answer.ok === false`, 240 → 208 → store.ts 490 (lease still held, a table
  write ends no lease) → 493-502 write → 505 notify.
- Harm: small. No token moves; the row is unusable anyway (its box opens nowhere); the mark is true
  of the token that was sent.
- Smallest repair: in `refused` (refresh.ts 207), read the row again and compare
  `signInTarget(again, def)` with `target`; on a difference or `OAuthHostChangedError` return
  `secrets_unavailable` without marking (the lease is given back by line 276).
- Test: O06 "database only while the vendor answers" once more with a vendor that refuses the
  refresh; expect `secrets_unavailable`, `refresh_failed_at: null`, no notification.

### L2 (low): the second box names the connector and the hosts, not the connection

- Lines: `oauth/start.ts` 119 and 133 (`target` = `signInTarget`: `connector`, `apiHost`,
  `oauthHost`), 140 (`connection.id` goes into the plain column `connection_id`); `oauth/callback.ts`
  299 (the id is compared between peek and take only), 315 (the row is read by that plain id).
- How: someone who can write `platform.oauth_states` (the same writer as the recorded strip limit)
  changes `connection_id` to another connection of the tenant with the same connector and, for
  account hosts, the same account. Both boxes still open (they are bound to tenant and state hash),
  `targetFits` passes, and the tokens of the sign-in are stored in a connection the person did not
  start it for.
- Proof: `t3.mjs`, line "members sealed [ 'connector', 'apiHost', 'oauthHost' ]".
- Harm: small: same tenant, same vendor account, and the finisher is still the starter with the
  grant. It is the one thing of "the connection the sign-in was opened for" that is not sealed.
- Smallest repair: add `connectionId: connection.id` to the map sealed at start.ts 133 and compare
  it with `taken.connectionId` in `targetFits` (a state without it: as today's `null` rule).
- Test: in O04, `update platform.oauth_states set connection_id = <a second connection of the same
  connector>`; expect `oauth_state_invalid` and `asked()` empty.

### L3 (low, recorded limit): a state without the second box stays good for fixed hosts for ever

- Lines: `oauth/start.ts` 65-67 (`null`), `oauth/callback.ts` 268.
- How: recorded in autobuild/PLAN_REVIEW.md line 133. A state lives 10 minutes
  (`3741_oauth_states.sql`), so after the rolling deploy no honest state lacks the box; the `null`
  branch then serves only a writer of the table, who strips the box and has the old behaviour back
  (a code of vendor A exchanged at vendor B after a connection was made again under its id).
- Proof: `t3.mjs`, "stripped null"; test O04 "none" expects `ok` for the fixed connector.
- Smallest repair: none in this step. Put a line in the plan: the step after the deploy (S07 or the
  acceptance step) makes `target === null` `oauth_state_invalid` for every connector and changes the
  one expectation in O04. Without such a line the limit has no end.

### L4 (low): a broken row costs two audit rows and two events every hour, and stays first in the job

- Lines: `oauth/refresh.ts` 189 (claim) before 204 (the check), 276 (release);
  `jobs/connections-oauth-refresh.ts` 73-89 (due list, oldest end first), 131 (`leftDue`).
- How: a row whose host no longer fits is still due, so every run claims its lease
  (`connection.oauth.lease`), refuses at 204 and gives it back (`connection.oauth.release`). It never
  leaves the due list and sorts first; a slice full of such rows keeps the job from the good ones
  (they are still refreshed at their next call).
- Proof: trace; test O06 "the job goes on" and O07 show `NO_LEASE` after, which is the release.
- Smallest repair: call `signInTarget(connection, def)` once before the claim (after line 186) and
  return `secrets_unavailable` there; keep line 204 for the row read under the lease.
- Test: O07's refresh with a count of the audit rows of the connection: none added.

## Remarks (no change asked)

- **The policy of a fixed connector is still read from the URL it allows** (`oauth/flow.ts` 111-112).
  For account hosts it is not (125). `t2.mjs`: an unregistered fixed definition with its token URL on
  `evil.example` gets `policy.hosts = ['evil.example']` and the client's proof; the same URL in an
  account definition is a `TypeError`. `defineConnector` (registry.ts 279-280) keeps a registered
  one on its fixed hosts, and the brief says fixed connectors keep today's path, so this is not a
  fault of the step; PLAN_REVIEW R2 is met for account hosts only. One line would close it:
  refuse in the fixed branch a host that is not in `hosts.fixed`.
- **`accountUrlIssue` (registry.ts 285-293) lets control characters and spaces through in the path**
  (`t1.mjs`: `https://{oauth}/x\t@evil.example/`, `…/\r\nHost: evil`, a trailing space are accepted).
  The host cannot move: the authority is compared as a whole, the filled host is an exact name, and
  flow.ts 121-124 parses the result again. The fixed path has the same looseness. A nit.
- **A sign-in host all accounts share (the `label` form) cannot tell which account the person
  chose at the vendor.** The token is then stored for the account the setting names. Out of scope by
  the brief ("a host or account read from the token answer"); to be kept in mind for the first
  vendor of that shape.
- `label.oauth` may lie under the suffix (`login` + `.vendor.example`): accepted, and the setting
  `login` is then refused as an account (`t1.mjs`), so the tenant cannot name the sign-in host.

## What held

**Hosts and secrets.** One function fills every URL (flow.ts 105-126). The gate is told
`accountHosts(def, settings).oauth` (125), never a host read from the filled URL, and a filled URL
on another host throws before any request (122). The client's proof travels only with that policy
(213-235). `defineConnector` refuses: a literal host, a placeholder anywhere but the whole host,
port, user info, fragment (registry.ts 259-293); `{api}` where any host of the form names an
`oauth` host (287); `label` without a fixed `oauth` host and `client_credentials` on account hosts
(300-307); a placeholder with fixed hosts (268); two forms at once (195). `t1.mjs` tried 13 odd
URLs, an `oauth` host that is an address or a single word, punycode, and a suffix of one part: every
accepted one stays on the constant host.

**The state.** `t3.mjs` with the real `secret-box.ts`: the second box of another state, of another
tenant, the first box put in its place, `null`, an array, a text and an empty object are all
`invalid`; only a missing member is `null`. An old process opens the first box of a new state
(the added member is ignored), so a rolling deploy works both ways: new start and old finish is the
old behaviour, old start and new finish is `null` and good for fixed hosts only. A replay is ended
by the take (one `delete … returning`). No account connector is registered in `src`, and an old
process cannot register one (its `checkOAuth` throws), so no old process can ever finish, refresh or
revoke one: it answers `oauth_off`, `unknown_connector` or `none`.

**Every moment the host or the connector can change, and the line that refuses it.**

| Flow | Moment | Line |
| --- | --- | --- |
| start | row does not fit already | start.ts 119-122 (`secrets_unavailable`, nothing written) |
| start | after the read | none needed: box (133) and URL (170) come from the one read (100); a later change is the finish's |
| finish | between start and take | callback.ts 316 via 266-277, before `tokenRequest` (332); state spent, no call |
| finish | second box stripped, swapped, not opening | start.ts 65-73, callback.ts 306, 268 |
| finish | between the read (315) and the call (340) | the code goes to the host signed in at; store.ts 234, 249 refuse the answer |
| finish | while the vendor answers | store.ts 234 (connector), 249 → 332 (host column and settings); callback.ts 358 |
| refresh | between the first read and the claim | refresh.ts 197 (read under the lease), 204, 219 (`openTokens`, store.ts 362), 226 |
| refresh | between that read and the call | by an update: 227 (`ensureRefreshLease`, the OAuth row is gone); in the table only: token and host are of one row, answer refused at store.ts 249 |
| refresh | while the vendor answers | by an update: store.ts 245 (`busy`); in the table only: 249 (`secrets_unavailable`, lease back at refresh.ts 276); a refusing vendor: **L1** |
| refresh | removed and made again | claim `connector = $6` (store.ts 407); store.ts 234 before 235 and 245 |
| revoke | any | one read (revoke.ts 30); token (34, store.ts 362) and host (39-45) of that row |
| update | host moves | connectors/store.ts 580 (tokens dropped under the lock), 633-638 (OAuth row), no vendor call |

Order under the row lock (store.ts 231-257): connector 234, flow 235, lease 245, host 249, box 253,
as the brief says. Every refusal there rolls the change back: no box, no OAuth row, no audit row.
What is left: finish, a spent state and nothing else; refresh, the lease given back (276) or already
gone, and no failure mark except L1.

**Fixed connectors.** The request and its policy are byte for byte what they were (flow.ts 111-112
is the old `policyOf`). New for them: the second box (about 200 bytes more in a row of 2,048), the
connector compared at the finish and under the lock, and one new refusal at definition (a literal
`{api}` or `{oauth}` in a URL; no registered connector has one). Rows made before the deploy are
read by no new check: `signInTarget` and `checkApiHost` return early for fixed hosts (store.ts 345,
329).

## The tests

Read, not run. They assert on what the gate was asked (`asked`) and what the vendor saw (`seen`),
not on outcomes alone, and each of these changes would fail at least one test: no check before the
token call (O04), no host or connector to `storeTokens` (O05, O12), either half of store.ts 332
dropped (O05 order test), the order connector/lease/host/box changed (same test), settings of the
first read used at refresh.ts 226 (O06 "moved and signed in anew"), `{api}` allowed beside an
`oauth` host (O01), either rule of `platformClientIssue` dropped (O11), a second box that does not
open treated as missing (O04), one owner for both boxes (O02, O08).

Mutants that would live:

1. refresh.ts 207-211: mark the failure without looking at the row again (this is L1; no test has a
   refusing vendor and a changed row together).
2. refresh.ts 204 moved below the grant (after 219): `openTokens` refuses every row that line
   refuses, except one with no box, which would then be marked `oauth_no_refresh_token`.
3. callback.ts 305: open the second box of the peeked row instead of the taken one (no test changes
   the box between peek and take).
4. callback.ts 270: `return true` to `false` (connector gone from the registry): only the code of
   the answer changes, `oauth_off` to `oauth_state_invalid`.
5. callback.ts 268 without `def === undefined ||`: a state of before the change whose connector is
   gone would throw instead of answering `oauth_off`.
6. store.ts 327: unreachable (`flowOf` at 235 throws first), so any change to it lives.
7. flow.ts 122 without the protocol half: equivalent, the filling at 117 only fills `https`.
8. No test changes `connection_id` of a state row (L2).
