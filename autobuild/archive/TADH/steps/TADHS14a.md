# TADHS14a · sendWire for connected accounts

## Outcome

`sendWire` sends a wire's request for a tenant's own connection through every check in the order of the contract, and
answers what happened without ever guessing whether something arrived.

## Read

- autobuild/SPEC.md Q41.415, lines 319 to 377: the exports, signatures and comments **word for word**; autobuild/SPEC.md Q41.422, lines 456 to 467
- packages/server/src/advertising/transport/{platforms,accounts,request,secrets,pacing}.ts (exports and comments)
- packages/server/src/connectors/store.ts (`readConnection`, `ConnectionRow`, `boxOwner`), secret-box.ts,
  oauth/refresh.ts (all: `within`, every refusal code), oauth/store.ts (`readOAuthStatus`)
- packages/server/src/middleware/tenant-state.ts (`runtimeReader`); packages/server/src/adapters/egress.ts
- packages/egress/src/types.ts (`EgressErrorCode`); packages/db/src/contract.ts (`ads_alarm_note`)
- packages/server/test/connectors/oauth-refresh.test.ts lines 1 to 245 (world and helpers), ads-fake.ts;
  packages/server/test/advertising/transport/requests.ts

## Owns

- packages/server/src/advertising/transport/index.ts, connected.ts (new)
- packages/server/test/advertising/transport/send-wire.test.ts, support.ts (new)
- docs/DECISIONS.md: one line per choice, `- TADHS14a: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/server/src/connectors/**; wire-types.ts; requests.ts, requests.test.ts, accounts.test.ts.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.416 `sendWire`, in this order.** Nothing is sent when a line fails.
1. Load the account with `account.load(db, account.id)`. Null, or a row with another `id`:
   `no_account`.
2. Features of the tenant (`runtimeReader()`, the tenant of `db`): `advertising.core`,
   `advertising.<platform>`, and `advertising.managed` (managed) or `connectors.core` and
   `connectors.oauth` (connected). Else `feature_off`.
3. `platformAvailable`; else `not_available`. The registered stop; else `platform_stopped`.
4. The request (Q41.418) and the account (Q41.417).
5. The credential: Q41.419 or Q41.420.
6. Holds, then pacing (Q41.422).
7. `egress().request`: 15 seconds, no redirect, `maxRequestBytes` and `maxResponseBytes` from the
   request, at most 6,291,456 and 8,388,608 (Google's pages of figures need the latter), `hosts`
   from the caller within TADH's own table.
8. A `401`, once: read the credential again. When another process stored a newer one, use it; else
   refresh by force. Then steps 6 and 7 once more. A refresh refused for good: `sign_in_again`.
   A second `401`, or one for a credential without an end, is `answered`: the wire's `parse`
   decides, because LinkedIn also says `401` for a missing right.
9. Clean the answer with `redactSecrets` for every value used and every value it was derived from;
   drop `set-cookie`. Return status, headers and bytes. No row is written.

Callers never call `sendWire` inside a database transaction; the file's comment says so and why.

**Q41.423 Sent or not.** `answered` for every HTTP answer. `lost`, with the gate's code:
`timeout`, `connect_failed`, `response_too_large`. `not_sent`: `dns_failed` and `tls` are `paced`
with 60,000 ms; `host_blocked`, `address_not_public`, `self_host` are `not_available`. The other
codes are bugs and are thrown without the URL. The transport repeats a request by itself only
after a `401`.

From Q41.419 (all of it: autobuild/SPEC.md Q41.419, lines 426 to 434): the connection is read by the row's `connectionId` with the tenant's `db`; its
connector must be the platform's; its box is opened for `boxOwner` of that row; `refreshConnection` runs when the token ends
within 5 minutes; and the mapping of its refusals.

Settled here:

- This step exports `sendWire`, `platformAvailable`, `noteRate`, `registerPlatformStop` and the types. TADHS14b adds
  `sendDiscovery`, `signedInAccounts`, `setFakeWire`; TADHS15 `sendManager`, `sendWireAsPage`, `managerOf`. A managed account
  answers `not_sent`, `not_available` until TADHS15; no test pins that. Keep "credential, pacing, gate call" behind one
  function, because the fake replaces exactly these.
- **The registered stop refuses every request, `priority: 'safety'` included** (line 3): it means "send nothing at all to
  this platform". TADS's spec (Q41.1141) registers only its seal there; its normal stop, which lets pauses out, is TADS's own.
  The comment of `registerPlatformStop` says so. **A feature that is off blocks everything too, safety included.** A
  DECISIONS line each, and `For TADS:` "pause first, then switch the key off".
- Line 4 is `checkRequest`; `checkBodyForSecrets` runs after line 5, before holds and pacing, and again after a refresh in
  line 8.
- **"Refresh by force" without editing `refresh.ts`**: after a `401`, read row and status again. When the box now holds
  another access token, use it. Else call `refreshConnection` with `within` = the seconds until the refused token's own
  expiry plus 1, so it counts as run out, while a newer one another process stores does not. A token with `expiresAt` null
  is not refreshed: the `401` is the answer.
- A disabled connection is `no_account`. `retryAfterMs` is null for every reason but `paced` and `platform_stopped`.
- `wrong_account` calls `ads_alarm_note(platform, tenant, 'wrong_account')` and writes one line
  `console.error('ads.wrong_account', { tenantId, accountId, platform })` with our ids. A failing note changes nothing in the
  answer. `accountOf` and `owned` are called once each; what they throw is not logged.
- Answers: `cleanAnswer` for the injected values **and** those they were derived from (app secret, refresh token);
  `set-cookie` dropped. `takeSlot` gets `changedObject(...)`.

Attack cases, each with a test against a real local server (`createTestEgress`, `startTestServer`), which counts requests:
another tenant's connection id in the row; a row whose `id` differs; a row of another platform than the connection's
connector; every swapped form of `requests.ts` sends nothing and raises one alarm; an `owned` that throws, answers a promise
of `1`, or is missing; each feature off alone, also with `safety`; the platform stopped: neither a normal change nor
a safety pause or read is sent; each gate code; a timeout after the server took the request is `lost`; a `401` twice; a refresh
by a second process in between; the vendor echoing token, proof, app secret and refresh token plain, percent-encoded,
JSON-escaped and in base64.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS14a.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS14a.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS14a.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS14a.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/adapters packages/server/test/connectors/oauth-golden.test.ts`
  passes, `send-wire.test.ts` in it with the cases above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Discovery, the fake (TADHS14b); managed accounts, the Page's token (TADHS15); any caller of `sendWire` (TADS).
