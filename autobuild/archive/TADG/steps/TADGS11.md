# TADGS11 · The fixtures of figures, leads, results and the manager account

## Outcome

The second half of the fixtures, written from Google's pages before the code of TADGS12a to TADGS14 by you, who will not write it.
Hashes are worked out with another tool than the package will use.

## Read

- autobuild/SPEC.md: "Words", Q41.604 to Q41.606, Q41.618 to Q41.626
- docs/research/advertising-wire-google.md: section 6 (it wins over the spec), section 3 (the operations below), OP10, OP13, OP16, section 6
- packages/ads-wire-google/src/wire.ts; test/fixtures.ts, test/fields.ts, and test/fixtures/{listObjects,getAccount}/ as the form

## Owns

- packages/ads-wire-google/test/fixtures/{readFigures,readSearchTerms,listLeadForms,createLeadForm,listLeads,leadHook,listConversions,
  createConversion,sendResults,setAccountCap,manager.createAccount,manager.findAccounts,manager.closeAccount,googleAds.accountCapFor,
  googleAds.readAccountBudget}/; extract-fields.mjs and v26-fields.json only if a type is missing; test/fixtures.ts, fields.ts, fixtures.test.ts: what the form
  of `leadHook` needs, and corrections, never to compare less, each named in the report

## Shapes that fixtures and code share

