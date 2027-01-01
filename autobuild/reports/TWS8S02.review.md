# TWS8S02, review

Changed outside autobuild/ and docs/: packages/site/src/check/problems.ts, packages/site/src/check/shape.ts, packages/site/src/parts/form/client.ts, packages/site/src/parts/form/forbidden.ts, packages/site/src/examples/restaurant.ts, and the tests packages/site/test/attack.test.ts, test/check/codes.test.ts, test/client/form.test.ts, test/parts/form.test.tsx. No frozen contract file changed, no file copied.

## Found and changed

1. **The check called a forbidden question `bad_value`** (small; closed path packages/site/src/check, changed by ruling of the chain session, 1 January 2027, 06:39 UTC). `form_question_forbidden` is in `CODES` and `MESSAGES` now. What is refused is the same; only the name differs. `FORBIDDEN_IN_CHECK` in attack.test.ts is the real code. TWS7's rule "a case for every code" in test/check/codes.test.ts needed a case, with a small part of its own there. docs/ARCHITECTURE.md lists the code.
   **Not done as ruled:** no built-in text for the code. No code of the check has a text in any catalog, no screen, staff list or API contract reads the list (searched), and test/render/text.test.ts refuses a catalog key that nothing uses. `ValidationError` hands path and code through as they are.
2. **The words that are refused** (medium): plain wordings in the three languages got through. Small general rules added for the secret word, the codes of an account, the number on your card, a card number written apart, and a secret named with "with" and then asked for. 16 new cases that are refused, 9 ordinary ones that are still taken. One point for the track session, told in the final message.
3. **A button that stays dead** (medium, in Firefox): it keeps the `disabled` state of a button over a reload and on the way back, and only a return from the page memory freed it. The script frees the button when it starts, with a test. Known behaviour of Firefox, not seen here: only Chromium is installed.
4. **An example asked for health data** (medium; asked for by the track session after this review's first report): the form of packages/site/src/examples/restaurant.ts asked about allergies, for which the privacy text names no ground. It now asks "What is the occasion, and how do you picture it?" in ar, en and sv, a long text as before, so every kind of question stays in the examples. No test or sample named the old one. Run again afterwards: all tests of packages/site, biome on the file, `pnpm check`.

## The tests changed by ruling (commit b60417bd35)

- **packages/site/test/attack.test.ts: accepted, stricter.** The lists for the fixed fields are as they were. `select` and `option` are allowed only for a question; each of `q1` to `q8` is held to its kind, label, options, order, and to no prefilled value and no `autocomplete`. The instrument is tested with 24 faults. In the hostile texts the word "password" is replaced in the questions alone, because such a question is refused, which has cases of its own.
- **packages/site/test/parts/legal.test.tsx: accepted, stricter.** A site without a form must show every paragraph but the form's and none of the form's; a site with one must show all, in three languages, wherever the form stands. The comparison of catalog keys now holds for every topic.

## The privacy text

Read in en, sv and ar against form.ts, store.ts and visitor.ts: same content, correct language, true. Path and `utm_*` values always, the mark, the visitor's id with a visitor, the whole address only with consent to advertising. It does not name the search keys made from e-mail and telephone or the noted consent state; both follow from what it names. The 12 months are true only once S05 deletes.

## The limit of the route

`aroundSite` counts after the host, the features and the mode of the site, and before the handler: before the door, any statement of the route and any drawing. The gate's own reads of the site (kept in memory for seconds) come before, as for every route. 120 a minute for one address and host; the door itself takes 10 an hour from one address, so an ordinary person does not meet it.

## Ran

- `pnpm test packages/site packages/server/test/sites/entries`, last: 48 files, 1832 passed. Before the last change, which is to words of a comment and two cases: also server/test/sites/store.test.ts and tools/kpi/test/sites.test.ts, green.
- `pnpm typecheck` exit 0, and `@erp/site` again after the last change; `pnpm check` exit 0; `biome check` on packages/site without an error; `site-script`: 3591 of 15000 bytes gzip.
- A throwaway browser test over the real app (Chromium, 320 px, deleted), a form with markup, quotes and right-to-left marks in labels and options. With script, mostly by keyboard: an answer of 10,000 characters gave the error beside its field with focus, then the thanks with focus; nothing ran, no sideways scrolling, axe found nothing in errors or thanks. Without script: the question, the error page with the choice kept, the thanks. Its only failure was its own cleanup of the test site in the throwaway database `erp_e2e`.

## Only read

- Change of the document between showing and sending: place, options and labels come from the version of the ticket, so an answer is never read under another version's question; a choice that version lacks is `bad_choice` (covered by entries/form.test.ts).
- U+0000 and turning marks in answers: refused by `isCleanText` (existing tests). The sizes of the stored entry. All callers of `readFields`, `typedValues`, `choicesOf`, `wordsIn`, `formLimit`, `siteOf().forms`. Two of the builder's pictures looked at.

Not run: `pnpm verify` as a whole (order 1007), the KWS measurements again, Firefox and Safari.

For the chain session:
- The screen that will show the problems of a document needs texts for all codes of the check; there are none.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `packages/site/src/check/problems.ts`
- `packages/site/src/check/shape.ts`
