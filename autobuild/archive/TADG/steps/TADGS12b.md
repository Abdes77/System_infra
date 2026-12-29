# TADGS12b · Lead forms, leads, notifications

## Outcome

Lead forms and the leads they bring, read on a schedule or announced by Google. The notification is the only thing an outsider can send
us, so its key is checked strictly.

## Read

- autobuild/SPEC.md: "Words", Q41.605, Q41.606, Q41.620 to Q41.622; docs/research/advertising-wire-google.md: section 6 (it wins over the spec), the four parts, OP16, OP21
- packages/ads-wire-google/src/wire.ts: `WireLeadForm`, `CreateLeadFormInput`, `WireLead`, `WireLeadHook`; src/accounts.ts (the form of an operation)
- packages/ads-wire-google/test/fixtures/{listLeadForms,createLeadForm,listLeads,leadHook}/

## Owns

- packages/ads-wire-google/src/leads.ts, src/lead-hook.ts; packages/ads-wire-google/test/leads.test.ts, test/lead-hook.test.ts

## Helpers that exist (from TADGS04a and TADGS04b): use them, write no second copy

- `src/operation.ts`: `operation<I, O>({ effect, manager?, check?, refuse?, build, read, onError? })` makes the
  `WireOperation`: `check` throws `TypeError`; `refuse` answers `Refusal { code, field, message } | null` and
  then `build` gives the harmless read of Q41.606 and `parse` the refusal (`invalid`, `not_applied`); `read`
  gets the JSON of a 2xx answer; `onError(ctx, input, error, json)` may replace an error (null: keep it);
  whatever `read` throws becomes class `unknown`, so `parse` never throws.
- `src/request.ts`: `search(ctx, query, { pageToken, maxResponseBytes, account, login, manager })`,
  `mutate(ctx, operations, { partialFailure })` (`googleAds:mutate`), `adsPost(ctx, path, body, options)`,
  `accessibleCustomers()`, `dataPost(ctx, path, body)`; `BIG_ANSWER_BYTES` 8,388,608, `IMAGE_BODY_BYTES`.
- `src/ids.ts`: `campaignId`, `readCampaignId` (`{ campaign, budget, letter }`), `letterOf`, `adGroupId`,
  `assetGroupId`, `readGroupId`, `adId`, `assetGroupAdId`, `readAdId`, `keywordId`, `readKeywordId`, `digits`,
  `resource(ctx, collection, id)`, `lastId(resourceName)`, `checkMarker`, `checkNamed(name, marker)`.
- A JSON file is imported `with { type: 'json' }`. `src/refuse.ts`: `refusal(code, field, message)`.
- `src/read.ts`: `objectAt`, `optObject`, `listAt`, `textAt`, `optText`, `digitsAt`, `numberAt` (absent: throws),
  `numberOr0`, `flagAt`.
- `src/errors.ts`: `errorOf`, `unknownError(message)`, `failuresOf(partialFailureError)` → `{ index, error }[]`.
- `src/gaql.ts`: `select({ fields, from, where, orderBy, limit })`, `quoted`, `contains`, `dayText`.
- `src/money.ts`: `toMicros`, `toMinor`, `toUnits`, `unitsToMinor`. `src/time.ts`: `checkDay`, `dayStart`,
  `dayEnd`, `daysBetween`, `localText`, `utcOf`. `src/cursor.ts`: `writeCursor(stage, token)`, `readCursor(text, stages)`.
- `test/fixtures.ts`: `fixturesOf(operation)`, `expectRequest(request, fixture)`, `responseOf(fixture)`;
  `test/fields.ts`: `unknownNames(request)`. A test that reads files starts with `// @vitest-environment node`.

## Interfaces

- `leads.ts`: `listLeadForms` (`asset.type = 'LEAD_FORM'`, pages of 500 by id, `active` true). `createLeadForm`: fields by a table; `message`: refusal
  `field_not_supported`; no field: `TypeError`; the business name is `name` without ` [marker]`, cut to 25 characters at a word (one longer word is cut hard);
  `callToActionDescription` is `headline` cut to 30 the same way; `callToActionType: 'LEARN_MORE'`; `thankYouUrl` as the asset's `finalUrls` with
  `postSubmitCallToActionType: 'VISIT_SITE'`; `notify` as `deliveryMethods[0].webhook`. Addresses must be `https`.
- `listLeads`: one page of `lead_form_submission_data`; `from` older than 60 days before `ctx.now` is moved up to that; compared as OP16 says. `at` by `utcOf`. Names of
  Google's fields in lower case; a custom question under its own text. `campaignId` in full form; if OP16 says budget and kind cannot be read there,
  `<campaign>~0~O` (the number before the first `~` holds; a `- TADGS12b:` line). `adGroupId`, `adId` null where Google gives none. `test` false.
- `lead-hook.ts`: `leadHook: WireLeadHook`. `verify(headers, body, secret)`: body over 262,144 bytes, no JSON object, `google_key` missing, no text or empty, or an
  empty secret: false. Otherwise SHA-256 of both UTF-8 values, all 32 bytes compared with one accumulated difference, no early end. `read(body)`:
  `[{ routeKind: 'form', routeId, leadIds: [lead_id] }]`, or null. `form_id` is taken from the raw text (a number can pass 2^53), only the member at the top
  level of the object, not the same words inside an answer's text. Neither throws, whatever the bytes are.
- `lead_id` of the notification and `id` of `listLeads` are both given as Google gives them. If OP21 does not confirm that they are equal, say so for `WIRE_NOTES` of both.
- For every operation: each `build*` fixture through `expectRequest`, each `answer*` and `error*` fixture
  through `parse` with `toEqual`; `unknownNames` is empty for every built request.
- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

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
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS12b.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS12b.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- `fixturesOf('leadHook')` is empty on purpose: read those fixtures with `leadHookFixtures()` of `test/fixtures.ts`.
- Corrections C12 to C18 (section 6 of the research document) win over this brief. OP21 is unconfirmed: note for `WIRE_NOTES` that leads are made only from `listLeads`, never from the id of a notification. OP16: the filter compares with a plain day.
- `read` and `onError` of an operation return a `WireAnswer`, not the bare value (`packages/ads-wire-google/src/operation.ts` as TADGS04b built it wins over this brief).
- `utcOf` throws on a broken time, but `parse` must never throw: that becomes a `WireError` of class `unknown`. `utcOf` was built before OP16 was answered: compare the form it reads with OP16 in `docs/research/advertising-wire-google.md` and correct it if they differ.

## Done when

- The four folders of fixtures pass
- A lead whose answer text holds `"form_id": 5` or `"google_key": "…"` does not change what `read` or `verify` see; a member given twice counts as
  `JSON.parse` counts it, in both
- 300 generated notifications (seeded, cut, doubled, binary) never throw and are never verified with a wrong key
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Figures (TADGS12a). Sending results (TADGS13). Receiving the notification over HTTP (TADI).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Compare the code with the fixtures, section 6 of the research document and the spec; those were compared with Google's pages already.
Open a page only for a fixture with `confirmed: false`, a listed fixture correction, or a point named here.

You are independent: you did not see this work. Judge from the spec, the fixtures and the diff before
you read the builder's report. Say for each point in the review report what you checked and what you found:
- can a notification without the right key pass `verify`, by any body, encoding, type of `google_key` or empty secret; does its
  time depend on how much of the key is right;
- can text a visitor typed into a form change the route or the lead id;
- is a lead's time right in winter and summer; can a lead be skipped between two pages.
