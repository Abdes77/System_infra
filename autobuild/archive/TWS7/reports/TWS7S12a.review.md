Seven problems found and fixed, all in the instruments themselves. No fault in `packages/site/src`, no frozen contract file changed, nothing copied. Each was first reproduced against the builder's code, and each has a test.

## The reader (`packages/site/test/support/read-page.ts`)

1. **Medium.** A text of the document inside an address made by `base` was no finding: `base.own(<hostile text>)` or `base.image(<hostile text>, …)` passed, because `base` had given the address out. That is a part that builds a path of ours from data. It is now a `mark` finding, in attributes and in structured data.
2. **Medium, bites honest work.** A Markdown link behind another `](` in the same text, such as `` `](`[a](https://a.example.com/x) ``, was reported as a foreign address. Every target is now read.
3. **Low.** `https://%22a.example.com/` was accepted, although its host holds a quote once `URL` has read it. `readAddress` refuses it; the reader now does too, by its own rule.

## The CSS rules of the conformance test (`packages/site/test/parts/conformance.test.ts`)

4. **Medium.** Unreadable colours that passed:
   - `--anchor`, `--ring` and `--edge` were never judged, so `background:var(--main);color:var(--anchor)` passed.
   - One `.on-main` in a list of selectors excused all the others in it.
   - A page-coloured ground inside `.on-main` without a text colour passed, though its text is then `--onMain`.
5. **Medium, bites honest work.** `.on-main{background:var(--main)}`, `.on-main .on-surface p{color:var(--text)}` and `padding:1px 2px 3px !important` were called faults.
6. **Low.** Physical shorthands that passed: `border-radius` with two or three values, `scroll-margin` and `scroll-padding`.
7. **Low.** Colours that passed: a literal in `filter` or `text-emphasis`, and the colours of the visitor's system (`CanvasText`). The rule of the track is that colours are only the variables of the site.

For the steps that build parts: 4, 6 and 7 are stricter than what the builder's report describes. A rule that sets a coloured ground names `--onMain` or `--onAccent` for its text and lines, not `--anchor` or `--edge`, unless its selector names the area (`.on-main`).

## What was run, after the last change to the code

- `pnpm test packages/site/test/hostile.test.ts packages/site/test/parts/conformance.test.ts`: 148 tests passed, 4.6 s, slowest case 0.6 s.
- `pnpm test packages/site`: 19 files, 851 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: the full `pnpm verify`. The brief exempts a reviewer whose changes stay inside `packages/site`. The builder's `exit 0` is from before these changes.

With throwaway code, removed again:
- 15,000 hostile and 15,000 broken documents (seeds 1,000 to 15,999), one page each where there was one, 28,870 pages: no exception, no refused hostile document, no intrusion. The builder had not repeated the large run after the last change to the generator.
- A part really listed in `PARTS`, with its folder and samples: that way through the conformance test had never run, because `PARTS` is empty. An honest part passed; the same part with a text left out failed.

## Also read, without a finding

The generator (seeds, twins, wounds, the way back to a sample), the comparison of the skeletons, the rule about texts a part leaves out, the honest and wrong test parts, `samples.ts`, and the lines in `docs/DECISIONS.md`.
