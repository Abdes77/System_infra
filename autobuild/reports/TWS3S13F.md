STATUS: DONE

# TWS3S13 F: the screen *Website visitors*

Built by chain F's second machine for chain E on `claude/final-build-tws3-s13-f`, from 4ece76378.

NOT FROM BLOCKS: Website visitors: `packages/module-registry` is there, but holds no view of a website's figures; one needs a procedure `views.*` in packages/api-contract and a declaration in the registry, both closed to this step, and no block draws sums that belong to two different stretches of days with their reasons beside them.

## Done when

See "Checks" at the end for each command and its result.

- **The page shows the visits of the browser test, passes axe, and *Forget a visitor* works for a lead** with an outcome from `seedOutcome` (`e2e/db.ts`): the last step of the case in `e2e/site-visits.spec.ts`. It scans the page and the open drawer.
- **Unit tests:** `apps/client/test/website-visitors.test.tsx` (each state, one call for each choice, refusals in words, `forget` with its question and outcome, no right, support session).
- **Accessibility:** the page is scanned in the browser test, not in `e2e/a11y`: the suite has no seconds left.
- **Pictures** (not committed): `.tmp/TWS3S13-figures-wide.png`, `-figures-390.png`, `-no-visit-*.png`, `-no-site-*.png`, `-forget-*.png`, `-figures-rtl-*.png`. Seen and repaired: names of pages broke inside words; days changed places in a heading from right to left.

## Used:

`PageFrame`, `PageStateView`, `FormDrawer`, `Rows` (currencies), `RecordPicker`, `useLabels`, `useReturnFocus`, `SELECT_CLASS`, `ownWork`, `loadFresh`, `chunkPending`, `siteReason`. Nothing copied, no package added.

## Deviations:

- The menu entry also `needs: 'sites.core'` (docs/DECISIONS.md): the page lists the websites with `sites.list`.
- The answers of visitors are shown as a card of numbers beside the sentence of whom the figures leave out; with `tooFew` the sentence stands alone, because zeros would be no figures.
- Without the right the page is the not-found page, as everywhere in the client. Who loses it while the page is open is told which right is missing.
- `removeSite` (`e2e/db.ts`) also deletes the outcomes of the website: they name it by a foreign key.

## Skipped:

None of a live kind. Not run, as ordered: the whole `pnpm verify`, the two gates that ask GitHub and the KPIs.

## For the chain session:

1. **`tools/checks/blocks-first-allow.json`** (closed to this step). `--only check` is red until it has, after the line of `client /signup/done`, this line, and `"ceiling"."route"` goes from 74 to 75:

   ```json
   {
     "kind": "route",
     "name": "client /websites/visitors",
     "reason": "How a website is used, in sums with one table, and forgetting a person's visits: a block cannot read these figures yet; figures and a list on a view, with an operation, replace it.",
     "track": "TBLK12",
     "added": "TWS3"
   }
   ```
2. The gate of plan.json reads `autobuild/reports/TWS3S13.md` and `TWS3S13.review.md`; these reports are named `TWS3S13F`. Taking over the step means writing those two.
3. A device whose clock is ahead asks for a day that has not begun (`to: in_future`); the page says so. An answer of the server for "the last N days" would spare it.
