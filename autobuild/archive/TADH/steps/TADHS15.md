# TADHS15 · The managed door, sendManager, Page tokens

## Outcome

Requests for accounts under our manager go out with the manager credential and with nothing a tenant chose; manager calls
and Meta's Page calls have their own narrow doors.

## Read

- docs/design/part-41.md: A2 (lines 514 to 523), A16 (lines 568 to 572), 10.1 (lines 929 to 945)
- autobuild/SPEC.md Q41.415, lines 319 to 377: `sendManager`, `managerOf`, `sendWireAsPage`, **word for word**
- packages/server/src/advertising/transport/index.ts, connected.ts, fake.ts, managers.ts, accounts.ts, pacing.ts, secrets.ts
- packages/server/test/advertising/transport/support.ts, requests.ts (kinds `manager`, `identity`), send-wire.test.ts;
  packages/db/test/ads-managers-lock.ts
- the manager clauses: autobuild/specs/TADG/SPEC.md lines 350 to 356; TADF 293 to 307; TADB 137 to 140, 256 to 264; TADT 356 to
  390; TADL 364 to 380; docs/research/advertising-sign-in.md, dead tokens

## Owns

- packages/server/src/advertising/transport/managed.ts, page.ts (new), index.ts, fake.ts (`managerOf` under the fake)
- packages/server/test/advertising/transport/managed.test.ts, page.test.ts, importers.test.ts (new), fake.test.ts (added cases)
- docs/DECISIONS.md: one line per choice, `- TADHS15: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- requests.ts, requests.test.ts, accounts.test.ts, send-wire.test.ts, discovery.test.ts; wire-types.ts.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.420 Managed accounts and `sendManager`.** The token comes from the platform's row of
`ads_managers` and from nowhere else; a managed row with a `connectionId`, or a connected row
without one, is `wrong_account`. The row's `parentExternalId`, when set, must be the manager's
external id. `sendManager` compares `accountOf(request)` with the manager's own id and runs the
same second look; an id of another account in the request (moving a balance, closing an account)
is allowed only when the request's path is in a fixed list of manager calls. For those the caller
(TADM) checks that the named account is this tenant's: the contract has no place for it. LinkedIn
has no manager account, so its row's `externalId` is our signed-in member's id. `sendManager`
needs `advertising.managed` of the given tenant and takes that tenant's share. The staff side
holds no key, so there `sendManager` answers `not_available`: staff procedures leave it to a job
of the client side. A test reads the imports: `sendWire`, `sendWireAsPage` and `sendDiscovery`
only from `packages/server/src/advertising/**`, `sendManager` only from TADM's folder
`advertising/managed/`; none from workflows, scripts or the public API (A2).

**Q41.425 The token of a Facebook Page.** TADF's operations in `PAGE_TOKEN_OPERATIONS` need the
Page's token under the name `oauthAccessToken`, and the proof made from it. `sendWireAsPage` runs
the same checks as `sendWire`; `pageId` must be digits, in `objects.ids`, and so `owned`. It then
reads the Page's token with the account's own token (`GET /v27.0/<pageId>?fields=access_token`,
paced as a request), uses it for this one request, and keeps it nowhere: no row, no cache, no log,
and both answers cleaned of it. No right to the Page: `not_sent`, `no_account`. For another
platform it throws.

Settled here, each with a DECISIONS line where it differs from the text above:

- **The rule on `parentExternalId` is per platform**: Google, TikTok and Meta: when set, it is the manager's external id.
  Microsoft: it is the account's own customer (`SignupCustomer` makes one under ours), so it is compared with the header
  `CustomerId` only (`accounts.ts`), never with our manager. LinkedIn: not compared.
- **`sendManager` gets one optional member** (an addition to design 14.3):
  `target?: { id: string; owned(id: string): Promise<boolean> }`. A frozen table gives, per platform, exact method and path, the
  allowed `accountOf` result and whether a target is needed; a request beside it is `wrong_account`:

  | Platform | Calls | `accountOf` | `target` |
  | --- | --- | --- | --- |
  | Google | `customers/<manager>:createCustomerClient`; `googleAds:search` under the manager | manager | no |
  | Meta | `/<business>/adaccount`, `/owned_ad_accounts`, the read of the business | manager | no |
  | Meta | `/<business>/client_pages` (names a Page) | manager | the Page |
  | Microsoft | `Customer/Signup`; `Accounts/Search` | manager or null | no |
  | TikTok | `/bc/advertiser/create/`, finding accounts | manager | no |
  | TikTok | balance by account, `/bc/transfer/` | manager | the account |
  | LinkedIn | create and find accounts, the poster-role finder | null | no |
  | LinkedIn | asking for the poster role (names an organization); closing an account | null; the account | that id |

  Any id found (`named(...)`) that is neither the manager's nor `target.id`, and a `target` that is missing, not owned or
  throws, is `wrong_account` with an alarm for that tenant. Read the exact paths from the wire specs. A test runs over
  **every** `manager` sample of `requests.ts`.
- `sendManager` runs lines 2, 3, 4 (host, placeholders, the table), 5 (manager), 6, 7, 8, 9 of Q41.416.
- The credential is chosen by the row's `origin` and nothing else; both contradictions are `wrong_account` with an alarm,
  before any credential is read. `managerAccess` gives the token; a `401` goes through `opts.not` once.
- **`noteManagerVerified` only for an accepted request**: Meta a 2xx; TikTok a 2xx **and** `code` 0 at the top of the body.
  400 with code 190, 200 with `code` 40105, 429 and 5xx prove nothing.
- **`sendWireAsPage`: every failure of the token read is `not_sent`**, because the real request never left: timeout, 5xx, 429
  and an unreadable answer `paced` (a 429 also notes the stop); a dead token `sign_in_again`; no right or no token
  `no_account`. `lost` can come only from the second request. Both answers are cleaned of the Page's token with `cleanAnswer`.
- `importers.test.ts` reads the import statements of all `.ts` files of `packages/*/src` and `apps/*`; prove with a planted
  text that it can fail.

Attack cases, each with a test, with **two tenants under one manager on every platform**: tenant A's row and B's external id
in every place (`requests.ts`): nothing sent, one alarm for A; a managed Microsoft account whose customer is not ours
passes, with another customer in the header not; a `connectionId` on a managed row; `advertising.managed` off; no manager
row; state `failed`; `sendManager` with a target of another tenant, without one, with a path beside the table; without
`TENANT_SECRETS_KEYS`; a `pageId` not in `objects.ids`, not owned, not digits; each failure of the token read; the Page's
token searched in every answer, log line, row and file of the stand-in.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS15.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS15.log`.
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
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS15.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS15.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts` passes with the
  cases above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- TADM's calls and its `target.owned`; TADS's `owned`; screens.
