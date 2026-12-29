# TWS7S08 · Changes to a document: canonical text, difference, applying a list of changes

## Outcome

Three pure functions with which other tracks change a site safely: a stable text of a document (the server makes the hash of the tenant's yes from it), the difference of two documents as a list, and applying a list. The promise to the tenant is
"what you did not ask for stays the same, byte for byte", so that is what the tests prove.

## Read

- packages/site/src/doc.ts, src/part.ts, src/parts/index.ts, src/limits.ts, src/examples/index.ts, test/support/hostile.ts (`hostileSite`, for generated documents)
- packages/workflow/src/canonical.ts (`canonicalJson`: reuse it through `@erp/workflow/canonical`, do not write a second one)

## Owns

- packages/site/src/changes.ts, src/canonical.ts, the exports in src/index.ts, test/changes.test.ts, test/changes.slow.test.ts, test/canonical.test.ts

## Do not change

- packages/site/test/support/**

## Interfaces

```ts
export function canonicalSite(doc: SiteDoc): string;
export function diffSites(a: SiteDoc, b: SiteDoc): SiteChange[];
export function applySiteChanges(doc: SiteDoc, changes: readonly SiteChange[]): SiteDoc;
export type SiteChange =
  | { op: 'replaceText'; section: string; path: string; language: string; text: string; facts?: readonly string[] }
  | { op: 'replaceContent'; section: string; content: unknown; facts: readonly string[] }
  | { op: 'setVariant'; section: string; variant: string }
  | { op: 'addSection'; page: string; index: number; section: SiteSection }
  | { op: 'removeSection'; section: string }
  | { op: 'moveSection'; section: string; page: string; index: number }
  | { op: 'addPage'; index: number; page: SitePage }
  | { op: 'removePage'; page: string }
  | { op: 'setDesign'; design: SiteDesign }
  | { op: 'setPage'; page: string; index: number; path: string; title: Text; description: Text; noindex: boolean }
  | { op: 'setSite'; name: string; languages: readonly string[]; legal: SiteLegal; nav: readonly string[]; footer: readonly string[] };
export class SiteChangeError extends Error { readonly index: number; readonly code: string }
```

- The first nine are the spec's. They cannot say that a page's title, the menu or the legal details changed, so a difference would lose them; `setPage` and `setSite` are added for that (a line in `docs/DECISIONS.md`).
- `section` is the section's id (unique in the document), `page` a page key, `path` the path of a text slot inside the content (`items.0.name`). `index` is the place in the list **after** the change.
- `applySiteChanges` applies in order, never changes its input, and shares what it does not touch: an untouched section, page or design is the same object (`===`), so its text is the same byte for byte. It throws `SiteChangeError` with the number of the change and one of `section_unknown`, `page_unknown`, `path_unknown`, `not_a_text`,
  `id_taken`, `key_taken`, `index_out_of_range`, and then nothing was applied. It does not judge the result: every caller runs `checkSite` on it (say so in the comment). `removePage` leaves `nav` and addresses alone: the check then says `page_unknown`.
- `replaceText` writes only into an existing text, in one language. A path is walked by own members only (`Object.hasOwn`): `__proto__`, `constructor` and `length` are `path_unknown`. The list comes from a model's answer, so an unknown `op` or a wrong type is a `SiteChangeError` with `bad_change`, checked with a Zod schema `siteChangeSchema` (exported; TWS4 gives it to the model).
- `diffSites`: nothing for equal documents; a section is found by its id wherever it moved. `replaceText` only when nothing but texts of the slots of its part (`texts()` from `PARTS`) differ **and** both texts have the same languages (it cannot take a language away or add one), else `replaceContent`. Another part under the same id is a removal and an addition.
  **The order is fixed**, because any other breaks: (1) `removeSection` for sections that are gone or have another part (not for the rest of a page that goes as a whole); (2) `addPage`, holding only sections that are new; (3) `addSection`; (4) `moveSection`, also out of a page that will go and into a new one; (5) `removePage`; (6) `setPage`, also where a page stands in another place;
  (7) `setVariant`, `replaceText`, `replaceContent`; (8) `setDesign`; (9) `setSite`. Every `index` is found by applying the list so far to a working copy, never by counting in `b`.
  It names no section, page or design that is equal, except one that must move; it never fails, also for a part it does not know.
- `canonicalSite` is `canonicalJson` of the document: keys sorted, order of lists kept, no white space. Write its form in the comment: a stored yes depends on it for ever, so it must not change. A test holds the SHA-256 of one small fixed document written in the test itself (not of an example, which other steps may edit).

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
- Decisions: `- TWS7S08: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S08.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S08.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S08.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S08.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site/test/changes.test.ts packages/site/test/canonical.test.ts` passes
- named cases: a page removed while one of its sections moves to another page; a page added that takes a section from an old one; pages in another order; a language taken from a text, and one added; another part under the same id; two sections that change places
- for generated pairs (a document and the same after one to ten random edits of every kind, from a fixed start): `canonicalSite(applySiteChanges(a, diffSites(a, b)))` equals `canonicalSite(b)`, and `diffSites(a, a)` is empty; for random lists: every section, page and design the list does not name is the same object, and its canonical text is the same. **500 pairs and 500 lists in `changes.test.ts`** (every track pays for them in every full run: under 10 s together), **5,000 and 5,000 in the new `changes.slow.test.ts`**: `ERP_SLOW_TESTS=1 pnpm test packages/site/test/changes.slow.test.ts` passes
- the input is unchanged after every call (a deeply frozen input works), also after an error in the last change of a list
- each error code has a case; hostile paths, indexes (`-1`, `1.5`, `NaN`, 1e9) and ids change nothing on `Object.prototype`
- `canonicalSite` is the same for members in another order and different for lists in another order; the fixed hash holds
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Hashing (the server's work, TWS1), turning words into changes (TWS4).
