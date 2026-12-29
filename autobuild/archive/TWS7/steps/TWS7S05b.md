# TWS7S05b · Opening hours, legal details, privacy text, newer values; the examples valid

## Outcome

The two parts that say something binding: when the business is open, and who it is and what happens with a visitor's data. Values the tenant changed after the page was approved can replace those in the document. After this step `checkSite` accepts the three example sites, which are the fixtures of all tracks.

## Read

- docs/HOWTO.md, section "Add a part to the sites"; packages/site/src/parts/contact/** and test/parts/contact.test.tsx (the pattern)
- packages/site/src/{part,fields,text}.ts, src/render/kit.tsx, src/examples/*.ts, locales/en.json, test/check/examples.test.ts

## Owns

- packages/site/src/parts/{hours,legal}/**, src/parts/{index,profile}.ts, `data` and the newer values in src/parts/contact/index.tsx, their lines in src/examples/samples.ts, src/examples/*.ts, locales/*.json, test/parts/{hours,legal,contact}.test.tsx
- packages/site/test/check/examples.test.ts: its expectation changes from the two missing legal pages to "accepted, no problem" (planned in TWS7S03, no loosening)
- docs/HOWTO.md: in the section of TWS7S05a one paragraph on `data` and reading it with `safeParse`

## Do not change

- packages/site/test/support/**, packages/site/test/parts/conformance.test.ts.

## Interfaces

Both parts: `feature: null`, `entitlement: null`, `script: null`.

| Part | Variants | Content |
| --- | --- | --- |
| `hours` | `table`, `compact` | `title text(120)`, `days` exactly 7 (Monday first), each 0 to 3 of `{ from time, to time }`, `note text(300) \| null` |
| `legal` | `imprint`, `privacy`, `full` | `title text(120) \| null`, `extra markdown(5000) \| null` |

- `hours`: a table with row headings, "closed" and the names of the days from the catalog (not from `Intl`: it depends on the machine), times in `<time>`; `compact` joins days with equal hours. No clock: nothing says "open now". Periods of a day must run forwards and not overlap (`24:00` only as an end): **the part's schema judges that, by a refinement**.
- `src/parts/profile.ts`: schema and type `ProfileCurrent` = `{ hours?: days; phone?; email?; address? }`. `hours` and `contact` get `data: ['profile.current']`. The value comes from the tenant and is foreign: read it with `safeParse`; when it does not fit, the document stands. A newer value replaces a member the document shows; a member that is null in the document stays
  hidden. Without data the document is shown.
- `legal` shows `input.site.legal`: `imprint` the details (company, address, e-mail, phone, register, VAT number, supervisory authority; empty ones left out) as a description list; `privacy` the base privacy text; `full` both, each under its own heading; then `extra`.
- **The privacy text** is in the catalog in `en`, `sv` and `ar`, filled from `SiteLegal`, in short plain paragraphs, and says only what this track's page guarantees: who is responsible; that opening a page sends its address, the time and the visitor's IP address to the server, which needs them to deliver and protect the page (legitimate interest, GDPR article 6(1)(f)), with a hosting company
  working on the business's behalf; that the page loads nothing from other companies; what happens with an e-mail or a call; the rights of articles 15 to 21; the complaint to a data-protection authority. No period that nobody has set, no promise about later features. `supervisor` is the authority of the trade, not of data protection: do not mix them.
  Paragraphs of later tracks (forms, consent, shop) come through one list in `parts/legal/topics.ts`, `{ key, when(input) }`, which holds only `base` now. That a lawyer reads the text is already in `docs/HUMAN_TODO.md` (12.TWS3-1): add nothing there.
- The examples: each has `legal` with `full`, or `imprint` and `privacy` on two pages; both parts and all their variants appear in at least one; opening hours that fit the trade. All texts in all languages of the site.

## Rules of this track

- `packages/site/src` is pure: no database, network, clock (`Date.now`, `new Date`), randomness, `process` or `node:` module. The one
  exception is browser code, which has exactly these places: `src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and `src/parts/chat/browser/**`. Never, not even there, `dangerouslySetInnerHTML`, `innerHTML`, a `style` attribute, an `on…=` attribute, `eval`,
  `new Function` or `import()`: the pages are served under `script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'`.
  The check `no-eval` reads tests too, as plain text: write such strings in tests in pieces (`'ev' + 'al('`).
- **The writer of a document is an attacker.** The check (`checkSite`) and the renderer each hold alone; neither trusts the other. Look a
  value up by a key from the data only in a `Map` or after `Object.hasOwn`. Every regular expression runs in linear time on hostile input.
- Builder rule 16 (no new UI before the mock-ups) does not hold this track back: the public pages are the product itself and are built (design of part 45, section 16). It adds no screen of the app and no browser test in `e2e/`.
- Existing code first (builder rule 14): the packages a brief names were looked up, with their licences; take no other. Nothing is copied from another project; if a file ever is, it gets its row in `THIRD_PARTY.md`.
- Text for people comes from `packages/site/locales/*.json`, never from code. Logical directions only (`start`, `end`, `inline`, `block`). Colours only as
  the site's CSS variables. `export *` is not used; `src/index.ts` exports by name.
- Do not create a folder `test/contract` (it would be frozen). Files other tracks also edit get one line, in the order of the key; name each in the report.
- No check, test or limit is weakened. The two narrow changes to checks that this track makes (`no-crm-code` in TWS7S01, `egress-only` in TWS7S09) are described there word for word; nothing beyond them.
- Decisions: `- TWS7S05b: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S05b.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S05b.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S05b.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S05b.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site` passes, the conformance test over six parts included
- `checkSite` accepts the three examples with no problem, and `translation_missing` is not among the notes
- `hours`: closed days, three periods, `24:00`, an overlap and a backward period refused, joined days over the end of the week; `contact` and `hours` with newer, partly newer, foreign and broken data
- the legal details and the privacy text hold with hostile legal texts (`{companyName}`, `$&`, `<b>`): shown once, as text; empty members leave no empty line; a test compares the paragraphs of the three languages (same keys, same placeholders)
- `node tools/kpi/sites.mjs --only KWS2 --gate` exits 0 over the six parts
- the report has `Early reading:` with the lines of `node tools/kpi/sites/quick.mjs` (weights of all pages, score and largest content of the front pages) and one sentence on what would endanger 95 points, 1.8 s or 60 kB; pictures of the new variants were looked at (390 px, `en` and `ar`)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- The other six parts (TWS7S06), JSON-LD (TWS7S07), the loader that brings newer values (TWS1, TWS4).
