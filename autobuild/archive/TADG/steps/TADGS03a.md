# TADGS03a · Fixture tools

## Outcome

The tools every later test stands on: a loader for fixtures, a comparison of a built request with its fixture, a check that every name in a
request really exists in Google's definition, and a test over all fixtures. If they compare too little, wrong requests pass later, so they are
tested themselves with invented requests of every address.

## Read

- autobuild/SPEC.md: "Words", Q41.604, Q41.628
- packages/ads-wire-google/src/wire.ts lines 1 to 90; the export lines of src/cursor.ts (TADGS04a)
- docs/research/advertising-wire-google.md: section 1, OP12

## Owns

- packages/ads-wire-google/test/: fixtures.ts, fields.ts, extract-fields.mjs, fixtures.test.ts, tools.test.ts, fixtures/v26-fields.json

## Interfaces

- `test/fixtures.ts` (uses `node:fs`; only tests import it):
  ```ts
  export const CONTEXT: WireContext; // accountId '1234567890', managerId '9876543210', currency 'USD', currencyDigits 2,
  // timeZone 'America/New_York', identityId null, now '2026-12-21T15:00:00.000Z'
  export interface Fixture { file: string; kind: 'build' | 'answer' | 'error'; page: string; read: string;
    confirmed: boolean; note: string; context: WireContext; input: unknown; request?: unknown; status?: number;
    headers?: Record<string, string>; body?: unknown; answer?: unknown }
  export function fixtureFolders(): string[];
  export function fixturesOf(operation: string, kind?: Fixture['kind']): Fixture[]; // sorted by file; [] when no folder
  export function responseOf(f: Fixture): WireResponse;
  export function expectRequest(request: WireRequest, f: Fixture): void; // vitest's expect
  ```
- A file is `test/fixtures/<operation>/<kind>[-<case>].json`. On disk: `page`, `read` (YYYY-MM-DD), `confirmed`,
  `note`, `context` (only the members that differ from `CONTEXT`), `input`; a build fixture then `request`
  `{ method, url, headers, body, maxRequestBytes?, maxResponseBytes? }`, the others `status`, `headers`, `body` and
  `answer`, the whole `WireAnswer`. `{ "$base64": "…" }` stands for bytes, `{ "$text": "…" }` as a body for raw text.
- `expectRequest` compares method, address, header names in lower case, limits (absent means absent), `secrets`
  equal to `['oauthAccessToken']`, and the parsed body with `toEqual`. A body's `query` is compared by parts: same
  `FROM`, `ORDER BY`, `LIMIT`, same set of `WHERE` conditions; every field the fixture selects is selected.
- A cursor in a fixture is written `{ "$cursor": { "stage": "…", "token": "…" } }`, in `input` and in `answer`; `fixtures.ts` turns it into text with `writeCursor`.
- `test/extract-fields.mjs <ads.json> <datamanager.json>`: a plain Node script that reads the two downloaded definition documents and writes
  `test/fixtures/v26-fields.json`: `{ sources, ads: { <Type>: { <field>: null | "<Type>" | ["ENUM", …] } }, dataManager: { … } }`, names only, types without their long
  prefix (`Metrics` exists twice; take `Common`). It follows every reference from these start types and no others: `SearchGoogleAdsRequest`, `MutateGoogleAdsRequest`, `MutateAssetsRequest`,
  `MutateCampaignCriteriaRequest`, `MutateAdGroupCriteriaRequest`, `MutateAccountBudgetProposalRequest`, `CreateCustomerClientRequest`, `Metrics` (of `Common`), `Segments`,
  `Customer`, `CustomerClient`, `Campaign`, `CampaignBudget`, `AdGroup`, `AssetGroup`, `AdGroupAd`, `AdGroupCriterion`, `GeoTargetConstant`, `UserInterest`, `Asset`,
  `LeadFormSubmissionData`, `SearchTermView`, `KeywordView`, `ConversionAction`, `AccountBudget`; for the Data Manager `IngestEventsRequest`. Never `GoogleAdsRow`; `MutateOperation` is cut
  to budget, campaign, campaign criterion, ad group, ad group ad, ad group criterion, asset, asset group, asset group asset, campaign asset, ad group asset and
  conversion action operations. It opens no connection.
- `test/fields.ts`: `unknownNames(request: WireRequest): string[]`: walks the JSON body from the type its address asks for
  (`googleAds:mutate`, `assets:mutate`, `campaignCriteria:mutate`, `adGroupCriteria:mutate`, `accountBudgetProposals:mutate`,
  `:createCustomerClient`, `googleAds:search`, `events:ingest`) and returns every member name, enum value, `updateMask` path and GAQL field
  (`campaign.end_date_time` → type `Campaign`, `endDateTime`; `metrics.*`, `segments.*`) that the extract lacks. An address it does not know throws.
- `test/fixtures.test.ts` (`// @vitest-environment node`): every fixture has all head members, a `page` on a Google host, a
  valid date; an `answer` fixture has `ok: true` and an `error` fixture `ok: false` (exceptions: the two refusing
  operations, `setAccountCap` and `manager.closeAccount`; `leadHook` has its own form, TADGS11); request names are known to `unknownNames`; no fixture holds
  a text that looks like a token, except the placeholder `{{secret:oauthAccessToken}}` and, in `errors/`, the invented tokens `ya29.invented` and `1//invented`; no
  address outside `example.com` except Google's own hashing examples of Q41.625 and invented `jane.doe…` addresses at `gmail.com` and `googlemail.com`; no phone outside
  `555-01xx` except Google's example. It covers folders added later without a change, and passes with none.
- `test/tools.test.ts`: `unknownNames` and `expectRequest` on invented bodies of each address above: a right one passes; a wrong member, a wrong enum value, a wrong
  mask, a wrong query field, a missing `WHERE` condition, one more operation, another order, another amount each fail. Cases need no page: they test the tool.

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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS03a.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS03a.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most two full runs. A second one is due when the first failed, or when code changed after it. If the second fails only on a
  test outside this package that passes when run alone, stop: report `STATUS: BLOCKED` with the test's name and both results.

## Done when

- `pnpm test packages/ads-wire-google` passes; each address has its right and its wrong cases in `tools.test.ts`
- `v26-fields.json` is under 400 kB; running `extract-fields.mjs` and then `pnpm exec biome check --write` on it again gives the same file (say so in the report)
- `fixtures.test.ts` and `tools.test.ts` run in under 2 s together
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

The fixtures themselves (TADGS03b, TADGS03c, TADGS11); anything under `src/`.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Try to get a wrong request past `expectRequest` and `unknownNames` (five attempts of your own, for mutate, ingest and proposal bodies too) and close
each gap. Look up ten fields of `v26-fields.json` in the definition document.
