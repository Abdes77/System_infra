# TWS7S10 · Measuring: speed and weight, and 10,000 hostile documents

## Outcome

The track's three KPIs are read by one command from what customers get, and met. KWS1: the example sites are fast on a simulated phone. KWS3: 10,000 hostile documents cause no exception and leave nothing in a page that is more than text, also in the eyes of a real browser. KWS2 runs again over
the finished parts with the real script. A miss is repaired by its cause in `packages/site`, never by a softer reading.

## Read

- tools/kpi/sites.mjs, tools/kpi/sites/{lib,kws2,quick}.mjs, tools/kpi/test/sites.test.ts, tools/build/site-script.mjs (its exports)
- packages/site/test/support/{hostile,read-page}.ts, test/hostile.test.ts, src/examples/index.ts, src/render/page.tsx, src/css.ts
- the lines `Early reading:` of autobuild/reports/TWS7S05b.md and TWS7S06.md

## Owns

- tools/kpi/sites/kws1.mjs, kws3.mjs, additions to tools/kpi/sites/lib.mjs, kws2.mjs and tools/kpi/test/sites.test.ts; what the command writes (autobuild/kpi.json, docs/KPI_LOG.md)
- packages/site/src/** only to repair a miss, with a test of the cause
- packages/site/test/support/** only when an instrument is wrong about honest work, with a case that shows it
- Outside the list: `htmlparser2` (`catalog:`) in the root `devDependencies` if the reader needs it from `tools/`; `pnpm-lock.yaml`

## Interfaces

- `lighthouse` 13.9.1 and the run against Chromium are there since TWS7S12b (`sites/lib.mjs`, `quick.mjs`): use those functions, do not write them again.
- **KWS1**: for each example site, in its default language, the front page and the heaviest other page; the server of `sites/lib.mjs` with the design's headers and gzip, the real style sheet, fonts and script. Lighthouse's default simulated phone, only the category performance, five runs a page, the median counts. Reading: the worst page.
  Targets, all three: performance at least 95; largest content at most 1,800 ms; HTML, style sheet and script of **every** page of the three sites at most 60,000 bytes gzip together, the script at most 15,000. Value `{ score, lcpMs, bytes, scriptBytes }`; the detail names the page of each worst value, and the weight of its first picture.
  The pictures must weigh what photographs do, or the reading flatters: at 960 px between 60 and 150 kB, at 480 px between 20 and 60 kB; a test holds that, and the detail says it. A run with `runtimeError` or without a largest content is no reading: the command fails.
  If a target is missed, the levers in this order: the `sizes` of the first picture (a phone of 412 px at 1.75 takes the 960 px file), its `fetchpriority` and preload, the weight of CSS and HTML, the font (which text is painted before it comes), the quality of the pictures within the stated weights. Not a lever: style sheets inside the page (the headers forbid them), pictures under
  the stated weights, fewer runs, another simulated phone.
- **KWS3**: 10,000 documents from a fixed start over all of `PARTS`: 8,000 of `hostileSite`, 2,000 of `brokenSite`. Each goes through `checkSite`; hostile ones must be accepted (a refusal is a failure of the reading, else it would measure nothing). **Every** document that has a page is then rendered, refused ones too, because the renderer does not
  trust the check, in a random page and language, with random `data` that is hostile as well, and read with `intrusions` (with its twin and its `data`). `siteCss` of each design is read for anything outside its closed form. Value `{ documents, exceptions, intrusions }`, target 10,000, 0, 0; the detail gives per part how often it was rendered, and none may be under 200. At most 8 minutes, in slices so
  that memory stays flat.
  KWS3 also counts `style` attributes in every page, ours included, and the target is 0 (the design after its second review: `style-src 'self'` drops them silently). Its value and its detail name that count as a number of its own, `styleAttributes`, apart from the intrusions; the gate fails above 0, and the unit test of made-up results judges one `style` attribute as a miss.
- Then 200 of the pages in Chromium, under the design's headers: the elements, attribute names and addresses the browser built are compared with what `htmlparser2` read (two parsers can disagree, and the visitor has the browser's); no dialog, no message of the content policy, no request to an address the page's `base` did not give out. Any difference counts as an intrusion. At its start the command plants one intrusion in a page of its own and fails if either parser misses it.
- **KWS2**: now with the real script from `buildSiteScripts`; the detail shows 12 parts and the count of variants; look at what axe calls `incomplete` for contrast and settle each kind in the report.
- `node tools/kpi/sites.mjs --gate` runs all three in turn, ends every server and browser also on SIGINT and after an error, and prints one line a KPI.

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
- Decisions: `- TWS7S10: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S10.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S10.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S10.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S10.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `node tools/kpi/sites.mjs --only KWS1 --gate`, `--only KWS2 --gate` and `--only KWS3 --gate` each exit 0; the readings are in `autobuild/kpi.json`, and `docs/KPI_LOG.md` has a row for each
- the gate can fail: `pnpm test tools/kpi/test/sites.test.ts` judges made-up results (a score of 94, 1,801 ms, 60,001 bytes, one intrusion, one exception, a hostile document refused, a part never rendered) as misses; a planted intrusion is found by the reader, and the comparison of two trees finds a difference in made-up trees (no Vitest test may start a browser: `tools/test/verify-no-browser.test.ts`)
- two runs of KWS3 give the same counts (fixed start)
- every repair in `packages/site` has a test of its cause, and the report lists the readings before and after
- `pnpm test packages/site` and `pnpm install --frozen-lockfile` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line; `ps` shows no Chromium left

## Out of scope

- The KPIs of other tracks (KWS4 on); K1 and K2 (TWS7S13a); a KPI suite in `tools/accept/suites.json` (its time budget is shared: the chain session decides).
