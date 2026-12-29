# TADGS15a · The whole package and its conformance test

## Outcome

`@erp/ads-wire-google` exports one finished `wire` with every operation, notes on each, and the side operations. One test
walks over all of them and proves the rules that hold for each, so that a later change of version cannot lose one silently. It prints the
table of KPI KAD14.

## Read

- autobuild/SPEC.md: "Words", Q41.603, Q41.608, Q41.628, "Decisions taken by default" with "What other tracks must agree with"
- docs/research/advertising-wire-google.md: sections 1, 6 (it wins over the spec), 3, 5, 7
- packages/ads-wire-google/src/wire.ts (the last interface); the export lines of src/*.ts and src/create/*.ts; test/fixtures.ts, test/fields.ts
- autobuild/reports/TADGS05.md to TADGS14.md: only lines on `WIRE_NOTES`, `Fixture corrections:`, `Deviations:`, `For the chain session:`

## Owns

- packages/ads-wire-google/src/notes.ts, src/index.ts, test/conformance.test.ts; repairs in other files of the package, each named in the report

## Interfaces

- `src/index.ts` exports, by name, the values `wire`, `WIRE_NOTES`, `googleAds`, `IMAGE_LIMITS`, and `export type * from './wire.ts'`. Nothing else.
- `wire: AdsWire`: `platform: 'google'`, `apiVersion: 'v26'`, `apiVersionSunset` the day section 1 of the research document names (the spec's
  `'2027-11-01'` unless Google named another; the research document wins), `hosts: ['googleads.googleapis.com',
  'datamanager.googleapis.com']`, `mediaBy: 'bytes'`, `maxResults: MAX_RESULTS` (of `src/results.ts`,
  measured by TADGS13; `autobuild/CHAIN_E.md` difference 11 wins over the spec's 300), `operations` with exactly the 25 names of Q41.603, `manager` with exactly
  three, `leadHook`, `accountOf`. No key with the value `undefined`.
- `googleAds = { createAssetGroup, linkCampaignAssets, accountCapFor, readAccountBudget }`. These four are all.
- `WIRE_NOTES: Readonly<Record<string, { page: string; read: string; confirmed: boolean; note: string }>>`: one entry for each of the 25 operations,
  `manager.<name>`, `leadHook`, `googleAds.<name>`: 33 keys. The notes say what a caller must know and the contract does not: an empty
  first page of `listAccounts`; what a campaign id holds and when it changes; what is refused and with which code; what is left out silently; that
  `200` of `sendResults` means accepted and not counted, and there also the number of `maxResults` (digits, no separator) and its test's name word for word,
  `measured: the largest sendResults body fits the gate`; that `accountCapFor` only proposes, needs invoicing, and nothing may rely on it; that a lead
  form's business name and call line come from `name` and `headline`; lists up to 8 MiB; that `setBudget` on a budget
  several campaigns share changes all of them, so the caller checks `sharedBudgetId` first; that `accountCapFor` takes `spentMinor` only from `readAccountBudget`, and 0 for a first budget;
  whether a notified and a polled lead have the same id (OP21); which kind or limit is refused because Google cannot hold it (OP5, OP6, OP9, OP18, OP19); corrections of design 14.2's table of errors.
- `test/conformance.test.ts` (`// @vitest-environment node`), over all 33, a list written out in the test and compared with the exports:
  - each has at least one `build`, one `answer` and one `error` fixture with page and date, and its note, whose `confirmed` is false when a fixture's is;
  - **every file of every folder is used**, `errors/` and `leadHook/` included: each `build*` through `expectRequest`, each `answer*` and `error*` through `parse` (`errorOf`,
    `verify` and `read`) with `toEqual`; the number run equals the number of `.json` files on disk (without `v26-fields.json`), and both are printed;
  - `build` twice gives the same bytes and does not change input or context (frozen deeply); host, `secrets`, headers and sizes are in range; only
    `uploadImage` sets `maxRequestBytes`; no `developer-token` header;
  - effect `read` never builds an address with `mutate` or `:create`; `accountOf` gives the context's account (null and the asked account for the turns of `listAccounts`),
    and throws when one account number in the body is exchanged for another;
  - `parse` with an empty, cut, wrong-typed, deeply nested, binary and HTML answer, for status 200, 400, 401, 403, 404, 429, 500, gives a value or an error whose class and
    outcome fit, and never throws; a refused input gives the refusal for each;
  - `wire.maxResults` full entries (the two `build-full-*` fixtures, repeated) build a `sendResults` request; 50 more would not fit the gate's body, or
    `maxResults` is 2,000; one more than `maxResults` is a `TypeError`; the note of `sendResults` holds number and test name;
  - `unknownNames` is empty for every built request;
  - it prints the KAD14 table (operation, build, answer, error, confirmed) and the line `KAD14 <n> of 33 operations (<p> %)`, and fails under 100 %.
- The printed lines are seen only with `--reporter=default`: the reporter vitest picks for an agent hides them. Under 5 s in all; no single test over 2 s.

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

- **Fixtures and test tools.** `test/fixtures/**` was written from Google's pages by another agent and is the specification of
  the shapes; `test/fixtures.ts`, `test/fields.ts` and `test/fixtures.test.ts` compare with it. Change one only when Google's page,
  the spec or the contract proves it wrong, never to compare less: correct it, say so in a fixture's `note` with page and date,
  and list its full path from the repository root (`packages/ads-wire-google/test/…`) under `Fixture corrections:` in the report
  (the gate refuses an unnamed change). Your own extra cases go into the unit test, not into new fixtures.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS15a.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS15a.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

## From earlier reviews

- `WIRE_NOTES` on `sendResults`: `key` and click ids are sent exactly as given, so a caller never puts an e-mail address or phone number in them; one broken result (empty key, negative amount) makes `build` throw for the whole request (see `autobuild/reports/TADGS13.md` and its review).
- Low, from TADGS12a: `WIRE_NOTES` says that a page of 10,000 very long search terms may pass 8 MiB and then fails visibly (ask for fewer days). `idOfCampaign` stands in `src/figures.ts` and again privately in `src/objects/rows.ts`: keep one.
- `WIRE_NOTES` takes in the lines that the step reports ask for (search `autobuild/reports/TADGS*.md` for `WIRE_NOTES`).
- Google says a Data Manager 409 `ABORTED` may be tried again, but correction C9 makes it `conflict`: `WIRE_NOTES` says so.

## Done when

- `pnpm test packages/ads-wire-google/test/conformance.test.ts --reporter=default` passes and prints `KAD14 33 of 33 operations (100 %)`
- `src/index.ts` exports exactly the four values; `wire` satisfies `AdsWire` without a cast
- Seams between the steps are mended: one form of error codes, no helper twice, no unused export left in `src`
- The report has `Plan changes needed:` (steps TADGS15b to TADGS16b, or "none") and `For other tracks:` (what TADS, TADG2, TADH, TADI, TADC, TADM must know
  beyond the spec's list; for TADI whether both ways give a lead the same id)
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Attacks and generated hostile input beyond the list (TADGS15b); documents (TADGS16b).

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Read the diff of the whole package once from the eyes of TADS and TADG2. Break three things on purpose (a missing note, a wrong
account in a body, a throwing `parse`) and see that the conformance test fails; undo them. Compare the notes with the research document.
