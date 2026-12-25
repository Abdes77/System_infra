# TWS7S01 · The package `@erp/site`: the document, its limits, the contract of a part

## Outcome

A website of a tenant is one JSON document. A new pure package `packages/site` (`@erp/site`) holds its types and strict schemas, the contract of
a "part" (hero, text, …: code of ours that a document can only name), the closed set of field builders from which parts make their schemas, and
the skeleton of three example sites. Later steps add the check, the renderer and the parts. No app imports it yet; tracks that run beside
this one rely on the names and signatures below, so they are exact.

## Read

- packages/ledger/package.json, packages/knowledge/tsconfig.json, packages/ledger/test/imports.test.ts (the shape to copy)
- packages/config/src/design/grammar.ts, schema.ts (the closed value checks); packages/i18n/src/text.ts (`dirOf`)
- packages/blocks/src/blocks/text/markdown.ts, packages/blocks/package.json, packages/i18n/package.json
- .dependency-cruiser.cjs (lines 1 to 260), tools/checks/layout.mjs, tools/checks/literal-text.mjs (lines 1 to 35), tools/checks/logical-css.mjs, and
  one fixture of each of the last two in tools/checks/fixtures; tools/checks/no-crm-code.mjs (whole, 35 lines) and its fixtures

## Owns

- packages/site/** (new): `package.json`, `tsconfig.json`, `client-packages.json` (the one table of packages browser code may import, read by this step's import test and by the check of TWS7S09:
  `[{ "path": "src/client/ticket.ts", "package": "altcha-lib" }, { "path": "src/parts/chat/browser", "package": "@erp/inbox-widget-client" }]`: a path is a prefix; tracks TWS18 and TWS17 bring those files and packages), `src/{index,doc,limits,fields,part}.ts`, `src/parts/index.ts`, `src/examples/*.ts`, `test/**`
- Outside the track's own list, because a new package cannot exist without them (one line each):
  - `tools/checks/layout.mjs`: `'site'`; `pnpm-lock.yaml` by `pnpm install`
  - `.dependency-cruiser.cjs`: `'packages/site'` in `folders`, in `serverOnly` (it renders on the server; the app's bundle must not grow by it), and in `allowed`:
    `[T('blocks', { subs: ['blocks/text/markdown'] }), T('config', { subs: ['design'] }), T('i18n', { subs: ['text'] }), T('workflow', { subs: ['canonical'] })]`;
    `T('site')` for `packages/server` (track TWS1 imports it)
  - `packages/blocks/package.json`: export `"./blocks/text/markdown": "./src/blocks/text/markdown.ts"`; `packages/i18n/package.json`: export `"./text": "./src/text.ts"`
  - `packages/blocks/src/blocks/text/markdown.ts`: `parseInline` and `parseMarkdown` take an optional second argument `follow: (href: string) => boolean = isSafeHref`, passed
    down every recursion, so that a site can allow `tel:` and page keys and see every address. Without it nothing changes. New `packages/blocks/test/text/markdown.test.ts` proves both.
  - `tools/checks/literal-text.mjs` (scope also `packages/site/src`) and `tools/checks/logical-css.mjs` (CSS rules also for `packages/site/src/`, like `packages/print/src/`), with
    a new failing fixture each under `tools/checks/fixtures/`. This makes both checks stricter, never looser.
  - `tools/checks/no-crm-code.mjs`: it refuses the words deal, contact, company and companies in every `packages/*/src`. On a public web page they are plain words ("Contact us"), and the spec fixes the part key `contact`. So: only for files under `packages/site/src/`, only the exact words
    `contact`, `company` and `companies` (as identifier or in a string, any case) are allowed; `deal` stays refused there, and nothing changes for any other package. The precedent is `cac:Contact` for `packages/einvoice/src`. Say it in the check's header comment. Two fixtures that still fail, each with its `expect.txt`:
    `no-crm-code/site-deal` (`deal` under `packages/site/src`) and `no-crm-code/site-words-elsewhere` (`contact` under `packages/blocks/src`). A line in `docs/DECISIONS.md`.
    **For the reviewer:** judge this exemption by itself: does it let in anything but those three words in that one folder? Say so in the review report under `Exemption in no-crm-code:`.

## Do not change

- Existing tests, `vitest.config.ts` (the tests land in the project `browser`; pure ones start with `// @vitest-environment node`), frozen contracts.

