# TWS7S03 · The check: `checkSite`

## Outcome

`checkSite` says whether an unknown value is a site that may go online, and names each problem by path and code. It is the gate before the owner's yes: what it accepts is
rendered for strangers. It never throws, whatever it is given, and a document it accepts is a plain copy that nobody can change afterwards.

## Read

- packages/site/src/{doc,limits,fields,part,colors}.ts, src/parts/index.ts, src/examples/index.ts
- packages/blocks/src/blocks/text/markdown.ts (`parseMarkdown(text, follow)`)
- packages/config/src/design/schema.ts, from `parseDesignPack` on (how Zod issues become codes)

## Owns

- packages/site/src/address.ts, src/check/*.ts, the exports in src/index.ts, test/check/*.test.ts, test/address.test.ts, test/support/test-parts.tsx

## Interfaces

```ts
export interface SiteProblem { path: string; code: string }
export function checkSite(doc: unknown, options: { features: readonly string[]; entitlements: readonly string[]; imageIds: ReadonlySet<string> }):
  { ok: true; doc: SiteDoc; notes: SiteProblem[] } | { ok: false; problems: SiteProblem[] };
export const SITE_PROBLEM_CODES: readonly string[];
export type SiteAddress = { kind: 'page'; key: string } | { kind: 'link'; href: string };
export function readAddress(value: string): SiteAddress | null;   // the only place that judges an address; the renderer uses it too
```

**The parts do not exist yet**, and `checkSite` needs them. So `src/check/index.ts` has `createSiteCheck(parts: readonly PartDef<unknown>[])`, and `checkSite = createSiteCheck(PARTS)`. `createSiteCheck` is not exported by the package.
Tests use `test/support/test-parts.tsx`: at least a part with every field kind, one with a feature, one with an entitlement, one with the key `legal` and the variants `imprint`, `privacy`, `full`. The examples have no sections until
TWS7S05a, so `test/check/examples.test.ts` expects exactly `legal_page_missing` and `privacy_missing` for them for now (TWS7S05b turns it round).

Order of work: (1) the value to JSON text and back, inside one `try`: a cycle, a `BigInt`, a throwing getter or `toJSON`, nesting that overflows the stack → `not_json`; over 400,000 bytes as UTF-8 → `too_large`, before anything else reads it. Everything after works on the copy, and the
copy is what is returned. (2) `siteDocSchema`. (3) Each section's part, then its content by `part.schema`. (4) The rules below. One outer `try` answers `not_json` for anything unforeseen. At most 200 problems, in the order of the document. Paths join with dots:
`pages.0.sections.2.content.title.sv`.

| Code | When |
| --- | --- |
| `not_json`, `too_large` | above |
| `bad_version`, `unknown_member`, `missing`, `too_many`, `bad_text`, `bad_color`, `bad_language`, `bad_value` | the schema, also of a part's content |
| `unknown_part`, `unknown_variant` | not in the list of parts, or not a variant of it |
| `feature_missing`, `entitlement_missing` | the part names one that `options` does not hold |
| `duplicate_key`, `duplicate_id` | a page key twice, or twice in `nav` or `footer`; a section id twice in the whole document |
| `path_duplicate`, `path_invalid`, `path_reserved` | see below; reserved: starts with `/_s`; or the first segment is `api` or, ignoring case, a language of the site (`/en/about` is the English address of the page `/about`, and the server answers `/api/health`) |
| `page_unknown` | `nav`, `footer` or an address names a page that does not exist |
| `address_unsafe` | `readAddress` answers `null`, in a field or in a Markdown text |
| `image_unknown`, `image_alt_missing` | not in `imageIds`; no text alternative in the default language, also when the member `alt` is missing |
| `contrast_low` | each entry of `weakPairs` (4.5 to 1; 3 to 1 for controls) |
| `legal_missing` | company name, address or e-mail empty |
| `legal_page_missing`, `privacy_missing` | no section `legal` with the variant `imprint` or `full`; none with `privacy` or `full` (the spec's sentence joins the two; the design asks for both) |
| `text_too_long` | a text over its slot's `max` (length in UTF-16 units), of parts, titles, descriptions |
| `language_missing`, `language_unknown` | a text without the default language or empty after trimming (white space and invisible characters are nothing); a language the site does not list |

A tenant may see an unfinished site before its legal details are there, so the three `legal…` and `privacy…` codes stand apart from all others; say so in the comment of `SITE_PROBLEM_CODES`.
Notes, which refuse nothing: `translation_missing`, `front_page_missing` (no page with the path `/`), `page_not_linked`, `quotes_without_fact` (a section `quotes` with empty `facts`).

- **Path**: `^/[a-z0-9/-]{0,120}$`, and stricter than the spec: no `//` anywhere and no `/` at the end except the path `/` alone. `//evil` fits the spec's pattern, and a browser reads it as another site's address.
- **`readAddress`**: a page key (`^[a-z][a-z0-9-]{0,39}$`); `https:` only when `new URL` reads it, with a host, without a user name or password, without control characters, white space, backslash, quotes, `<` or `>`, at most 2,000 characters; the
  `href` given back is the one `URL` wrote. `mailto:` plus one plain address, no `?` (it could add recipients or a text). `tel:` plus `phoneField`'s pattern, given back without spaces. Case and leading or trailing white space do not matter for being refused:
  ` JavaScript:`, `java\tscript:`, `data:`, `vbscript:`, `http:`, `//host`, `/path`, `#x`, `?x` are all `null`.
- Markdown: parse each slot with `markdown` using `follow = () => true` and judge every link address found, at any depth.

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
- Decisions: `- TWS7S03: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S03.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S03.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S03.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S03.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site/test/check packages/site/test/address.test.ts` passes, with one case per code (a test fails when a code of `SITE_PROBLEM_CODES` has none) that starts from one accepted document and changes one thing
- it never throws: `undefined`, functions, symbols, proxies that throw, cycles, 100,000 levels, `BigInt`, `Date`, getters, `toJSON`, frozen and prototype-less objects, `__proto__` and `constructor` as page, part, language and image names
- the accepted `doc` is a copy: changing the input afterwards, or an input whose getter answers differently the second time, changes nothing
- 1,000 seeds of `designFrom`, light and dark, put into an otherwise accepted document: `ok: true` for each (this closes Q45.704)
- at least 60 addresses, accepted and refused, each with its reason, also inside Markdown (nested in bold, in lists, in headings)
- a hostile document at the size limit (`[` and `*` in every text) is answered within 3 s
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Whether a claim is true or a quote is word for word (track TWS4). Rendering.
