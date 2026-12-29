# TWS7S11 · Review

Two problems found, both in the repair of finding F1 of the step. Both are fixed. No finding of weight high.

## Problems

1. **Medium. The limit of eight marks on a letter was passed with Markdown.** `isCleanText` counts in the
   raw text, where `[`, `**` or `*` ends a pile. On the page the Markdown is gone, and Chromium draws the
   marks of a link on the letter before it. `W` + 8 marks + `[8 marks](https://a.co)`, repeated, was
   accepted by `checkSite` and drew columns over the whole privacy text (seen in Chromium, font Inter).
   - Repair: new file `packages/site/src/markdown.ts`. The words of a line are judged after its Markdown is
     read: the check answers `bad_text` (`src/check/rules.ts`); the page (`src/render/kit.tsx`) and the
     structured data (`src/structured.ts`) keep eight marks per letter, counted across links and bold words
     (`marksKeeper` in `src/limits.ts`).
   - Case: `test/attack.test.ts`, `a pile of marks that Markdown cuts into pieces is one pile`. It fails when
     either half of the repair is taken out (tried).
2. **Low. Eight marks still reached over legal details.** Marks on a heading in the free text of a legal
   section lay over the row of the e-mail address, and those on the company name over the address below it.
   By measurement (eight of a mark reach up to 2.5 times the letter size below the line, 4.5 times in one
   font), a large title could also reach over the padding of two sections.
   - Repair: a section, each legal detail and the text after them are drawn within their own height
     (`clip-path` in `src/css.ts` and `src/parts/legal/style.ts`). The sides stay open, and there is room for
     the ring of the focus. Compared in Chromium before and after.
   - Case: four lines more in `cannot draw over the footer, nor over the legal details`. They read the style
     sheet; the drawing itself was looked at by hand and has no automatic test.

Two lines marked `(review)` are in `docs/DECISIONS.md`. No signature of `src/index.ts` changed, no test was
loosened, nothing was copied from elsewhere. No frozen contract file was changed by the step or the review.

## Left open (low)

- Eight marks on the company name touch the line below it inside the privacy text. The words stay readable.
- The points under `Left open:` in the report of the step; I agree with their weight.

## Checked without a change

- The whole diff; the sources of the check, the renderer, the kit, the addresses, the structured data and the
  style sheets; the parts legal, hero, gallery, text, quotes and faq.
- `TOO_MANY_MARKS` is linear by its form; the cases with 100,000 characters pass.
- `egress-only` and `site-script`: both only became stricter.
- Characters without ink in Chromium up to U+1FFFF, against `isBlank`: 19 left, all letters or marks that
  the fonts of this machine measure as empty, none of them a blank character.
- Tests are honest: an address without `readAddress`, `member` without its own-member test, the footer slot
  tied to the links, and a colour without its pattern were each put in by hand and each failed a named test.
  The sources were compared with a copy afterwards: no difference. The other faults of point 8 I did not repeat.

## Runs after the repairs

- `pnpm test packages/site tools/build/test/site-script.test.ts`: 41 files, 1361 tests passed
- `ERP_SLOW_TESTS=1 pnpm test packages/site/test/changes.slow.test.ts`: 2 passed
- `node tools/kpi/sites.mjs --only … --gate`: KWS3 exit 0 (0 exceptions, 0 intrusions), KWS2 exit 0
  (0 violations, 1149 undecided as before), KWS1 exit 0 (100 points, 1.65 s, 7.2 kB)
- `pnpm --filter @erp/site typecheck` passed; `node tools/verify.mjs --only typecheck`, `--only lint`,
  `--only check`: each exit 0
- Not run: the full `pnpm verify`. The brief leaves it out for a reviewer who changed no code outside
  `packages/site`; outside it only `docs/DECISIONS.md` and the two files the KPI runs write have changed.
