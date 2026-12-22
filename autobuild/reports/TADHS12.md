STATUS: DONE

# TADHS12: whose account, which request, which secrets

`packages/server/src/advertising/transport/`: `accounts.ts` (`named`, `checkAccount`), `request.ts`
(`checkRequest`, `checkBodyForSecrets`), `secrets.ts` (`wireSecrets`, `appSecretProof`,
`secretForms`, `cleanAnswer`), each with a test file. Nothing calls them yet (TADHS14a on).

**One point needs a ruling before TADHS14b:** neither the tenant's nor the discovery door takes Microsoft's
`Accounts/Search` by `UserId`, the second half of Microsoft's `listAccounts`. See "Places where the ruling is
stricter", 1.

## Done when

1. `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts`:
   `Test Files 8 passed (8)`, `Tests 392 passed (392)`.
   All 210 samples are accepted at their door: 183 tenant, 8 discovery, 19 manager (18 of kind
   `manager`, and the one of the point above). The 27 of the other two doors are refused at the
   tenant's, also for a tenant whose own account they name. All 5,454 swapped forms are refused
   (google 1569, meta 743, microsoft 1456, tiktok 974, linkedin 712). At the manager's door a
   swapped target id is not refused by `checkAccount` but handed back in `open`; the test compares
   it there, as TADHS15 must.
2. The three modules import no database, no `egress()` and no clock. Their import lines:
   - `accounts.ts`: `./platforms.ts` (type), `./request.ts`, `./wire-types.ts` (type)
   - `request.ts`: `./platforms.ts`, `./secrets.ts`, `./wire-types.ts` (type)
   - `secrets.ts`: `node:crypto` (`createHmac`), `@erp/egress` (`redactSecrets`),
     `../../connectors/oauth/flow.ts` (`oauthClient`), `../../connectors/types/index.ts`
     (`getConnector`), `./platforms.ts`, `./wire-types.ts` (type)

   `redactSecrets` comes from the gate's package; see Deviations.
3. `node tools/verify.mjs --only typecheck` exit 0 (`38 successful, 38 total`); `--only lint` exit 0
   (`Checked 3912 files`); `--only check` exit 0 (`selftest ok: 203 fixtures of 37 checks`).
   The three test files were also typechecked with a temporary config, removed again; after that
   only a variable was renamed in `accounts.test.ts`.
4. Full run, `.tmp/verify-TADHS12.log`: `Test Files 1488 passed | 26 skipped (1514)`,
   `verify: ok in 1403.1 s`.

Verify: exit 0

Earlier starts of the full run: two were stopped by me (I had changed the code; then two runs
overlapped), one failed at `pnpm check` because the import checker cannot parse a loop variable
called `of` in my test. It was renamed. The last run is complete and nothing changed after it but
this report.

## The three doors (ruling of the orchestrator)

- **Tenant** (default): the brief's rules. Refuses by path every call of the manager's table that a
  tenant cannot have as its own, and every listing. Reads that name nothing: Meta `/v27.0/search`,
  `/v27.0/me`; LinkedIn `/rest/adTargetingEntities`; a blob download without a secret.
- **Discovery**: Google `customers:listAccessibleCustomers`; Meta `/me/adaccounts`, `/me/accounts`;
  TikTok `/bc/get/`; LinkedIn `/rest/adAccounts`, `/rest/organizationAcls`; Microsoft `User/Query`.
  Method and exact path, and nothing named.
- **Manager**: the table of TADHS15's brief. The answer has `open` (the one id beside our manager)
  and `needsTarget`.

## Places where the ruling is stricter than the spec's text

