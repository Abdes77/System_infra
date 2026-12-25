# TWS7S12a · Hostile documents, the reader of pages, and the conformance test for every part

## Outcome

The instruments that judge every part, also those of other tracks: a generator of hostile documents, a reader that finds anything in a page that came from the data and is more than text, and one test that holds every entry of `PARTS` to the rules. They come before the parts, so that no part
is built without them. Later steps may not change them, so they must be right about what an honest part does, too.

## Read

- packages/site/src/{doc,fields,part,address,css,colors}.ts, src/check/index.ts, src/render/page.tsx, src/examples/index.ts, test/support/test-parts.tsx
- packages/blocks/src/blocks/text/markdown.ts

## Owns

- packages/site/test/support/{hostile,read-page}.ts, additions to test/support/test-parts.tsx, test/hostile.test.ts, test/parts/conformance.test.ts, src/examples/samples.ts

## Interfaces

**Hostile documents** (`hostile.ts`), from a fixed pseudo-random start (a few lines of our own; no `Math.random`):
- `HOSTILE_TEXTS`: at least 60: ways out of text, attributes, comments, `title`, `textarea`, `script`, `style` and CDATA; `</script`, `<!--`, `]]>`; event handlers; entities (`&lt;script&gt;`, `&#x3c;`); `javascript:`, `data:`; CSS (`;}`, `url(`, `expression(`); template and format marks (`{x}`, `$&`, `%s`); U+2028, U+2029,
  zero-width characters, right-to-left letters, emoji, very long words; `__proto__`, `constructor`, `toString`. Each carries a mark (`zq7`) by which it is found again.
- `hostileSite(seed, { parts, samples }): { doc, twin, data, imageIds }`: a document that `checkSite` accepts, with those texts in every field that takes text. It fills content by walking a part's Zod schema with the registry of `fields.ts`, so it works for any part, also of later tracks; `key` fields get allowed ids without the mark. When a schema refuses
  what was generated (a rule across fields, such as opening hours that must not overlap), it starts from one of the part's samples and replaces only the texts. Real languages, `ar` among them. `twin` is the same document with harmless words in place of the hostile texts. `data`: for each loader key a part names, hostile and broken values in turn, and well-formed ones with hostile texts.
- `brokenSite(seed, { parts, samples }): { doc, twin, data, imageIds }`: a hostile document with one to five wounds: wrong types, unsafe addresses, foreign parts, bad colours, ids, paths and languages, missing members. Its twin has the same wounds and harmless words; an unsafe address stays the same in both.

**The reader** (`read-page.ts`), `intrusions(html, { base, doc, data, twin }): { kind, what }[]` (`twin`: the HTML of the twin), on `htmlparser2` 12 (MIT, installed), independent of the renderer's code:
- the mark appears only in text, in the values of `alt`, `content` (description), `title`, `aria-label`, and inside string **values** of an `application/ld+json` block; never in the name of an element, attribute or JSON member, a `class`, `id`, `lang`, `data-…`, comment, other `script` or `style`;
- no `style` element or attribute, no attribute starting with `on`, no `srcdoc`, `base`, `iframe`, `object`, `embed`, `meta http-equiv`;
- the only scripts: those at `base.script` and `base.chatScript`, and `application/ld+json` whose text holds no `<` and parses as JSON, with addresses only from `base` (or `https://schema.org`);
- every address (`href`, `src`, `srcset`, `imagesrcset`, `action`, `formaction`, `poster`) was given out by `base` (`own` for forms included), or is `#main`, or is an `https:`, `mailto:` or `tel:` address made from: an address field or Markdown link of the document; an `email` or `phone` field of it; `legal.email`, `legal.phone`; or an `email` or `phone` member in `data`
  that has the pattern of `emailField` or `phoneField`. Judged by the reader's own rule, not by `readAddress`;
