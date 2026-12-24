# TWS7S12b · The KPI command, the local server, the showcase and the accessibility reading

## Outcome

`node tools/kpi/sites.mjs` exists and reads KWS2 (axe) over every part, variant, design and direction; a second small command gives an early, ungated reading of speed and weight. Both come before the first part, so that a part that fails is seen in its own step and not at the end.

## Read

- packages/site/src/index.ts, src/colors.ts, src/examples/{index,samples}.ts, src/render/page.tsx, packages/site/tsconfig.json
- tools/kpi/lib.mjs, `logRow` in tools/kpi/k3.mjs, tools/kpi/test/fleet.test.ts lines 1 to 40, e2e/a11y/scan.ts, tools/test/verify-no-browser.test.ts lines 1 to 45
- pnpm-workspace.yaml (the catalog), tools/checks/pins.mjs lines 10 to 40, package.json (`devDependencies`)

## Owns

- tools/kpi/sites.mjs, tools/kpi/sites/{lib,kws2,quick}.mjs, tools/kpi/test/sites.test.ts, packages/site/src/examples/showcase.ts and its export, test/showcase.test.ts
- Outside the track's list, because every version lives there: `lighthouse` in the catalog, in `tools/checks/pins.mjs` (with its reason) and in the root `devDependencies`; `pnpm-lock.yaml`

## Interfaces

**The command**: `node tools/kpi/sites.mjs [--only KWS2[,KWS3]] [--gate]` loads `tools/kpi/sites/kws<n>.mjs` by the numbers asked for (all without `--only`; an unknown one ends with exit 1). Contract of such a file, written at the top of `sites.mjs` because other tracks add theirs without this step:
`export const kpi = { id, target }` and `export async function measure({ argv, root }): Promise<{ value, pass, detail, reading }>`. The command writes `autobuild/kpi.json` (`record` of `lib.mjs`, with the target) and a row of `docs/KPI_LOG.md` (step from `KWS_STEP`, default the running step), and with `--gate` exits 1 on a miss.
TypeScript is loaded with `tsImport(file, { parentURL: import.meta.url, tsconfig: 'packages/site/tsconfig.json' })` from `tsx/esm/api` (tried: without the `tsconfig` JSX fails with "React is not defined").

**`sites/lib.mjs`**: a file server on `127.0.0.1` with the headers of the design (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`, `nosniff`), gzip for text, the style sheet, the fonts of `SITE_FONTS` beside it, and pictures drawn once in
Chromium (seeded noise and shapes on a canvas, WebP, no foreign picture; weights like photographs: 60 to 150 kB at 960 px, 20 to 60 kB at 480 px); it makes a `SiteBase` and answers any picture width with the nearest file. Start and stop of Chromium (`/opt/pw-browsers/chromium`, from `@playwright/test`; never `playwright install`). The script is served empty until TWS7S09.

**Showcase**: `SHOWCASE_DESIGNS` (three, by `designFrom`: light and small radius with `bar`; dark, large radius, `manrope`, `center`; yellow, no radius, `alexandria`) and `showcaseSite(design, language)`: one page per part with every variant of every sample. A page with nothing but the frame is always there.

**KWS2**: axe (`@axe-core/playwright` 4.14.1, MPL-2.0, development only, installed), all rules, every impact, over every page of `showcaseSite` for the three designs in `en` and `ar`, and every page of the examples, at 390 and 1,280 px, at 390 also with the menu open. Value: violations; target 0; the detail gives pages, parts, variants, the count of `incomplete` and the seconds it took.
It fails, never passes, when `PARTS` is empty (then it records nothing) or a part or variant was not visited. **Three pages at a time in one browser; at most 4 minutes for twelve parts**: it runs in six steps, several times each. `--frame` measures only the frame, records nothing, and exits 1 on a violation: that is what this step can prove.

**Early reading**: `node tools/kpi/sites/quick.mjs` prints, for every page of the examples, the gzip weight of HTML and style sheet (and the script, once there is one), and for each front page one Lighthouse run: score, largest content, weight of its first picture. It is no KPI: it records nothing, judges nothing and exits 1 only when it could not measure. TWS7S05b and TWS7S06 put its lines in
their reports, so that a miss of KWS1 (at least 95; 1.8 s; 60 kB) is seen while parts are being made. TWS7S10 builds KWS1 on the same functions.
`lighthouse` 13.9.1 (Apache-2.0, for measuring only). Checked on 23 December 2026 with everything it brings: MIT, ISC, BSD, Apache-2.0, `axe-core` 4.14.1 (MPL-2.0) and `graceful-fs` (BlueOak-1.0.0), both allowed for development; no install script. Never a dependency of an app or package. Tried here: against that Chromium with `chrome-launcher` (which it brings),
`--headless=new --no-sandbox`, category performance only, about 3 s a run.

Vitest starts no browser (a test holds that): what needs one is proven by the commands, the pure halves by tests.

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
- Decisions: `- TWS7S12b: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S12b.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S12b.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S12b.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S12b.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `node tools/kpi/sites.mjs --only KWS2 --frame` exits 0, and `node tools/kpi/sites.mjs --only KWS2 --gate` exits 1 with the reason "no part" and leaves `autobuild/kpi.json` and `docs/KPI_LOG.md` as they were
- `node tools/kpi/sites/quick.mjs` prints a line for each page of the three examples (their frames, for now) and a score for each front page
- `pnpm test tools/kpi/test/sites.test.ts` passes: choosing files, an unknown id, gate and verdict, the judge of KWS2 on made-up axe results (a violation of the lowest impact, a variant not visited, no part)
- `showcaseSite` with the test parts of `packages/site/test/support` holds every variant of every sample, in three designs that differ
- `pnpm install --frozen-lockfile` exits 0, and `node tools/verify.mjs --only check` accepts the version and the licences of `lighthouse`
- `node tools/verify.mjs --only typecheck` and `--only lint` exit 0; the report has the `Verify:` line; no server or browser is left running, also after an error and SIGINT

## Out of scope

- KWS1 and KWS3 (TWS7S10); the generator and the reader (TWS7S12a); any real part.
