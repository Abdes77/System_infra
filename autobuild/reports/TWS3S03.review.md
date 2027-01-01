This review changed files outside `autobuild/` and `docs/`: `packages/site/src/css.ts`, `packages/site/src/render/consent.tsx`, the three catalogs in `packages/site/locales`, `packages/site/test/render/consent.test.tsx` and `tools/kpi/sites/kws2.mjs`.

Three problems found and put right. The step changed no frozen contract file, and neither the step nor this review touched a file under "Do not change".

## Found and changed

1. **Medium: the page ran away under the question.** The style sheet kept 75 % of the window free at its lower edge (`scroll-padding` on `html`) while the question is shown. The browser applied that to the question's own buttons too, so each Tab inside it pushed the page on: 464 px a step at 320 x 568, 654 px at 1,280 x 800. Whoever answered by keyboard lost their place, and the reading depth of S08 would have counted it.
   - Now the room is a `scroll-margin` on what stands in the header and in `main` only.
   - Test: consent.test.tsx holds the rule, and KWS2 stops when the focus in the question moves the page. With the old rule put back, KWS2 stops with "the focus in the question moves /design-1-en/, 390 px, by 29 px".
2. **Low: `/_s/c` contradicted itself.** With the browser's signal, in the mode `pages` or without the feature, it said "You can still allow it for this website here" above a form that offers only "Refuse". The sentence of the signal now stands only where a yes can be given. Two assertions added for each of `link` and null.
3. **Low: the privacy text promised more than is kept.** `legal.visits.time` ended with "After that only totals are left". The row of an enquiry, a booking or a purchase (`tenant.site_outcomes`) stays, and so do the steps of Q45.315. The end of the paragraph is now:
   - English: "Of your visits only totals are left after that, in which nobody can be recognised. With an enquiry, a booking or a purchase it stays noted that it came through this website."
   - Swedish: "Av dina besök finns därefter bara summor kvar, där ingen kan kännas igen. Vid en förfrågan, en bokning eller ett köp står det kvar att det kom via webbplatsen."
   - Arabic says the same. The table in the builder's report has the old sentence.

## Run

- `pnpm test packages/site`, the three named server test files and `tools/kpi/test`: 104 files, 3,136 tests passed. Afterwards only a comment in css.ts was reflowed; then `packages/site` again (43 files, 1,533 tests) and lint.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok each.
- `pnpm build:site-script`: ok, 461 bytes. `KWS_STEP=TWS3S03 node tools/kpi/sites.mjs --only KWS1,KWS2 --gate`: exit 0. KWS1: 100 points, heaviest page 8,276 bytes. KWS2: 0 violations on 150 pages, the question shown on 19.
- **Bytes without the feature:** 288 pages (examples and showcases, each language, public and preview) rendered from the commit before the step and from the present code with `visits` null: the same hashes. The one style sheet does change, as Deviation 2 of the builder says.
- **Keyboard**, in Chromium, with "Choose" open: forwards and backwards through the front pages of the three example sites, English and Arabic, at 320, 390, 640 x 400 and 1,280 px. Nothing with the focus lay wholly under the question, and a few things partly. Going forwards, the page did not move between two stops inside the question. Going backwards at 640 x 400 it moved a few times.
- **By eye**, one example site at 320 px (en, sv, ar), 640 x 400 (en) and 1,280 px (en, ar): the three buttons are alike and on one line, and all in view with "Choose" closed.

Not run: `pnpm verify` and the list under "After the review", as the brief says. Not tried: Firefox, Safari, a screen reader, and 320 px at 200 %.

## Only read

- `visitsOf` and `siteBase` to all callers: only pages.ts passes a value, the preview leaves it null. `visits` is in the key of a kept page.
- The hidden fields against `DOOR_FIELDS`, `openDoor` and `askAgain`; the confirm page repeats the words as sent, escaped, and never offers a ticket of its own.
- Hostile documents: section ids carry the prefix `s-`, so none can take `visits-title` or `visits-link`. The question lies above the header and the parts.

## Left as it is

- A company can name a page of its own "Cookie choices" and link it in the footer beside ours. Nothing in the document model prevents it; ours is always there and always last.
- A yes that no longer holds reads "You have not answered yet" on `/_s/c`. The cookie ends at the same age, so this shows only after `WORDING` is raised.
- `legal.visits.what` names consent as the ground also for countries where nobody is asked; `legal.visits.unasked` says what happens there. This is a wording for the owner.
- The Arabic texts, the new sentence included, were read by nobody who speaks the language.

Verify: exit 0, code 746c3a55d911ff5a, 4547 s, 2027-01-01 09:40 UTC, 2 commands of the brief, in more than one run
