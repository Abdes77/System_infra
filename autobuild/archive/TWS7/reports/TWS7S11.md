STATUS: DONE

# TWS7S11 · Independent review as an attacker, and hardening

**Can any text, colour, path, picture id or language code become markup, a script, a style or an address that is not allowed? I found no way.** What did work was hiding: an accepted document could draw over "Report this site" and leave the company unnamed. No finding is of weight high; every finding is repaired, and what is left open is of weight low.

Verify: exit 0 in 1306 s

(An earlier start of the full run ended with exit 1 after 11 s: one line of `attack.test.ts` was not formatted. The line above is from the run after that.)

## Attacks

Cases are in `packages/site/test/attack.test.ts` unless another file is named. "Held" means that I tried it and nothing had to change.

| Attack | Result | Case |
| --- | --- | --- |
| **1** Markup, entities, NFKC letters and every bracket in: element, `title`, `alt`, `content`, `aria-label`, JSON-LD | Held: each reads back as written, same elements as with plain words | `1. a text … is shown as it is in each context` (6) |
| 1 Two harmless values that join (company register, name and title, quote and source, Markdown) | Held | `two values that are harmless alone join to nothing` |
| 1 Direction marks in a telephone, an address | Held: overrides refused, a number with a mark is none, free text stands in `bdi` | `a direction mark turns no telephone and no address …` |
| 1, 7 Piles of combining marks, drawn far below their letter | **Repaired** in `src/limits.ts`, `src/render/clean.ts` (F1) | `a pile of marks on one letter is refused …`; `the marks that writing needs stay` |
| 1, 5 A text that is not empty for the check and that nobody sees (U+FFFC) | **Repaired** in `src/limits.ts` (F2) | `a text of characters that show nothing is empty …` |
| **2** `readAddress` against `URL`: 14 spellings it takes (full width, punycode, ports, empty `@`, `。`) | Held: the answer is ASCII, https, without a user, and `URL` leaves it as it is | `… is written as the browser reads it` |
| 2 The 50 it must refuse (`https:/host`, `https:host`, tabs, `@`, `℀`, more recipients, `tel:` with a pause) | Held | `… is refused` |
| 2 Markdown links that nest or hide a target | Held | `in Markdown nests in no other …` |
| 2 A part that writes the raw spelling | Held in the product; no test would have noticed it (F5) | `is written by every part as readAddress spells it` |
| 2 A path that begins with `//` | Held: refused, and no path is ever written; addresses come from `base.page(key, language)` | `of a page comes from its key alone …` |
| 2 Page keys `constructor`, `length`, `name` | Held | `of a page named like a member of every object …` |
| **3** Hostile values in every member of `design`, never checked | Held | `is one of ours, whatever the design is` |
| 3, 7 Well-formed colours nobody can read, never checked | **Repaired** in `src/css.ts` (F3) | `cannot hide the page …` |
| 3 Class names from data | Held: part and variant are ours | `is no part, variant, section …` |
| 3 DOM clobbering by `id` or `name` | Held: every id begins with `s-`, no `name` outside `meta` | `no id and no name of an element …` |
| **4** `__proto__`, `constructor`, `toString`, `length`, … as language, key, id, variant, font, path of a change | Held, no prototype changed | `changes nothing by a path …`; `is no part, variant …` |
| 4 Members that a document only inherits | Held; no test would have noticed it (F5) | `gives a document nothing it does not hold itself` |
| 4 Lists for objects and the reverse; hostile `data` | Held | `and a list where an object …`; `in hostile data …` |
| **5** A document that changes between readings | Held: the check copies once; the renderer shows only text whenever it changes | `a document that changes …`; `and gives the renderer no markup …` |
| 5 Check and renderer disagree (section, duplicate id, legal page left out) | Held on 60 hostile documents and five broken legal sections | `what the check accepts the page shows …`; `a legal section the page would leave out …` |
| **6** Largest accepted documents, 12 kinds, through all five functions | Held: the slowest render took about 0.5 s; `diffSites` over 1,200 sections about 50 ms, over 9,600 changed texts 0.28 s | `6. time` (12) |
| 6 Every reading and pattern on 100,000 of one character | Held | `100,000 of one character …` |
| 6 Deep nesting | Held | `a content of 5,000 levels …` |
| **7** A field, form or button | Held: 45 kinds of element can appear, none takes input | `has no field, no form and no button …` |
| 7 Hiding the legal page or `footerSlot` by an empty `footer` or a bare document | Held; the slot of a bare document was not tested (F5) | `keeps what the server adds to the footer …` |
| 7 Drawing over the footer or the legal details | **Repaired** in `src/css.ts`, `src/render/frame.tsx`, `src/parts/legal/style.ts` (F1) | `cannot draw over the footer …` |
| **8** The instruments | See the next table | |
| **9** The script: hostile `data-module`, two elements of one id, a `javascript:` link it reads | Held: the page stays the same, letter for letter | `test/client/attack.test.ts` (2) |
| 9 The check `site-script` | **Repaired** in `tools/checks/site-script.mjs` (F4) | `tools/build/test/site-script.test.ts`, `refuses …` (6 new) |
| **10** `no-crm-code` | Held: three words, `packages/site/src` only, `deal` refused | same file, `the check no-crm-code and a site` (2 new) |
| 10 `egress-only` | **Repaired** in `tools/checks/egress-only.mjs` (F6); 13 ways to write the import tried | same file, `refuses in …` (2 new) |

### Point 8: faults made by hand

Each fault was put into the sources, the tests of the package were run, and the file was put back. A comparison with a copy of the sources afterwards showed no difference, and `git diff` holds none of them.

