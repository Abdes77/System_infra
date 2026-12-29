# TWS7S06 · Parts, second half: area, cta, faq, gallery, quotes, team

## Outcome

The other six parts of presentation, made exactly as the first six, and the three example sites finished: every part and every variant appears in at least one of them, so that speed and accessibility are measured on what customers will get.

## Read

- docs/HOWTO.md, section "Add a part to the sites"
- packages/site/src/parts/services/** and src/parts/text/** (the pattern), src/parts/index.ts, src/fields.ts, src/render/kit.tsx, src/examples/*.ts
- packages/site/test/parts/services.test.tsx

## Owns

- packages/site/src/parts/{area,cta,faq,gallery,quotes,team}/**, their lines in src/parts/index.ts and src/examples/samples.ts (by key), the sections of src/examples/*.ts, locales/*.json (added keys), test/parts/{area,cta,faq,gallery,quotes,team}.test.tsx, test/examples.test.ts

## Do not change

- packages/site/test/support/**, packages/site/test/parts/conformance.test.ts: the instruments that judge this step.
- The six parts of TWS7S05a and TWS7S05b and the kit, except for a defect that their own test then shows (say so in the report).

## Interfaces

All six: `feature: null`, `entitlement: null`, `script: null`, `data: []`. Names as in `services`: `text(n)` = `textField(n)`; `| null` = present, may be null.

| Part | Variants | Content |
| --- | --- | --- |
| `gallery` | `grid`, `strip` | `title text(120) \| null`, `pictures` 1 to 30 of `{ picture image, caption text(200) \| null }` |
| `team` | `cards`, `list` | `title text(120)`, `intro text(300) \| null`, `members` 1 to 30 of `{ name plain(80), role text(80) \| null, text text(400) \| null, picture \| null, phone \| null, email \| null }` |
| `quotes` | `cards`, `single` | `title text(120) \| null`, `quotes` 1 to 12 of `{ text text(600), who plain(80) \| null, source text(120) \| null }` |
| `faq` | `open`, `folded` | `title text(120)`, `items` 1 to 40 of `{ question text(200), answer markdown(1500) }` |
| `area` | `list`, `tags` | `title text(120)`, `intro text(400) \| null`, `places` 1 to 60 of `plain(80)`, `map address \| null` |
| `cta` | `band`, `box`, `plain` | `title text(120)`, `text text(300) \| null`, `action`, `second action \| null` |

- `gallery`: `figure` and `figcaption`; no enlarged view (it would need script). `strip` scrolls sideways by keyboard too: a focusable region with a name from the catalog.
- `quotes`: `blockquote` with `figcaption`. **No stars, no figures of rating, nowhere**: reviews appear only as quotes taken word for word from a fact (a decision of the design; EU law forbids invented reviews). `single` shows the first one large and the rest below.
- `faq`: `folded` is `<details><summary>`, works without script, and the question stays a heading; answers through the kit's `Markdown`.
- `area`: a map is a link from the catalog's label, `https:` only, as in `contact`. `team`: phone and e-mail as links; a person without a picture gets no placeholder face.
- `cta`: `band` uses `main` with `onMain`, `box` the `surface`. The action on `main` is the kit's `Action` for a coloured band (`onMain` as background, `main` as text), and its focus ring is `onMain` (TWS7S04 made both).
- Examples: add sections so that together the three sites hold all twelve parts and all variants, each site still like a real business (the restaurant shows area and gallery, the consultancy team and questions, …). At least one page has eight sections or more, and each site at least four pages. All texts in all languages of the site; the Arabic ones are real Arabic.
  Each section `quotes` names at least one fact id.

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
- Decisions: `- TWS7S06: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S06.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S06.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S06.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S06.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site` passes, the conformance test over all twelve parts included; each new part has its own test (null members, one and most items, long words, both directions)
- `test/examples.test.ts`: the examples hold every part and every variant of `PARTS`, `checkSite` accepts them, with the features and entitlements that the entries of `PARTS` themselves name (later parts have some), with no problem and without the notes `translation_missing`, `quotes_without_fact` and `front_page_missing`
- a test finds no star, `rating` or `aggregateRating` in any page of the examples
- `node tools/kpi/sites.mjs --only KWS2 --gate` exits 0: 0 violations over twelve parts, all variants, three designs, both directions
- the report has `Early reading:` with the lines of `node tools/kpi/sites/quick.mjs`; a page over 45 kB or a front page under 95 points or over 1.6 s is named with its likely cause (nothing is recorded or judged here)
- pictures of every new variant at 390 px in `en` and `ar` (into `.tmp/`, not committed) were looked at, and the report says what was corrected
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Any new variant, field or kit element not listed; JSON-LD (TWS7S07); script (TWS7S09).
