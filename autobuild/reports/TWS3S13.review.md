VERDICT: PASS, with repairs. **Code was changed, so GitHub's run on 0ba5c1554e does not prove the final code: a run on the commit that carries this review is needed.** Changed outside autobuild/ and docs/: apps/client/src/views/websites/ForgetDrawer.tsx, apps/client/test/website-visitors.test.tsx, e2e/site-visits.spec.ts, packages/i18n/locales/en.json and ar-XB.json. In docs/: one line at the end of DECISIONS.md. No frozen contract file and none of the closed paths was changed.

# Review of TWS3S13: the question before a visitor is forgotten, the allow line, the findings

## Found and repaired

1. **Medium: "Yes, forget" could be pressed before the question said whom it is about.** While the record was read, or when the read had failed, two leads of one name looked the same, and forgetting cannot be undone. The decision to leave the button usable was wrong. The button now waits until the record and its name were read. When the read failed, the question offers "Try again". This keeps nobody from a duty to forget: `siteVisitors.forget` reads the record by the same `store.get` as `records.get` and refuses when it cannot. A new line in docs/DECISIONS.md takes the old one back; "Deviations", second point, of TWS3S13.md no longer holds. Tests: reading, failed, tried again, name not read yet.
2. **Low: the question asked for something impossible.** With no address, no phone and no page it said "Open the record and look at it first" and then that there is no link. That sentence now stands only where there is a link. Test added.
3. **Low: a claim the page cannot know.** "No page you can open shows this kind of record" is untrue where a page only lists such records: the record opener looks for a page with the details of one record. The text is now "There is no page with this record that could be linked here. Make sure in another way that it is the right one." The browser test compares with the new words; it checks no less than before.

## Left as it is

- **The wrong one of two leads can still be taken in one case:** same name, no address and no phone to show, and no page for the kind. The question says so and leaves it to the person. Blocking it would make forgetting impossible there. The case is not rare: the CRM template has no page for a lead at all, so for leads there is never a link, only address and phone. A page for the lead in `templates/crm` would close it; that is not this step's.
- On a phone (`.tmp/TWS3S13-question-390.png`) the lines of address, phone and link are not in one line with each other. Looks only, not changed.

## Judged

- **Hidden fields:** none is shown. `config.resolved` gives only the fields the person may see, the record store removes hidden values from the row, and the question shows only what is in both. The text for "none" says "can be shown" and so does not tell that a field is hidden. Read in the code; the unit test proves the part of the page alone.
- **The line in blocks-first-allow.json is true and its reason good:** `packages/module-registry` holds no view of a website's figures, and TBLK12 is not finished. `ceiling.route` is 75 and exactly 75 lines of kind `route` name a track (98 lines, 23 stay). Counted, and the check agrees.
- **FINDINGS:** TWS3-F2 is true (`table-container` has `overflow-x-auto` and no `tabIndex`). TWS3-F3 agrees with `assertSpan` of the server.
- **github-green.sh** (read only): it takes a green run only on the same files outside autobuild/, or on a later commit of this branch that holds the state. So the run on 0ba5c1554e cannot stand for the code after this review. It does not itself look whether jobs of a run were skipped.
- Spot checks of TWS3S13F.review.md against the code: the 0 that speaks of the record, the sentence on the proof of the answers, and `needs: 'sites.core'` are there.

## Run, on the final code

- `pnpm test apps/client/test/website-visitors.test.tsx packages/server/test/sites/reasons.test.ts packages/server/test/shell packages/i18n`: 13 files, 226 tests passed.
- `pnpm test:e2e e2e/site-visits.spec.ts`: 1 passed (1.5 min).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.

## Not run

`pnpm verify`, `pnpm test:a11y`, the package tests and the KPIs, as ordered. The question while reading and after a failed read was seen by the unit tests alone, not in a browser; no new pictures were made.

KPIs: exit 0, code 13b33b4aaf023059, 681 s, 2027-01-02 10:45 UTC, 1 commands of the brief
