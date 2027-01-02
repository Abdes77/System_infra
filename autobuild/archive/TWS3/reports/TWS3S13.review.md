VERDICT: PASS, with repairs. **Code was changed, also in the second try, so neither GitHub's run on 0ba5c1554e nor the one on c1847c493c (53285373695) is a green run of the final code: a run on the commit that carries this second try is needed.** Changed outside autobuild/ and docs/: apps/client/src/views/websites/ForgetDrawer.tsx, apps/client/test/website-visitors.test.tsx, e2e/site-visits.spec.ts, packages/i18n/locales/en.json and ar-XB.json. In docs/: one line at the end of DECISIONS.md. No frozen contract file and none of the closed paths was changed.

# Review of TWS3S13: the question before a visitor is forgotten, the allow line, the findings

## Found and repaired

1. **Medium: "Yes, forget" could be pressed before the question said whom it is about.** While the record was read, or when the read had failed, two leads of one name looked the same, and forgetting cannot be undone. The decision to leave the button usable was wrong. The button now waits until the record and its name were read. When the read failed, the question offers "Try again". This keeps nobody from a duty to forget: `siteVisitors.forget` reads the record by the same `store.get` as `records.get` and refuses when it cannot. A new line in docs/DECISIONS.md takes the old one back; "Deviations", second point, of TWS3S13.md no longer holds. Tests: reading, failed, tried again, name not read yet.
2. **Low: the question asked for something impossible.** With no address, no phone and no page it said "Open the record and look at it first" and then that there is no link. That sentence now stands only where there is a link. Test added.
3. **Low: a claim the page cannot know.** "No page you can open shows this kind of record" is untrue where a page only lists such records: the record opener looks for a page with the details of one record. The text is now "There is no page with this record that could be linked here. Make sure in another way that it is the right one." The browser test compares with the new words; it checks no less than before.

## Second try

The gate failed first because it was asked before GitHub's run had ended. That run (53285373695, on c1847c493c) then ended red for one test: packages/server/test/ai/model-callers.test.ts, "are the ones listed". It looks in all sources for the names of the functions that call a model, and the text key `visitors.forget.askText` has the name of one of them (`askText`). No model is called there. The key is now `visitors.forget.askBody`, as the chat's settings already name such a text; it is changed in en.json, by `pnpm i18n:test-language` in ar-XB.json, and in ForgetDrawer.tsx, its only use. The words are the same. The test and its list were not touched. My first review missed it: I had run the step's tests, not this guard.

Other guards that read the sources by a pattern: I searched for test files that list files and name the apps, and ran the 59 found: all passed. With `--only check` none of them objects to the files of this step or of TWS3S13F. The search was by pattern too, so GitHub's run has the last word.

## Left as it is

- **The wrong one of two leads can still be taken in one case:** same name, no address and no phone to show, and no page for the kind. The question says so and leaves it to the person. Blocking it would make forgetting impossible there. The case is not rare: the CRM template has no page for a lead at all, so for leads there is never a link, only address and phone. A page for the lead in `templates/crm` would close it; that is not this step's.
- On a phone (`.tmp/TWS3S13-question-390.png`) the lines of address, phone and link are not in one line with each other. Looks only, not changed.

## Judged

- **Hidden fields:** none is shown. `config.resolved` gives only the fields the person may see, the record store removes hidden values from the row, and the question shows only what is in both. The text for "none" says "can be shown" and so does not tell that a field is hidden. Read in the code; the unit test proves the part of the page alone.
- **The line in blocks-first-allow.json is true and its reason good:** `packages/module-registry` holds no view of a website's figures, and TBLK12 is not finished. `ceiling.route` is 75 and exactly 75 lines of kind `route` name a track (98 lines, 23 stay). Counted, and the check agrees.
- **FINDINGS:** TWS3-F2 is true (`table-container` has `overflow-x-auto` and no `tabIndex`). TWS3-F3 agrees with `assertSpan` of the server.
- **github-green.sh** (read only): it takes a green run only on the same files outside autobuild/, or on a later commit of this branch that holds the state. So the run on 0ba5c1554e cannot stand for the code after this review. It does not itself look whether jobs of a run were skipped.
- Spot checks of TWS3S13F.review.md against the code: the 0 that speaks of the record, the sentence on the proof of the answers, and `needs: 'sites.core'` are there.

## Run

On the final code, after the rename:

- `pnpm test packages/server/test/ai/model-callers.test.ts apps/client/test/website-visitors.test.tsx packages/i18n`: 3 files, 54 tests passed.
- The 59 guards named above: 1850 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.

In the first try, before the rename:

- `pnpm test apps/client/test/website-visitors.test.tsx packages/server/test/sites/reasons.test.ts packages/server/test/shell packages/i18n`: 13 files, 226 tests passed.
- `pnpm test:e2e e2e/site-visits.spec.ts`: 1 passed (1.5 min). Not run again: the words on the page are the same.

## Not run

`pnpm verify`, `pnpm test:a11y`, the package tests and the KPIs, as ordered. The question while reading and after a failed read was seen by the unit tests alone, not in a browser; no new pictures were made.

KPIs: exit 0, code 96c7571ec27843a1, 741 s, 2027-01-02 11:40 UTC, 1 commands of the brief