- the skeleton (elements, attribute names, nesting) equals that of the twin's page; in Markdown fields only the elements that Markdown can make may differ.

**Samples**: `SAMPLES: Readonly<Record<string, readonly unknown[]>>` in `src/examples/samples.ts`, one line a part (empty now), texts in `en` and `ar`, at least one sample with every member filled.

**Conformance** (`test/parts/conformance.test.ts`), over every entry of `PARTS`: key, folder and order in the list agree; two or three variants for the twelve parts of presentation, at least one for any other; `feature` null or a key of `FEATURES` (`packages/config/src/features.ts`); every string of the schema comes from `fields.ts`; `texts` covers every text field; there are samples;
each variant with each sample renders in `en` and `ar`, with and without data, and under hostile documents, without an exception or intrusion; no `style` attribute, no colour literal, no physical direction, only the allowed colour pairs in `css`.
**Every text slot of the sample is in the page**, rendered without data and without script; a Markdown slot is compared by the text of `parseMarkdown`; the `alt` of a picture that a variant does not show is exempt, and so is a text whose address the part leaves out by rule.

The test parts (`test-parts.tsx`) prove that the instruments bite and that they do not bite honest work: among them a part with a form (`action={base.own('form')}`, `keyField` as the names of its inputs), one with phone, e-mail and `profile.current`-like data, one with a single variant and a feature, one with a rule across fields.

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
- Decisions: `- TWS7S12a: …` lines at the end of `docs/DECISIONS.md` under `## Final build, track TWS7` (add the heading if it is not there). Do not read the rest.
- Prove it: `pnpm --filter @erp/site typecheck`, `pnpm exec biome check --write packages/site`, the tests below, then `node tools/verify.mjs --only typecheck`,
  `--only lint`, `--only check` (first `pg_ctlcluster 16 main start`). Last, one full `pnpm verify` to its end, in the background (about 27 minutes; over 1,000 s
  is no failure when every test passed): `mkdir -p .tmp; (S=$(date +%s); pnpm verify > .tmp/TWS7S12a.log 2>&1; echo "exit $? in $(($(date +%s)-S)) s" >> .tmp/TWS7S12a.log) &`.
  Wait with this one command, repeated at most four times, with a shell time limit of 600,000 ms: `timeout 590 sh -c 'until grep -q "^exit " .tmp/TWS7S12a.log; do sleep 5; done'; tail -n 3 .tmp/TWS7S12a.log`.
  If only tests outside the files you changed fail: run each of them alone, then repeat the full run once. Report both runs, and write the test as a finding (`Finding for the keeper: …`). `Verify: exit 0` is written only from a run that ended so.
  The report has the line `Verify: exit 0 in <seconds> s`, at the start of a line. A reviewer runs everything but the full run, unless it changed files outside `packages/site`.

## Done when

- `pnpm test packages/site/test/hostile.test.ts packages/site/test/parts/conformance.test.ts` passes: 300 hostile and 300 broken documents with the test parts, 0 exceptions, 0 intrusions, every hostile one accepted by `checkSite`; together under 15 s on this machine and no case over 4 s (they run in every `pnpm verify` of every track)
- **the reader bites**: at least 15 pages with one planted intrusion each (a handler, a `style`, a second script, a `javascript:` address, a raw `<` in JSON-LD, the mark in a JSON member's name, an address in JSON-LD that `base` did not give, an id from the data, a doubled element, …) are each found
- **and does not bite honest work**: a good JSON-LD block with hostile names in its values, `tel:` and `mailto:` links from fields, from `legal` and from data, and a form with `base.own` give no finding
- the conformance test fails for each of at least 6 deliberately wrong parts (a bare string, a colour literal, one variant under the key `hero`, a text left out, a `style` attribute, a missing sample)
- the same seed gives the same document, twin and data
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- The KPI command, a server or a browser (TWS7S12b); the 10,000 documents of KWS3 (TWS7S10); any real part.
