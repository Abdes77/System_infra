VERDICT: PASS
Changed outside autobuild/ and docs/: yes (apps/client/src/views/websites/Figures.tsx and visitors.tsx, apps/client/test/website-visitors.test.tsx, packages/i18n/locales/en.json and ar-XB.json). In docs/: one line at the end of DECISIONS.md.

# Review of TWS3S13 F: the screen *Website visitors*

`node tools/verify.mjs --only check` is still red, for `blocks-first` alone: the known line in `tools/checks/blocks-first-allow.json`, which is closed to this step. The step cannot close before the join adds it.

## Found and repaired

1. **Medium: "0 visitors" was said of the person, but is true of the chosen record only.** `forgetVisitorsOf` looks for outcomes that name this one record. Whoever picks the contact instead of the lead got "No visit belongs to this person" and could have told that person so. The text now speaks of the record and says to choose another record of the person as well.
2. **Medium: *Forget a visitor* did not say that the proof of the answers stays.** It said that everything kept about the visitor is deleted; `tenant.site_consents` keeps its rows, and one more is added (`on_request`). The drawer now names this beside the record and the sums.
3. **Low to medium: two sentences were untrue for somebody who said yes first and no later.** Their earlier visits stay in the sums (`takeBack` does not touch `site_days`). "Whoever refused is left out" and "Whoever said no is in no other number of visits" now speak of visits after the no.
4. **Low: with too few visits the advice could not be followed.** "A longer time may show more" also stood with 90 days chosen, the longest there is, and on the first busy day, where only waiting helps. The text says "days that are over"; the advice is a longer time or another day, and with 90 days another day alone. Test added. It still says nothing of what was left out.
5. **Low: two websites of one name were the same choice twice** (the database allows equal names). They now have their addresses beside the name. Test added.
6. **Low: "Parts seen" was explained nowhere.** One sentence in the help of the table.

The changes of words alone (1, 2, 3, 6) have no test of their own beyond those that compare the page with the catalog.

## Judged and left as it is

- **NOT FROM BLOCKS: the reason holds.** `packages/module-registry` is there, but declares no view of a website's figures. One would need a procedure `views.*` in packages/api-contract, closed to this step, and the totals and the details are of different days. The page uses existing parts (`PageFrame`, `FormDrawer`, `Rows`, `RecordPicker`).
- **Versions are never added up**: one line for each page and version. Pages of one title are told apart by their keys.
- **`told`** stands in the heading, with one fixed sentence of why. With `tooFew` no zeros are shown as figures.
- **Access**: entry, page and loader ask for the same right and features, and the server checks the right and `sites.tracking` again. The added `needs: 'sites.core'` is right, for the page lists the websites.
- **The tests are honest**: the unit tests use the real catalog against a fake API; the browser test compares the page with the rows of the database and looks after the forgetting that nothing of the visitor is left. It does not see the details (fewer than 5 visits on a day that is over); only the unit tests and the pictures do.

## Run

- `pnpm test apps/client/test/website-visitors.test.tsx packages/server/test/sites/reasons.test.ts packages/server/test/shell packages/i18n`: 13 files, 218 tests, passed.
- `pnpm test:e2e e2e/site-visits.spec.ts` with my changes: 1 passed (1.4 min), with the axe scans of the page and the drawer.
- `.tmp/zz-shots.spec.ts`: 1 passed. It made the pictures again, in `.tmp/TWS3S13-*.png`. Measured: nothing runs over sideways in any state, wide and 390 px. I looked at right to left (wide), no visit (390 px) and the drawer (wide) after my changes, and at the figures (wide and 390 px) and the drawer (390 px) before them. `e2e/zz-shots.spec.ts` is taken out again.
- `--only typecheck`: ok. `--only lint`: first red for the form of one line of mine; repaired, then ok, and the page's unit tests ran once more (33 passed). Only the form of that line changed after the browser test and the typecheck.
- `--only check`: red for `blocks-first` alone, as above.
- The accessibility suite was not mine: `.tmp/s13-a11y.log` says 93 passed in 10.3 min. I changed the texts while it ran; this page is not in its list.

## Only read

`figures.ts`, `forget.ts`, `back.ts`, `outcomes.ts`, `days.ts`, `keep.ts` and the procedures, against the words of the page; the use by keyboard and screen reader (the markup, `RecordPicker`, `FormDrawer`), beyond axe and the focus cases of the unit tests. Not tried: a year of real data, a real screen reader. A list of 200 lines was not drawn.

## Left for others

1. The line in `tools/checks/blocks-first-allow.json` with its ceiling (text in TWS3S13F.md, "For the join").
2. `RecordPicker` and the question show a record's name alone: two leads of one name cannot be told apart before one is forgotten. This belongs to packages/blocks.
3. A table wider than its box (a narrow tablet) scrolls in `Table` of `@erp/ui`, whose box has no `tabIndex`: in a browser that does not make such boxes focusable by itself the keyboard cannot scroll it. It concerns every table of the product.
