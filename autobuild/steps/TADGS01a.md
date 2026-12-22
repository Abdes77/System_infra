# TADGS01a · Google's pages: accounts, structure, creating, changing, errors

## Outcome

`docs/research/advertising-wire-google.md` says, for the operations on accounts, structure, creating and changing, what Google's own
pages say today: address, fields, limits, errors, page and date. Fixtures and code are written from it, so a wrong line
here is copied everywhere. It also names the existing code the track reuses. TADGS01b adds figures, leads, results and the manager.

## Read

- autobuild/SPEC.md: "Words", "Vendor facts read for this spec" (a start, not the result), Q41.601, Q41.604 to Q41.617, "Decisions taken by default"
- docs/design/part-41.md: section 14.2 from "Rules. One operation is one HTTP request" to the table of errors; section 13.2
- autobuild/specs/part-41/wire.ts.txt (inputs and outputs of the operations below)
- docs/research/advertising-apis-search.md section 1.2; autobuild/specs/part-41/platform-reuse.md section 15

A page is large. Fetch it with curl and keep only its text, for example:
`curl -sSL <url> | python3 -I -c "import sys,re,html;t=sys.stdin.read();m=re.search(r'<article.*?</article>',t,re.S);t=m.group(0) if m else t;t=re.sub(r'<(script|style).*?</\\1>','',t,flags=re.S);print(re.sub(r'\\s+',' ',html.unescape(re.sub(r'<[^>]+>',' ',t))))"`
and search it. Read the two definition documents with a script by schema name; never print them whole.

## Owns

- docs/research/advertising-wire-google.md (new); docs/DECISIONS.md (lines at the end)

## The document

Exactly these headings, in this order:

1. `## 1. How to read this`: versions (`v26`, Data Manager `v1`), the first possible end day of `v26` as `YYYY-MM-DD` (a named month: its first day), the
   day read, what "confirmed" means.
2. `## 2. What exists and is used` (`autobuild/CHAIN_E.md` difference 5): a table need, what is used, where. At
   least: package pattern (`packages/stock`), SHA-256 (`@noble/hashes`), phone numbers (`libphonenumber-js`), the
   gate and its limits (`packages/egress`), generated tests (the seeded generator of `packages/tax/test`, no new
   package), language numbers (typed facts), time zones (`Intl`), and which SDK packages were read for names only.
3. `## 3. Operations`: one `### <name>` for each of: listAccounts, getAccount, listObjects, getObject,
   findByMarker, findTargets, createCampaign, createAdGroup, createAd, createKeywords, addNegativeKeywords, setStatus, setBudget,
   setEndDay, setBid, uploadImage, googleAds.createAssetGroup, googleAds.linkCampaignAssets. Under each, a line
   beginning with each of `Page:` (full address), `Read:` (YYYY-MM-DD), `Confirmed:` (yes, partly or no), `Request:`
   (method and address), `Sent:`, `Answer:`, `Limits:`, `Errors:`, `Note:`. For a read `Sent:` lists the GAQL
   fields with their exact names.
   `createAd` lists the values Google takes for `callToActionText`.
4. `## 4. Errors`: the JSON shape of a Google Ads failure, of a partial failure and of a Data Manager error, each with
   one example; then every code of the table in Q41.607 with its group (`quotaError.RESOURCE_EXHAUSTED`) and
   whether the definition document has it.
5. `## 5. Open points`: a `### OP<n>` for each of these, with an answer, a page, and "confirmed" or "not confirmed":
   - OP1 a second link of the same lead form to one campaign, or call asset to one ad group: error or not, which code.
   - OP2 a radius (`proximity`) on Performance Max. OP3 setting a campaign's budget to the one it has.
   - OP4 which `assetAutomationSettings` types each kind (search, Performance Max, Demand Gen) takes and their
     default; `aiMaxSetting` on search. The full lists to switch off, one per kind.
   - OP5 `geoTargetTypeSetting` `PRESENCE` on Performance Max and Demand Gen. Google's default is `PRESENCE_OR_INTEREST`, also for Demand Gen (Google Ads Help 1722038), so
     without the setting ads reach people outside the places.
   - OP6 `userInterest` as criterion of a Demand Gen ad group. The definition says of `AdGroup.audienceSetting.useAudienceGrouped`: false allows
     "audience segment criteria"; Google's Demand Gen audience page describes only `AudienceInfo`. Whether the setting must be sent.
   - OP7 whether a removed asset group, and the ad of a removed ad group, can be read.
   - OP8 `max_clicks` on Demand Gen: `targetSpend` accepted, or not.
   - OP9 age and gender exclusions as campaign criteria on search and on Performance Max.
   - OP11 how GAQL escapes a quote and a backslash inside a text.
   - OP12 the form of `updateMask` in REST JSON (camel or snake case, nested `targetSpend.cpcBidCeilingMicros`),
     and whether such a mask with an absent value clears it.
   - OP14 in one `googleAds:mutate` with `partialFailure`: what the answer holds for a failed operation and for one
     that used its temporary id.
   - OP15 image rules: largest file, smallest sides per ratio, whether `type` and `mimeType` are needed.
   - OP17 `demandGenCampaignSettings.upgradedTargeting: false` with places and languages on the campaign. (The definition: true, the default, means targeting at
     the ad group "as opposed to the standard campaign-level targeting"; the spec's first text had it the wrong way round.)
   - OP18 `AdGroup.optimizedTargetingEnabled: false` on Demand Gen: accepted, and does it stop Google from widening interests, ages and gender
     (`excludeDemographicExpansion` is ignored then). Google Ads Help 10537509: it is on by default.
   - OP19 negative keywords as campaign criteria on Demand Gen: accepted or not, which error.
6. `## 6. Corrections to the spec`: each fact of the spec a page contradicts, with the page. It wins over the spec for every later step, so write each
   as a clear instruction. "None" if none.
7. `## 7. Not confirmed`: one line per shape a live check must confirm.

Read the pages today; the facts named here were read on 21 and 22 December 2026 and are a start. An unreachable page stops nothing: say
so, take the definition document or Google's published proto files (`raw.githubusercontent.com/googleapis/googleapis/master/google/ads/googleads/v26/`),
and mark it not confirmed. Where nothing confirms a point, name the safe reading: never spend outside the chosen places or audience, never read a missing
cost as 0.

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

- `pg_ctlcluster 16 main start`, then the plan check of the headings (every heading, operation, line and open point named above must be there), `node tools/verify.mjs --only lint` and `node tools/verify.mjs --only check`.
- No full `pnpm verify`: this step changes documents only.

## Done when

- The document has every heading, the 18 operations with their nine lines, and the 16 open points answered
- Every `Page:` line is an address you opened, or says "not reachable"
- docs/DECISIONS.md has a `- TADGS01a:` line naming what is reused
- `--only lint` and `--only check` exit 0

## Out of scope

Any file under `packages/`; the other 15 operations and OP10, OP13, OP16, OP20, OP21 (TADGS01b).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Open the pages yourself and compare. Every operation: address, field names against the definition document,
limits, codes. At least OP3, OP4, OP5, OP8, OP12, OP14, OP17, OP18 and OP19 in full. Correct what is wrong in the document, with
the page. A claim without a page is a finding. (No code changes here: lint and check are enough.)
