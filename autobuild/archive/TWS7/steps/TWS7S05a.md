# TWS7S05a · The pattern of a part: hero, text, services, contact

## Outcome

Four real parts, good enough that a craftsman would put his name on the page, and written so that the other eight and the parts of five other tracks can be made by copying them. "How a part is made" stands in `docs/HOWTO.md`.

## Read

- packages/site/src/{part,fields,text,css}.ts, src/render/{kit,page}.tsx, src/examples/{index,samples}.ts, locales/en.json
- packages/site/test/parts/conformance.test.ts, the header of tools/kpi/sites/kws2.mjs (what the parts are measured with)
- docs/HOWTO.md, lines 1 to 17 (its tone)

## Owns

- packages/site/src/parts/{contact,hero,services,text}/** (`index.tsx`, `style.ts`, `sample.ts`), src/parts/index.ts, their lines in src/examples/samples.ts, first sections of src/examples/*.ts, locales/*.json, test/parts/{contact,hero,services,text}.test.tsx
- docs/HOWTO.md: one new section at the end (named in the spec's step table)
- packages/site/test/support/** and the conformance test only when an instrument is wrong about honest work, with a new case that shows it and a line in the report; never to let something pass

## Interfaces

All four: `feature: null`, `entitlement: null`, `script: null`, `data: []`. `| null` means the member is there and may be null. Fields only from `fields.ts` (`text(n)` = `textField(n)` and so on).

| Part | Variants | Content |
| --- | --- | --- |
| `hero` | `plain`, `split`, `panel` | `title text(120)`, `intro text(300) \| null`, `action \| null`, `second action \| null`, `picture image \| null` |
| `text` | `plain`, `picture`, `highlight` | `title text(120) \| null`, `body markdown(5000)`, `picture \| null` |
| `services` | `cards`, `list`, `prices` | `title text(120)`, `intro text(300) \| null`, `items` 1 to 24 of `{ name text(80), text text(400) \| null, price text(60) \| null, picture \| null, to address \| null }` |
| `contact` | `simple`, `cards` | `title text(120)`, `intro text(300) \| null`, `address plain(300) \| null`, `phone \| null`, `email \| null`, `map address \| null` |

- A variant that shows a picture falls back to a layout without one when it is null. No text lies on a picture: `panel` puts the text on a plain surface beside it or over its edge. `hero` uses `input.heading` for its title.
- `contact`: phone and e-mail are `tel:` and `mailto:` links; `address` in an `<address>`; a map is a **link** with a label from the catalog, never embedded, and only `https:` (else it is not shown). TWS7S05b adds the newer values of `profile.current` to it.
- `css` of a part: only classes under `.part-<key>`, variables and the allowed colour pairs. All style sheets together stay under 40 kB before gzip when all twelve parts are there: four parts take about a third of it.
- Look: calm, generous spacing, one clear action above the fold on a phone, no decoration that carries no meaning. The example texts read like a real business of its trade, no filler. All texts in all languages of the site.
- The examples get sections of these four parts on their front page and one more page; each variant appears in at least one example. `checkSite` still refuses them for `legal_page_missing` and `privacy_missing` alone, which `test/check/examples.test.ts` expects until TWS7S05b.

`docs/HOWTO.md`, section `## Add a part to the sites`: the folder and its three files; the line in `parts/index.ts` and in `samples.ts`; fields only from `fields.ts` and why; the optional `css`; `script` (a module of TWS7S09, in `client.ts`); `base.own` for a form; feature key and entitlement; what the conformance test proves and that it is not changed for a part; `node tools/kpi/sites.mjs --only KWS2 --gate`; adding every variant to an example site.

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
- Decisions: `- TWS7S05a: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S05a.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S05a.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S05a.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S05a.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site` passes, the conformance test over the four parts included; each part has its own test (null members, fallback without a picture, longest texts, both directions)
- `node tools/kpi/sites.mjs --only KWS2 --gate` exits 0: 0 violations over the four parts, all variants, three designs, both directions
- pictures of the three front pages at 390 and 1,280 px and of every variant in `ar` (taken with the server of `sites/lib.mjs` into `.tmp/`, not committed) were looked at, and the report says what was corrected after looking
- the section in `docs/HOWTO.md` is enough to make a fifth part: every name in it exists
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- `hours`, `legal`, `profile.current` (TWS7S05b); the other six parts (TWS7S06); JSON-LD (TWS7S07).
