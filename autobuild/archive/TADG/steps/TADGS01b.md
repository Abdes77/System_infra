# TADGS01b · Google's pages: figures, leads, results, the manager account

## Outcome

`docs/research/advertising-wire-google.md` also covers figures, search terms, lead forms, leads, the notification, conversions, results over the Data
Manager API, our manager account and the account cap. The fixtures of TADGS11 and the code of TADGS12a to TADGS14 are written from it.

## Read

- docs/research/advertising-wire-google.md whole (the form; TADGS01a wrote it)
- autobuild/SPEC.md: "Words", "Vendor facts read for this spec", Q41.618 to Q41.626
- autobuild/specs/part-41/wire.ts.txt: the operations below; docs/research/advertising-apis-search.md sections 1.3 to 1.5;
  docs/research/advertising-managed-accounts.md section 1

A page is large. Fetch it with curl and keep only its text, for example:
`curl -sSL <url> | python3 -I -c "import sys,re,html;t=sys.stdin.read();m=re.search(r'<article.*?</article>',t,re.S);t=m.group(0) if m else t;t=re.sub(r'<(script|style).*?</\\1>','',t,flags=re.S);print(re.sub(r'\\s+',' ',html.unescape(re.sub(r'<[^>]+>',' ',t))))"`
and search it. Read the two definition documents with a script by schema name; never print them whole.

## Owns

- docs/research/advertising-wire-google.md: added parts, and corrections of a line you can disprove; docs/DECISIONS.md (lines at the end)

## The document

- `## 3. Operations`: one more `### <name>` for each of: readFigures, readSearchTerms,
   setAccountCap, listLeadForms, createLeadForm, listLeads, listConversions, createConversion, sendResults, manager.createAccount,
   manager.findAccounts, manager.closeAccount, leadHook, googleAds.accountCapFor, googleAds.readAccountBudget. Under each, a line
   beginning with each of `Page:` (full address), `Read:` (YYYY-MM-DD), `Confirmed:` (yes, partly or no), `Request:`
   (method and address), `Sent:`, `Answer:`, `Limits:`, `Errors:`, `Note:`. For a read `Sent:` lists the GAQL
   fields with their exact names.
  `setAccountCap` and `manager.closeAccount` say why they cannot work.
- `## 4. Errors`: what the examples of the Data Manager API add.
- `## 5. Open points`, each with an answer, a page, and "confirmed" or "not confirmed":
  - OP10 Data Manager: `accountType` beside the deprecated `product` in `ProductAccount`.
  - OP13 which event a Data Manager field violation names, and how the index is written.
  - OP16 `lead_form_submission_data`: whether `campaign.campaign_budget` and `campaign.advertising_channel_type` can be
    selected with it, and how `submission_date_time` is compared in `WHERE`.
  - OP20 whether a selected metric that is zero stands in a REST row. (The proto files: `Metrics.cost_micros`, `clicks`, `impressions`, `conversions` are `optional`, so a
    zero that is set is written; `AccountBudget.amount_served_micros` is not, so a zero may be left out.) Until a page says otherwise a missing cost is unreadable, not 0.
  - OP21 whether the notification's `lead_id` equals `lead_form_submission_data.id` of the same lead.
- Sections 6 and 7: what this part adds.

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

- `pg_ctlcluster 16 main start`, then the plan check of the headings (now all 33 operations and OP1 to OP21), `node tools/verify.mjs --only lint` and `node tools/verify.mjs --only check`.
- No full `pnpm verify`: this step changes documents only.

## Done when

- The document has all 33 operations with their nine lines, and OP1 to OP21 answered
- Every `Page:` line is an address you opened, or says "not reachable"
- docs/DECISIONS.md has a `- TADGS01b:` line (what was not confirmed, in one line)
- `--only lint` and `--only check` exit 0

## Out of scope

Any file under `packages/`.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Open the pages yourself and compare every operation added here: address, field names against the definition document, limits,
codes; OP10, OP13, OP16, OP20 and OP21 in full. Correct what is wrong, with the page. (No code changes here: lint and check are enough.)
