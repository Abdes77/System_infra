# TADHS14b · Discovery, signed-in accounts, the fake

## Outcome

Before an account row exists a tenant's own connection can be read, and only read; TikTok's account ids of the sign-in can
be listed; and tests of later tracks can stand in for the platforms behind all checks.

## Read

- autobuild/SPEC.md Q41.415, lines 319 to 377: the three exports of this step, **word for word**
- packages/server/src/advertising/transport/index.ts, connected.ts, request.ts, accounts.ts, platforms.ts
- packages/server/test/advertising/transport/support.ts, send-wire.test.ts (helpers and style), requests.ts
- packages/server/src/connectors/oauth/store.ts (`readOAuthStatus`); flow.ts (how `advertiser:<id>` is kept)
- packages/server/src/adapters/egress.ts, `setEgressForTests` (the form of a test seam)
- autobuild/specs/TADB/SPEC.md lines 60 to 100 and 148 to 156; autobuild/specs/TADG/SPEC.md lines 54 to 80 (reads by POST)

## Owns

- packages/server/src/advertising/transport/discovery.ts, fake.ts (new), index.ts
- packages/server/test/advertising/transport/discovery.test.ts, fake.test.ts (new); support.ts (added helpers)
- docs/DECISIONS.md: one line per choice, `- TADHS14b: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/server/src/connectors/**; wire-types.ts; requests.ts, requests.test.ts, accounts.test.ts, send-wire.test.ts.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.419 Connected accounts and discovery.** The connection is read by the row's
`connectionId` with the tenant's `db`; its connector must be the platform's; its box is opened for
`boxOwner` of that row; `refreshConnection` runs when the token ends within 5 minutes.
`sendDiscovery` does the same with a connection id. It accepts GET, and POST only on a fixed list
of paths that read (Google's search, Microsoft's queries). It needs the features of a connected
account. `connection_missing`, `oauth_not_connected` and a definite `oauth_refresh_failed` become
`sign_in_again`; `connector_off` becomes `feature_off`; `secrets_unavailable` and
`oauth_not_configured` become `not_available`; `oauth_refresh_busy` and a temporary failure become
`paced`.

**Q41.424 The fake.** `setFakeWire` works only while `APP_ENV=test`, else it throws. It replaces
the credential, pacing and the gate call, and nothing before them: features, account and request
checks still run. While it is set, `platformAvailable` is ok for the five platforms and
`managerOf` returns `{ externalId: 'fake-manager-<platform>', billingId: null }` when no row is
`ready`. A fake that runs the request and then throws makes `lost`. TADS builds its simulated
platform on it.

Settled here:

- `sendDiscovery` runs the same lines as `sendWire` without a row: features of a connected account, `platformAvailable`, the
  registered stop, `checkRequest`, the credential, `checkBodyForSecrets`, holds, pacing, the call, one `401`. An `AccountRef` is
  neither needed nor made up; what the request names is not checked against a row, so it can only read.
- **"Only read" is decided by method and exact path**: GET, and POST on a fixed list (Google `/v26/customers/<id>/googleAds:search`;
  Microsoft's query operations as TADB names them), each entry with its vendor page. Everything else, a method override
  included (`checkRequest` refuses those), is a `TypeError` and sends nothing. Never a path of a manager operation.
- `signedInAccounts`: `advertiser:<id>` of `readOAuthStatus(...).scopes`, digits only, in order; another platform's connection,
  another tenant's or none: empty.
- `setFakeWire`: refused outside `APP_ENV=test`. A fake that throws after it ran is `lost`, code `fake`. `null` removes it.
  Checks before the credential still run. **`managerOf` under the fake is TADHS15's**: leave one exported place for it.

Attack cases, each with a test: another tenant's connection id; a connection of another connector or without a sign-in; each
changing method; a POST beside the list, with a trailing slash, an encoded slash, a query that names a second path; each
feature off; the stop; the fake with a swapped account (still `wrong_account`), with a feature off, outside `APP_ENV=test`; two
test files with fakes do not see each other's (the seam is module state).

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS14b.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS14b.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS14b.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS14b.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts` passes,
  `discovery.test.ts` and `fake.test.ts` in it with the cases above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Managed accounts, `managerOf`, the Page's token (TADHS15); TADS's simulated platform.