## Interfaces

`package.json` as `@erp/ledger`, `"sideEffects": false`, exports `.` and `./examples` (`./src/examples/index.ts`, never re-exported by `.`); dependencies `@erp/blocks`, `@erp/config`,
`@erp/i18n`, `@erp/workflow` (`workspace:*`), `react`, `react-dom`, `zod`; dev: `@types/react`, `@types/react-dom`, `htmlparser2`, `typescript`, `vitest` (all `catalog:`, all MIT or
Apache-2.0, already installed).

`src/doc.ts`, word for word:

```ts
export type Text = Readonly<Record<string, string>>;            // language -> text
export interface SiteDoc {
  format: 1; name: string; languages: readonly string[];         // the first is the default
  design: SiteDesign; legal: SiteLegal;
  nav: readonly string[]; footer: readonly string[]; pages: readonly SitePage[];
}
export interface SitePage { key: string; path: string; title: Text; description: Text; noindex: boolean; sections: readonly SiteSection[] }
export interface SiteSection { id: string; part: string; variant: string; content: unknown; facts: readonly string[] }
export interface SiteLegal { companyName: string; address: string; email: string; phone: string | null; registerName: string | null; registerNumber: string | null; vatNumber: string | null; supervisor: string | null }
export interface SiteDesign { colors: SiteColors; radius: 'none' | 'small' | 'large'; font: 'system' | 'manrope' | 'alexandria'; density: 'airy' | 'normal'; header: 'bar' | 'center' }
```

- The spec leaves `SiteColors` open. Settled: `SITE_COLOR_ROLES = ['page','surface','text','muted','line','main','onMain','accent','onAccent','link','focus'] as const`, `SiteColors = Readonly<Record<SiteColorRole, string>>`,
  each value `isDesignColor(v)` of `@erp/config/design/schema` **and** `^#[0-9a-f]{6}$` (no transparency: contrast must be computable).
- `siteDocSchema: z.ZodType<SiteDoc>`, strict at every level. `src/limits.ts`, `SITE_LIMITS`: 1 to 40 pages, 30 sections a page, 1 to 5 languages (no doubles), 12 entries in `nav` and in `footer`,
  400,000 bytes of JSON as UTF-8 (measured by the check), 50 facts a section; site name 120, page title 120, description 320, address 300, other legal texts 200.
- Patterns: page key, part and variant `^[a-z][a-z0-9-]{0,39}$`; section id, picture id and fact id `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`; language `^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|[0-9]{3}))?$`; `path` is any string of at most
  200 characters here (the check judges it). Legal texts may be empty strings (the check judges that); a filled e-mail must look like one.
- Every string refuses control characters except tab, line feed and carriage return, lone surrogates, U+FFFE, U+FFFF and the direction overrides U+202A to U+202E and U+2066 to U+2069 (message `bad_text`).
  A `Text` has only language codes as keys, never `__proto__`; whether they are languages of the site is judged by the check.

`src/fields.ts`: the only strings a part's schema may hold. Each builder registers its schema in a `z.registry` with `{ kind, max }`:
`textField(max)` (a `Text`), `markdownField(max)` (a `Text`; at most 5,000 characters and at most 200 `[` a language, because the parser is quadratic in them), `plainField(max)` (one string for all languages: a name, an address),
`addressField()` (at most 2,000 characters; kind `address`), `timeField()` (`HH:MM`, 00:00 to 24:00), `emailField()`, `phoneField()` (`^\+?[0-9][0-9 ()./-]{2,29}$`),
`keyField()` (the pattern of a section id; an id or a stable name, never shown as text: later parts need it for plans, questions and what can be booked; kind `key`), `imageField()` = strict `{ image, alt: textField(300), width, height }` (whole numbers 1 to 10,000: the size of the original, needed for `width`, `height` and `srcset`), `actionField()` = strict `{ label: textField(60), to: addressField() }`.
`fieldsOf(schema, content): { kind, path, value, max }[]` walks schema and content together (strict objects, arrays, optional, nullable, unions by first match, enums, literals, numbers, booleans); paths like `items.0.title`. It throws on a string without a builder: such a part is a mistake of ours, found by a test.