- Query forms, the same in fixtures and code: text in single quotes; not removed is
  `<object>.status != 'REMOVED'`; days `segments.date BETWEEN '<from>' AND '<to>'`; a parent `campaign.id = 111`;
  a page `ORDER BY <object>.id LIMIT 500` and `<object>.id > <last>`; a marker in a name
  `campaign.name LIKE '%[[]abcdefgh2345[]]%'`, in an ad `ad_group_ad.ad.final_url_suffix LIKE '%abcdefgh2345%'`.
  Asset groups: kind `ad_group` searches `asset_group.name`, kind `ad` searches `asset_group.final_url_suffix` (the name holds only the group's marker).
- `readFigures`: `segments.date` selected; cursor stages `customer`, `campaign`, `ad_group`, `asset_group`, `ad`, `keyword` with Google's page token as
  token (write a cursor as `"$cursor": { "stage", "token" }`, as in `listAccounts`); every query on campaigns or below reads the campaign's budget and
  kind only where an id needs them. `readSearchTerms` does not select `segments.date`: Google then adds up over the days.
- `leadHook` has its own form. `answer*.json` and `error*.json` hold `page`, `read`, `confirmed`, `note`, `body` (raw text), `key`,
  `verify` (expected true or false) and `leads` (expected result of `read`, or null). `build.json` holds, in place of a request, the `webhook` member of
  `createLeadForm` that sets the key, because KAD14 wants one of each. Cases: right key, wrong key, no key, empty secret, a `form_id` above 2^53, a test notification, no `lead_id`, no JSON.
- `sendResults`: `events:ingest`, `{ destinations: [ { operatingAccount, loginAccount, productDestinationId } ], encoding: 'HEX', events }`. An account is
  `{ accountType: 'GOOGLE_ADS', accountId }`: `product` of Q41.624 is marked deprecated in Google's definition (OP10). An event: `transactionId`,
  `eventTimestamp`, `eventSource: 'WEB'`, `conversionValue` in units and `currency` when there is a value, then `adIdentifiers` with one click id, or
  `userData.userIdentifiers` with `emailAddress` and `phoneNumber` hashed; `consent` only for `granted`.
- `createConversion`: `googleAds:mutate` with `conversionActionOperation.create`. `createLeadForm`: `assets:mutate` with `leadFormAsset`.
- `manager.createAccount`: `customers/<manager>:createCustomerClient`, `{ customerClient: { descriptiveName, currencyCode, timeZone } }`.
- `googleAds.accountCapFor`: `input` holds `{ ids, value }`; `accountBudgetProposals:mutate` `{ operation: { create } }`; `UPDATE` with `accountBudget`,
  `CREATE` with `billingSetup`, name, start `NOW`, end `FOREVER`; `proposedSpendingLimitMicros` = spent + more, and with `CREATE` spent is 0: a new budget counts from 0.
- `setAccountCap`, `manager.closeAccount`: build = the read of Q41.606; `answer.json` and `error.json` both expect the refusal.

At least, beside one of each kind per operation: `readFigures` for all five levels, a page token, a removed campaign with spending, a
fraction of a lead, JPY, and an `error` fixture with 200 and a row without `costMicros` (class `unknown`; OP20); `listLeads` with a custom question, a Performance Max campaign, an offset in the time; `createLeadForm` with and without
`notify`; `sendResults` with each match key, both consents, each refusal of Q41.624, a `currency` that is not three capital letters, one bad event among three, nothing left to send, a quota
answer, and two full entries (`build-full-click.json`, `build-full-person.json`) with every optional member at its limit, with which TADGS13 measures `maxResults`:
key of 100 characters, click id of 200 (or e-mail and phone), `valueMinor` 9007199254740991 in `KWD` (3 digits), consent granted, `at` with milliseconds
(`autobuild/CHAIN_E.md` difference 11 wins over the spec's 300: no fixture and no note states a number of results per request); `manager.findAccounts` with a marker and a closed account; an account budget without limit, one with a pending proposal, none.

Hash with `printf '%s' '<normalised value>' | sha256sum`; include Google's two examples of Q41.625 and invented `jane.doe+x@gmail.com` addresses with dots and `+`.

## Rules of this track

- No call to an advertising platform, no account, no key. Allowed is reading documentation:
  `developers.google.com`, `support.google.com`, Google's proto files on GitHub and the two public definition documents
  `https://googleads.googleapis.com/$discovery/rest?version=v26` and
  `https://datamanager.googleapis.com/$discovery/rest?version=v1` (curl; keep downloads in `.tmp/tadg/`).
- Every value in code, tests and fixtures is invented: accounts `1234567890` and `9876543210`, addresses
  at `example.com`, phones `+1 …555-01xx`. Never quote a value of an input in an error message.
- `src/wire.ts` is a fixed copy (`autobuild/CHAIN_E.md` difference 9). A mistake in the contract is no
  reason to change it: report `STATUS: BLOCKED` with the member and what is wrong.
- Change only what "Owns" names. Not `packages/ads`, another `packages/ads-*`, `packages/egress`,
  `packages/server`, `autobuild/**` (but your report), `docs/design/**`.
- The words deal, contact, company, companies (any case, as whole words) fail `pnpm check` in `src/**/*.ts`;
  such a vendor word stands in `src/vendor/words.json` and is read from there.
- Existing code first (builder rule 14). For anything generic (hash, phone number, time zone, base64) use the two
  dependencies or the language itself. For a request shape Google's page leaves open, look once at `google-ads-api` (MIT) or
  `@google-ads/datamanager` (Apache-2.0) for names; copy nothing, nothing from n8n, add no dependency. Say in the report
  what you looked at and used.
- A choice you had to make gets one line at the end of `docs/DECISIONS.md` under
  `## Final build, track TADG` (add the heading at the end if it is missing): `- <step id>: …`.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS11.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS11.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- Corrections C12 to C18 (section 6 of `docs/research/advertising-wire-google.md`, added by TADGS01b) win over this brief and the spec. C13: an `UPDATE` of an account budget carries `updateMask`. C14: use its formula as it now stands (a credit larger than the amount served has its own fixture). C15 and C16 give `sendResults` two more cases with a fixture each. OP21 stays unconfirmed.

## Done when

- The fifteen folders have their fixtures with page and date, and the cases above
- `pnpm test packages/ads-wire-google` passes (`fixtures.test.ts` reads the new folders; no unknown name)
- The report names the tool the hashes come from and each shape marked `confirmed: false`
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Anything under `src/`; the fixtures of TADGS03b and TADGS03c.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Open Google's pages and compare. Work out three hashes yourself with another tool. Check that no fixture of `sendResults` holds a
plain e-mail or phone in `request`, and that each refused result is really absent from it.
