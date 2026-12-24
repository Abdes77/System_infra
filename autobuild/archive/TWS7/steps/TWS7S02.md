# TWS7S02 · Colours by arithmetic

## Outcome

One or two colours of a business become a full set of site colours in which every text can be read, by arithmetic alone. A model never chooses
readable colours; this function does. Whatever the seed is, the check of the next step accepts the result.

## Read

- packages/site/src/doc.ts (`SITE_COLOR_ROLES`, `SiteColors`), packages/site/src/examples/*.ts
- packages/builder/src/theme-editor/model.ts, lines 78 to 101 (the WCAG formula as the repository has it; `@erp/site` may not import the builder)

## Owns

- packages/site/src/colors.ts, packages/site/test/colors.test.ts, the exports in packages/site/src/index.ts, the `design.colors` of packages/site/src/examples/*.ts

## Interfaces

```ts
export function designFrom(seed: { main: string | null; accent: string | null; dark: boolean }): SiteColors;
export function contrast(a: string, b: string): number;      // WCAG 2: 1 to 21, not rounded
export const SITE_COLOR_PAIRS: readonly { front: SiteColorRole; back: SiteColorRole; min: 4.5 | 3 }[];
export function weakPairs(colors: SiteColors): readonly { front: SiteColorRole; back: SiteColorRole; ratio: number; min: number }[];
```

- `SITE_COLOR_PAIRS`, the only combinations a page ever uses (parts may use no other):
  4.5 for `text`, `muted`, `link` on `page` and on `surface`, `onMain` on `main`, `onAccent` on `accent`; 3 for `line` and `focus` on `page` and on `surface` (borders of controls, focus rings).
  A pair counts in both directions (`main` as text on `onMain` is the button on a coloured band). On `main` and `accent` as background the focus ring uses `onMain` and `onAccent`, never `focus`, so that no new pair is needed.
  `main` on `page` is not in the list: a button is recognised by its label, which has 4.5 (WCAG 1.4.11), so a pale brand colour may stay as it is.
- `contrast` takes `#rrggbb` (either case) and uses the published sRGB and luminance formulas; for anything else it returns 1, never an exception or `NaN`: an unreadable value counts as no contrast.
- `designFrom`: `main` and `accent` are foreign data (read from old websites). Accepted: `#rgb`, `#rrggbb`, `#rrggbbaa` in either case (the last pair dropped), trimmed; everything else counts as `null`, without an exception.
  No `main`: a neutral blue; no `accent`: from `main` by turning the hue. The brand colour itself stays exactly as given in `main`, the accent likewise.
  `onMain` and `onAccent` are pure white or pure black, whichever has more contrast (always at least 4.58, since the square root of 21 is 4.58; near-black would not guarantee it).
  `page`, `surface`, `text`, `muted`, `line` are greys with a touch of the hue, light or dark by `dark`. `link` and `focus` keep the hue of `main` and move in lightness, by halving the interval, until every pair they are in holds.
- Judge a pair after rounding to eight bits a channel, never before. Results are `#rrggbb` in lower case, and the same seed gives the same set.
- The three examples get the frozen output of `designFrom` as plain values, one of them dark, and a test that recomputes them.

No package is taken: the formula is twenty lines, and `apca-w3` has a licence that is not allowed.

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
- Decisions: `- TWS7S02: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S02.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S02.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S02.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S02.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site/test/colors.test.ts` passes: `contrast` of `#000000`/`#ffffff` = 21, of `#767676`/`#ffffff` = 4.54 (two digits), symmetric, 1 for equal colours, 1 for hostile strings (`red;}`, `url(x)`, `''`, 1 MB of `#`)
- 10,000 seeds from a fixed pseudo-random start, light and dark, with one, two or no colours: `weakPairs` is empty for every one, and every set passes the schema of `SiteColors`
- the corners by hand: black, white, mid grey, `#ffff00`, `#0000ff`, `#777777`, `#767676`, equal main and accent, each light and dark
- hostile seeds (`javascript:`, `#12`, `#gggggg`, `null`, a number, an object, `__proto__`) give the same set as `null`
- `main` of the result equals the seed for every valid seed
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- The style sheet (TWS7S04) and refusing a document (TWS7S03).
