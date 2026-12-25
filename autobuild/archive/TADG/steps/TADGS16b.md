# TADGS16b · Documents describe the wire package as built

## Outcome

The shared documents say what this track built, from the code as it is and the readings of TADGS16a, so that TADG2, TADS, TADH, TADI, TADC and TADM can rely on them,
the next person can raise Google's version, and the owner sees what is left to do. Lines are only added.

## Read

- autobuild/SPEC.md: Q41.627, "Decisions taken by default", "What other tracks must agree with"
- packages/ads-wire-google/src/index.ts, src/notes.ts, and the export lines of the other files; docs/research/advertising-wire-google.md
- autobuild/reports/TADGS16a.md whole; autobuild/reports/TADGS15a.md (`For other tracks:`), TADGS15b.md (`Findings`)
- docs/ARCHITECTURE.md: section 2 (the code block and the bullets of `packages/stock` and `packages/ledger`), section 6h (the style)
- docs/HOWTO.md: its last section (the style); docs/BUILD_REPORT.md: the section `## Final build, track T17P` (the shape)
- docs/HUMAN_TODO.md: the section `## Advertising (part 41): applications with the platforms`

## Owns

- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/DECISIONS.md, docs/HUMAN_TODO.md: added lines only;
  docs/research/advertising-wire-google.md: corrections found while building

## Interfaces

- **ARCHITECTURE, section 2:** in the code block `ads-wire-google -> (none)`; one bullet beside `packages/ledger`: imports no workspace package, only `@noble/hashes` and
  `libphonenumber-js`; opens no connection; no package imports it yet (TADG2 is the first).
- **ARCHITECTURE, a new section** `## 6<next free letter>. Google Ads wire (track TADG)` right before `## 7. Permissions`: one paragraph on what a wire is and why (every call leaves
  through the gate), then short bullets: request frame and `accountOf`; ids; refusals; errors; the operations and what is not possible; side operations; fixtures and conformance.
- **HOWTO, at the end** `## Raise the Google Ads API version`: read Google's release notes; download the two definition documents; run `test/extract-fields.mjs`; change `API_VERSION`,
  `apiVersion`, `apiVersionSunset`; run `pnpm test packages/ads-wire-google` (unknown names show what changed); read the pages of the changed operations again and set `read` in the fixtures;
  run the live check when it exists. Name `src/wire.ts` as the file that is never changed here.
- **HUMAN_TODO, a section at the end** `## Google Ads wire (track TADG)`, in plain words for a reader who is no developer:
  - `**TADG-1**` once TADG2 has built it and Google has approved the project: run `node tools/ads/live-google.mjs` (makes a paused campaign, reads it back, removes it, spends nothing), and check
    the shapes that could not be confirmed (list them from section 7 of the research document).
  - `**TADG-2**` Google's version `v26` ends in November 2027; raise the version before (`docs/HOWTO.md`).
  - `**TADG-3**` in each account that uses lead forms or results, accept Google's terms for lead forms and for customer data once, by hand.
- **DECISIONS**, under `## Final build, track TADG`: one `- TADGS16b:` line for each choice of the spec's "Decisions taken by default" that others meet (campaign ids, `createAssetGroup`,
  `localServices` refused, the measured number of results per request with its test, cap and closing refused, empty first page, up to 8 MiB, no language on search, a refusal costs a read), and one: names from Google's definition
  document are facts, no row in THIRD_PARTY.md.
- **BUILD_REPORT, at the end** `## Final build, track TADG`: what was built, steps, commands with results, KPI table with target, reading, verdict (KAD14, plain personal data 0, K6; K1 and K2 not run
  and why), what is not verified (nothing was sent to Google; the unconfirmed shapes), what other tracks must know.

## How to prove it

- `pg_ctlcluster 16 main start`, then the plan checks of the documents, `node tools/verify.mjs --only lint` and `node tools/verify.mjs --only check`.
- No full `pnpm verify`: this step changes documents only.

## From earlier reviews

- From TADGS15b and its review: `TADG-1` also names, as points for the live check, whether Google gives negative conversion values (one makes a page of `readFigures` unreadable) and whether `listLeads` can hold a lead whose form belongs to another account (it makes the page unreadable). `docs/BUILD_REPORT.md` names the open low points of both reports.
- From TADGS15a: in `docs/HOWTO.md`, `apiVersion` is `API_VERSION` of `packages/ads-wire-google/src/request.ts`; only `API_VERSION` there and `apiVersionSunset` in `src/index.ts` are changed, and with them the `/v26/` addresses in `test/fields.ts` and in the fixtures.
- `TADG-1` in `docs/HUMAN_TODO.md` also names OP3: whether Google accepts the second operation of `setBudget`. The research document and the brief of TADGS10 disagree on what to send if it does not (see `autobuild/reports/TADGS10.review.md`): name both readings, so that TADG2 decides with the live answer.

## Done when

- Every section above stands, once, with names that exist in the code (`git grep` each)
- `git diff --numstat` shows no removed line in the five shared documents
- `node tools/checks/findings.mjs --report` passes
- `--only lint` and `--only check` exit 0

## Out of scope

Code, tests, readings; `autobuild/FABLE_OWED.md` (its lines stand already); documents of other tracks.

## For the reviewer

Do not run the full `pnpm verify`. After a change run `pnpm test packages/ads-wire-google` and `node tools/verify.mjs --only typecheck`,
`--only lint` and `--only check`; the next builder's verify covers it.
Check every statement against the code: names, limits, codes, counts, readings of autobuild/reports/TADGS16a.md. A sentence that promises
more than the package does (a cap "in force", a result "counted", an account "closed") is a finding. Added lines only.
