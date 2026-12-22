# TADHS12 · Whose account, which request, which secrets

## Outcome

Three pure modules decide before anything is sent: whether the finished request may name this account and these
objects, whether it is shaped as allowed, and which secret values it gets. A binding's mistake is not enough to reach
another tenant's account.

## Read

- autobuild/SPEC.md "Decisions taken by default" 10 and 14 (lines 538 to 539 and 547 to 551); docs/design/part-41.md lines 929 to 945
- packages/server/test/advertising/transport/requests.ts (the specification of this step) and `Left out:` in
  autobuild/reports/TADHS12a.md
- packages/server/src/advertising/transport/wire-types.ts, platforms.ts; connectors/oauth/flow.ts (`oauthClient`)
- packages/egress/src/request.ts lines 26 to 40 (placeholders), 72 to 74 and 120 to 150 (`redactSecrets`, `formsOf`)
- docs/research/advertising-sign-in.md, "Meta" (`appsecret_proof`) and method overrides

## Owns

- packages/server/src/advertising/transport/accounts.ts, request.ts, secrets.ts (new)
- packages/server/test/advertising/transport/accounts.test.ts, request.test.ts, secrets.test.ts (new)
- docs/DECISIONS.md: one line per choice, `- TADHS12: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/server/test/advertising/transport/requests.ts, requests.test.ts; wire-types.ts.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.417 Whose account.** Compared as exact text: `accountOf(request)` with the row's
`externalId`. When it is null, `objects` must be given, its `ids` must not be empty, and
`owned(db, account.id, ids)` must be true. One exception: an empty list is allowed for a GET of
Meta's `/v27.0/search` and `/v27.0/me`, a fixed list, because they name no object at all. Meta's
Pages, forms, leads and datasets are ids like the others, so `owned` must know them (TADS, TADF2).
When `objects` is given beside a named account, `owned`
must be true as well: Microsoft names the account only in a header for ad groups, ads and
keywords, and may not notice an object of another account of the same customer (TADB's spec).
Anything else, and an `accountOf` or `owned` that throws, is `wrong_account`, notes an alarm
(Q41.409) and writes one log line with our ids only.

The caller's `accountOf` is not trusted alone. `transport/accounts.ts` looks a second time, by
itself, at every place where a platform's request can name an account: Google
`/customers/<id>` and `login-customer-id`; Meta `act_<id>`; Microsoft `CustomerAccountId`,
`CustomerId`; TikTok `advertiser_id`, `advertiser_ids`, `bc_id` in query and JSON body; LinkedIn
`sponsoredAccount` in path, query and JSON body, plain and percent-encoded. Each one found must be
the row's `externalId`, or, for a manager field, the row's `parentExternalId`. When no account is
named, every id in the path (five digits or more) must be in `objects.ids`. TADHS12 runs it over
the request shapes the five wire specs name.

**Q41.418 The request itself.** The URL is https, on a host of `input.hosts`, which must be a
subset of TADH's own table: the hosts of design 14.2 for that platform. No secret ever goes to
`*.blob.core.windows.net` or another download host; to `www.linkedin.com` one goes only below
`/dms-uploads/`. `request.secrets` must be exactly the placeholders used in URL and headers, and
each must be one the platform has (all: `oauthAccessToken`; Microsoft also `developerToken`; Meta
also `appSecretProof`; TikTok also `clientId`). A body with `{{secret:` in it, or with the bytes
of any credential value of this call, is refused. These are mistakes of our own code: they are
thrown as `TypeError` with a fixed text, no value and no URL.

**Q41.421 Nothing leaks.** Derived secrets are made in `transport/secrets.ts`: `appSecretProof` is
the hex HMAC-SHA256 of the access token with the app secret; `developerToken` and `clientId` come
from the environment. The app secret and the refresh token are never given to `sendWire`'s
gate call. No credential value, plain, base64 or percent-encoded, appears in: a log line, an error
(message, stack, cause), an answer of a procedure, a `SendAnswer`, the gate's call record, the
stand-in's files, an audit row, an outbox row, a queue row, or a request body other than the
vendor's own token request. Proven with marked values over every path of this spec, including
failing ones and answers in which the vendor sends the token back.

Settled here:

- `accounts.ts` is pure: `named(platform, request)` lists **accounts, objects and identities** with their places, from
  path, query, headers and body (parsed as JSON whenever it parses, whatever the content type says), by the member names of
  the samples; beyond the spec's places: Microsoft `AccountId`, `AccountIds`, `ParentCustomerId`; Google
  `customers/<id>/...` names, `operatingAccount.accountId`, `loginAccount`; Meta `account_id`, `?ids=`; LinkedIn `account`,
  `owner`, `dscAdAccount`, `associatedAccount`. A body with such a member that cannot be parsed is a mismatch.
- `checkAccount(...)` answers `ok` or the reason; the caller has already asked `accountOf` and `owned`:
  1. every account id is the row's `externalId`; a manager field as in the next point;
  2. manager field: Google, TikTok, Meta: the row's `parentExternalId`. **Microsoft: the header `CustomerId` equals the row's
     `parentExternalId`, which is the account's own customer and not our manager's id**. LinkedIn has none;
  3. when `objects` is given, **every** object and identity id found is in `objects.ids`, beside an account too;
  4. without `objects`: a request without an account, one naming an identity, and a Microsoft `campaign.` request naming an
     ad group, ad or keyword are `wrong_account`.
- Requests that name nothing: the fixed list is Meta's two GETs, by exact path. A download GET on
  `*.blob.core.windows.net` without a secret passes: it carries no credential. Another GET of a wire spec that names neither
  account nor object (LinkedIn's `findTargets`) is added by exact path with a DECISIONS line; never a changing request.
  LinkedIn's opaque upload address (`/dms-uploads/`) is not searched for ids, but `objects` is still demanded.
- `request.ts`: **two functions**, because the values are known only after the credential is read (Q41.416, 4 and 5):
  `checkRequest` (host, https, port, user info, fragment, placeholders, sizes, no value needed) and
  `checkBodyForSecrets(request, values)`. `checkRequest` refuses the headers `x-http-method-override`, `x-http-method`,
  `x-method-override` on every platform and the member `method` or `batch` in query or body for Meta. Texts are constants.
- `secrets.ts`: `secretForms(value)`, the one list of forms everyone uses: plain, `encodeURI`, `encodeURIComponent`, JSON
  escaped, with `\/`, base64, base64url, and these as latin1 bytes; `cleanAnswer(response, values)` on it for headers and
  bytes; the proof and the environment's values, read at use.
- Report `For TADS:`: pass `objects` for every request with an identity, for Microsoft's children, for uploads; `ids` holds
  every id the request names; identities belong to `owned`.

**The reviewer first** compares `requests.ts` with the five wire specs (operations, member names, places, `accountOf`) and
corrects or adds samples; then reads the modules.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS12.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS12.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS12.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS12.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts` passes: every
  sample accepted for its own account and objects, every swapped form refused, on all five platforms
- the three modules import no database, gate or clock (their import lines in the report)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- Loading accounts, credentials, alarms and sending (TADHS14a on). A sample that contradicts its wire spec: leave the file,
  report `STATUS: BLOCKED` with both texts.