1. **Q41.419 and TADHS14b ("Google's search, Microsoft's queries").** The discovery door takes only
   what names nothing. So these are refused there, though TADS Q41.1120 sends them through
   `sendDiscovery`: Microsoft `Accounts/Search` by `UserId`; Google `customers/<id>/googleAds:search`;
   TikTok `/bc/asset/get/`, `/advertiser/info/` and `/advertiser/balance/get/`; `getAccount` of
   every platform; TikTok `listIdentities`. As it stands, discovery can list accounts at Meta and
   LinkedIn, but not finish at Google, Microsoft and TikTok, and `accounts.connect` cannot read the
   chosen account anywhere. TADHS14b needs a decision: for instance a second fixed list of reads
   that may name an account, since no row exists to compare with.
2. **The sample `listAccounts` by `Accounts/Search`** therefore passes only at the manager's door,
   whose table has the path; it hands back the user's id. The tests say so by name.
3. **TADB Q41.811:** Microsoft's `findTargets` is a `User/Query`, so `sendWire` refuses it.

## For TADHS14a

Order: `checkRequest(platform, hosts, request)`; `accountOf`, `owned`; `checkAccount({ platform,
request, row, accountOf, objects: { ids, owned } })`; `wireSecrets(platform, request.secrets, token)`;
`checkBodyForSecrets(request, all)`; the gate with `gate`; `cleanAnswer(response, all)`. `checkRequest`,
`wireSecrets` and `checkBodyForSecrets` throw a `TypeError` with a fixed text; `checkAccount` answers.
Its `reason` holds no id and may be logged.

## For TADHS15: what it must still demand

- A target when `needsTarget` is true, and when `open` is not empty: `open[].id` equals `target.id`,
  and `target.owned` is true. `checkAccount` cannot know whose the id is.
- Without a target nothing in `open`: TikTok `readBalance` has the path of `findAccounts` and LinkedIn
  `createAccount` may name a page, so `needsTarget` is false for both.
- `accountOf` as the table says: `checkAccount` refuses a wrong id but accepts null everywhere, also
  for Google, Meta and TikTok; a Microsoft `Signup` without `ParentCustomerId` names nobody and passes.
- `Accounts/Search` by `UserId` hands back a user: refuse it, the table gives that call no target.
- Billing ids (`invoice_group_id`, `payment_portfolio_id`) are not read.
- LinkedIn `createAccount` with a page needs the page as target; the table of its brief says "no".

## For TADS

- Pass `objects` for every request with an identity (also when `accountOf` names the account), for
  every Microsoft request, for uploads, and for a Meta path that is an object's id. Identities belong
  to `owned`.
- `ids` holds every id **as the request names it**: Google's numbers one by one, not
  `<campaign>~<budget>~<kind>`; TikTok's `identity_id` and `identity_authorized_bc_id` apart; LinkedIn's
  number without the URN; Microsoft's goal by its name; `ReportRequestId`, TikTok's `task_id`,
  `image_hash`, `video_id`, `web_uri` and audience ids too. `owned` must know them.
- Do not send Microsoft's `findTargets`, nor LinkedIn's `sendResults` with no element.
- For the wires: a JSON body, and JSON inside a query, must be exactly `JSON.stringify` output; an id
  must be a string (a 17-digit number, as Meta's `lead_id` could be sent, is refused).

## Deviations

- `cleanAnswer` uses `redactSecrets` of `@erp/egress`, as Q41.416 line 9 says. The brief says "import no
  gate"; it is a pure function on text, nothing here can send.
- Stricter than the brief, each in `docs/DECISIONS.md`: every object at Microsoft's `campaign.` needs
  `objects`; so does Meta's object in the path; `x-restli-method` only with TADL's four values; repeated
  headers refused; Meta bodies must be JSON objects; every body that is no JSON is refused but the
  upload's.
- Wider than the brief in one place: Google's manager field may hold the account itself when the row
  has no parent (TADG sends that; Q41.417 allows "the row's `externalId`").
- TikTok's `listAccounts` samples with `bc_id` pass at the tenant's door only for the row that is that
  Business Center, as the samples have it.
- Existing code (rule 14): `oauthClient`, `getConnector`, `redactSecrets`, `node:crypto`. No search on
  npm: the rest is specific to these requests. No screen was left out.

## Skipped

None: the step has no live check.