| Fault | Found by, among others |
| --- | --- |
| A text unescaped in `T` | `hostile.test.ts > 300 hostile documents …`, `attack.test.ts > 1.` |
| An address without `readAddress` in `followed` | `hostile.test.ts > 300 broken documents …`, `attack.test.ts > … in Markdown nests …` |
| An id without its prefix | `render/frame.test.tsx > sections get their id, part and variant`, `attack.test.ts > 3.` |
| JSON-LD without its escape of `<` (hits `<!--` and `<b>`), and escaping only `</` | `hostile.test.ts > 300 hostile documents …`, `attack.test.ts > 1.` |
| A colour without its check | `render/css.test.ts > a design gives the default for a value that is none` |

After F3 the colour fault fails that one test alone (seven before): a string that is no colour has no contrast, so the second guard turns the set into the defaults by itself.

I made 21 more faults of other kinds. Three went unnoticed (F5); each has a case now.

## Findings:

1. **Medium.** `src/limits.ts`, `src/css.ts`: an accepted document could draw over the footer, "Report this site" and the legal details. About fifty combining marks (48 and 120 were tried) on each letter of the company name or of the last text lie one below the other. Seen in Chromium with DejaVu Sans; fonts that do not stack marks are not affected. Repair: more than eight marks on a letter are `bad_text`, the renderer keeps eight, the footer lies above the page, and the texts beside the slot and the title of a legal section end at their own edge. Looked at again in Chromium afterwards: footer and details are clear.
2. **Medium.** `src/limits.ts`: U+FFFC has no width in Chromium and counted as visible, so a site could go online with a company name and address nobody sees. Repair: it and all format characters are empty.
3. **Medium.** `src/css.ts`: `siteCss` replaced colours only when one was malformed. White on white, which the check refuses, came through the renderer. Repair: any weak pair gives the default colours.
4. **Low.** `tools/checks/site-script.mjs` let `setHTMLUnsafe`, `parseHTMLUnsafe`, `srcdoc`, a `javascript:` address and a timer with a text through. No source of ours uses them. Repair: refused.
5. **Low.** Blind instruments: no test failed when a part wrote an address in its raw spelling, when `member` read inherited members, or when the footer slot vanished from a page without footer links. Repair: a case each.
6. **Low.** `tools/checks/egress-only.mjs`: `import { type A } from '../client/a.ts'` in server code passed, though `verbatimModuleSyntax` keeps the import and loads the file. Repair: only `import type` passes.

Shown to fail without the repair: with the old sources and the old checks in place, the repaired cases of F1 to F4 and F6 failed; the cases of F5 fail under the fault they are for.

## Screen reader, no script, privacy text

- One page of each example, at 390 px with script switched off, read through Chromium's accessibility tree: one `h1`, headings in order, landmarks named, pictures with words, telephone and e-mail as links. The menu opens without script. No console message, no cookie, no request to another host. This was not tried with a real screen reader.
- The privacy text in `en`, `sv` and `ar` says the same and matches what the pages do.

## Left open:

All of weight low; none lets a document do what the check forbids.

- The privacy text does not say how long the server keeps its log (GDPR article 13(2)(a)). The page cannot know it. It belongs with the texts of `docs/HUMAN_TODO.md` 12.TWS3-1 and with TWS1.
- A link may say one address and lead to another, and a button may say "Log in" and lead to any `https:` page, as on every website. Against that stand "Report this site" and whoever handles the reports.
- The title of the legal page is the tenant's own, so the link in the footer can have a meaningless name. The link itself cannot be removed.
- `diffSites` on a document the check would refuse can be slow (39 s for 120,000 entries that are no sections). Accepted documents are fast: call `checkSite` first.

For the chain session: no signature has to change. `isCleanText` keeps its own and now also refuses more than eight marks on a letter. Callers of `diffSites` should pass only documents `checkSite` accepted.

## Done when

- **Every attack has its row, each repaired one a case that fails without the repair**: the table above; the cases for the two checks stand in `tools/build/test/site-script.test.ts`, beside their existing ones.
- **The five faults were found, none is left**: table of point 8.
- **`pnpm test packages/site`**: `Test Files 40 passed (40)`, `Tests 1309 passed (1309)`, 1,198 before. **`ERP_SLOW_TESTS=1 pnpm test packages/site/test/changes.slow.test.ts`**: `Tests 2 passed (2)`. No existing test file in `packages/site` was changed.
- **KPIs with `--gate`, after the last repair**:
  - `KWS3 exit 0`: 10000 documents, 0 exceptions, 0 intrusions
  - `KWS2 exit 0`: 0 violations on 144 pages
  - `KWS1 exit 0`: 100 points, largest content 1.65 s, 7.2 kB
- **No finding of weight high is open**: none was found.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0; the `Verify:` line is at the top.

Deviations:
- Changed outside "Owns": `tools/checks/egress-only.mjs` (made stricter, F6) and `tools/build/test/site-script.test.ts` (only new cases). The rules of the track name the change to `egress-only` word for word; this one only narrows it.
- A second test file, `packages/site/test/client/attack.test.ts`, because the script needs a DOM and the other cases run without one.
- Independence: I read no report before all attacks of the list were tried. When I looked for the place to write in `docs/DECISIONS.md`, I saw the beginnings of about 30 lines of this track, after the attacks and before the table was written down. The reports then showed nothing I had to try beyond the list.
- `docs/KPI_LOG.md` has two rows for each KPI: a first reading showed that an early form of the F1 repair left 44 more contrasts undecided for axe. I chose another form; the second reading has 1,149 undecided results, 1,153 before this step.

Skipped: none.

Existing code: nothing generic was written and no package added, so nothing was searched.

UI deferred: none.