`src/part.ts`:

```ts
export interface PartDef<C> {
  key: string; feature: string | null; entitlement: string | null; variants: readonly string[];
  schema: z.ZodType<C>;
  data: readonly string[];            // loaders the server fills before rendering
  script: string | null;              // module of the browser script; all scripts together at most 15 kB gzip
  texts(content: C): readonly TextSlot[];   // { path, text: Text, max } of every text
  render(input: PartRenderInput<C>): ReactElement;  // { content, variant, language, data, base }
}
export interface TextSlot { path: string; text: Text; max: number; markdown?: boolean }
```

- Two optional or added members, decided here and written in `docs/DECISIONS.md` (nothing a part of another track must write changes): `PartDef.css?: string` (constant CSS of ours for this part, joined into the site's style sheet), and `PartRenderInput<C>` =
  `{ content; variant; language; data: Readonly<Record<string, unknown>>; base: SiteBase; site: PartSite; sectionId: string; page: { key: string }; heading: 1 | 2; firstPicture: boolean }` with `PartSite = { name; languages; legal: SiteLegal; pages: readonly { key; title: Text }[] }` (`legal` shows `SiteLegal`, which the five members of the spec cannot give it).
- `SiteBase = { style: string; script: string; chatScript: string | null; version: string | null; image(id: string, width: number): string; page(key: string, language: string): string; own(path: string): string; preview: boolean; footerSlot: ReactNode }`: made by the server, never from the document. The spec names
  `style`, `script`, `image`, `page`, `preview` and `footerSlot`; the rest is added because later tracks cannot do without it, and each member's comment holds its contract:
  - `page`: a full `https://` address. The default language has no prefix, every other one `/<language>/…` (the language in lower case).
  - `image`: any width from 1 to 1,920 must be answered with the nearest file there is, because the width in a document is a claim nobody checked. The server makes the files with `pictureWidths(real width)` (TWS7S04).
  - `own(path)`: an address of ours under `/_s/` for forms and scripts, `path` matching `^[a-z][a-z0-9/-]{0,60}$` (`own('form')`): the forms of TWS8, TWS2 and TWS10. `version`: the id of the version shown, for tickets and visits (TWS18, TWS3); null when there is none. `chatScript`: the second script (TWS17), null without a chat.
- `definePart<C>(def)` returns the `PartDef<C>`; `texts` may be left out and is then every `text` and `markdown` field of `fieldsOf`. `src/parts/index.ts`: `export const PARTS: readonly PartDef<unknown>[] = []` (one line a part, by key).

`src/examples/`: `EXAMPLE_SITES: readonly { key: string; doc: SiteDoc; imageIds: readonly string[] }[]`: `craftsman` (languages `sv`, `en`), `restaurant` (`ar`, `en`, `sv`: the right-to-left one), `consultancy` (`en`, `sv`), three clearly different designs, invented companies, `example.com` addresses,
every text in every language (without the word `deal`, which `no-crm-code` refuses), pages with keys, paths, titles and descriptions, `sections: []` for now.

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
- Decisions: `- TWS7S01: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S01.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S01.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S01.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S01.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site packages/blocks packages/i18n` passes: every limit at and just over its edge, unknown members at every level, `__proto__` and `constructor` as keys, each refused character, wrong types everywhere
- `fieldsOf` finds every field of a nested test schema with its path and throws on a bare `z.string()`
- the three examples parse, and a type test shows that `z.output` of the schema and `SiteDoc` can be assigned to each other
- `test/imports.test.ts` keeps `src` to relative paths, `react`, `react-dom/server`, `zod`, type-only `schema-dts` and the four workspace entries, and finds no clock, randomness, `fetch`, `node:` module or forbidden sink; in the browser places clocks, randomness and `fetch` are allowed, sinks are not, and a package only by `packages/site/client-packages.json`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0, the four new fixtures failing as expected
- the report has the `Verify:` line and names every file edited outside `packages/site`

## Out of scope

- Colour arithmetic (TWS7S02), `checkSite` (TWS7S03), rendering (TWS7S04), any real part.
