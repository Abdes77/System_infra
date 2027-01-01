Verdict: **changes needed** (2 MUST, 3 SHOULD)

# Review of TOF1S08a

Independent review of `af84464baa`. The code was judged, not the report.

## Read

- The brief, the report, `docs/design/part-42.md` 3.4, 4.3, 4.5 and 5
- The contract (`trialOfferSchema`, `trialOfferSaveInputSchema`, `trials.offers.*`), `packages/server-admin/src/procedures/trials.ts`, `row-version.ts`
- All of `apps/admin/src/routes/trials/`, the parts of `views/page-parts.tsx` the page uses, both test files, the change of the browser suite, the texts

## Ran

- `pnpm test apps/admin/test/trials`: exit 0, 3 files, 113 tests
- A scratch test of six cases with the stand-in of `trials-versions.test.tsx`, deleted again. Its results are the findings marked "seen".
- Both catalogues have the same keys.

## MUST

1. **What was typed is dropped after `stale`, and the page says "saved"** (`offer-form.tsx:154`, 404-407; `offer-fields.tsx:113-122`). Seen. The choices and their fields (`noEnd` and `days`; `allKinds` and `recordTypes`) are merged one by one.
   - Someone types 45 days while a colleague saves "No end". The form then shows "No end", the 45 is hidden and no line tells of the change. The page says "Save again to keep what you typed"; the next save sends `days: null` and says "is saved".
   - The same with a kind that was added while a colleague chose "All kinds". There the help says "Saved by someone else now: nothing", where it is "All kinds".
   - The brief: "What staff type is never lost by a refusal." A choice and its fields should be kept or replaced together, and the line should name the newest choice. Needs a test for both pairs.
2. **A draft that a colleague published meanwhile leaves the form in a dead end** (`offer-form.tsx:154-159`, 167, 264, 321-376). Seen. Someone types another code, address or plan, or chooses another kind of offer, in a draft; a colleague publishes it; the save is `stale`.
   - The field is now locked but holds the typed value, not the stored one, under "This is fixed since the offer was published".
   - The next save is refused (`immutable`), the field cannot be changed, and "Take the newest values" is gone after that save. Only "Cancel" is left, which drops everything else that was typed.
   - For the kind of offer the refusal has no place at its field either: `scope` is not in `drawn` (785) and its group shows no error.
   - When the newest offer is published, these four fields should take the stored values, with a line that says so, and the rest stay as typed. Needs a test.

## SHOULD

3. **A new draft can be stored twice** (`offer-form.tsx:120-133`, 186). Seen. When the answer to "Save as draft" is lost though it was stored, the page says "The change was not saved. Try again"; the second press makes a second draft with the same code. Before this step the second save was refused with `code_taken`; for drafts the server does not check that. After an unsure save of a new offer, read the list anew and say that it may be stored already.
4. **With a filter, "Earlier versions" can lack the newest earlier one** (`offer-form.tsx:104`). Seen. The drawer uses the unfiltered list, which is never read again while it is kept, even when the filtered table is newer. After a colleague's save the version just replaced is missing and cannot be offered again; the choice of what follows is old too. Read it anew at each opening.
5. **The refusal `no_export` can name the wrong cause** (`en.json`, `trialsPage.issue.days.no_export`). The server also answers it when the plan has the export and the offer switches `records.csv` off. Staff then read "The plan has no export" and look at the plan, while the tick is in the same form. The sentence is the brief's; add that the export may be off in this offer.

## NOTE

6. When the unfiltered list cannot be loaded, the section of earlier versions is missing without a word; with "No end" nothing in the drawer says it (`offer-form.tsx:457`, 524).
7. The test "an older list that arrives after it" covers a save under another id, but no test has an older list arriving after `stale`. By reading, `storeOffer` handles it.
8. The tests of the refusals give the same answer whatever is sent, so they prove the place of the text and not that the page can reach it. That is how 1 and 2 were missed.

## Found in order

- What is sent for each end, card, kinds and what follows agrees with the contract; hidden values are not sent. `makesVersion` agrees with the server's `offerContent`, also for an old offer without its guards and for an offer of an older server.
- One row an offer after a new version, a version offered again, an end and `stale`.
- Double sends: both buttons share one guard, and the question has its own.
- `support` can press nothing that changes; a draft has no link.
- `FormDrawer` without the three new settings draws as before, but for a footer that may wrap.
- Texts come from the catalogue, no left or right classes, no colours outside the tokens, no special offer named in code.
- The changed tests in `trials.test.tsx` are not weaker: each new expectation is the brief's.

## Not looked at

No browser was started: 360 px, both directions, focus during the fading of a real dialog and the browser time are judged from code and the report only. No whole verify, no lint or type check, no run against a real server or database.
