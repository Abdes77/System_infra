# TOF3S02 · independent review

The reviewer did not see the work. Read: the brief, Q42.301 and Q42.302, the contract and the server of `trials.running` and `trials.offers.figures`, the route `/trials` with its tests, `views/page-parts.tsx`, `views/care/keep-focus.tsx`, the customer's billing page (`apps/client/src/views/billing/trial.tsx`), the customer's billing tab of staff, then the report.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: none. The page does what the brief asks. One comment said something about the customer's page that is not so, and the day followed it; an offer without numbers was "being counted" for ever.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | should | The last day was shown by the calendar of UTC, "as the customer's page says it". The customer's page shows it in the zone of the browser, and so does the customer's tab to which the row leads. Around midnight staff and customer read two different days. | Day and days left go by the reader's own zone. Test in the zone of Auckland, also over the change of the clocks; red with either of the two in UTC. |
| 2 | should | An answer without one of the offers left "…" and "Being counted" for ever, with no way out. | Once the answer is there, a dash with the reason, and "Try again". The same for a version in the drawer. Test. |
| 3 | should | `pnpm check` was red (`no-crm-code`): the catalog key `trialsPage.company`. | The key is `trialsPage.customer`. The text is the same. |
| 3a | should | `page-data.test.tsx` was red: its two equal cases "the filters in the address of /trials" list every pressed pill, and the switch of the views is one now. The report did not say it. | Both expect the view as well, and everything they expected before. The fake of the file knows the new question, and the page asks it once. |
| 4 | should | The sentence under the table said "those of them that pay now"; a company with an overdue payment counts too. | The text says so, in shorter sentences. |
| 5 | should | "Running trials" in a row and "Show all running trials" go away when they are pressed, and the focus was on nothing. | It goes to the switch of the views, and to the filter of offers. Tests. |
| 6 | should (test) | `trials.test.tsx` "days 0 and 91 are refused at the field" was red in about one of fifteen runs of the file, more often on a busy machine. A question that closes gives the focus back to its button a moment later, also when a refused field got it in between. The code is older than this step. | One line in `views/page-parts.tsx`: a refused field keeps the focus. A test that is red every time without it; then 18 runs of the group without a red one. |
| 7 | should (test) | These changes of the code left the tests green: no focus after "Show more" while more pages follow; filters of the running trials taken for filters of the offers; numbers asked for without an offer; each filter a step for Back; an old card filter taken along from a row; "has no end" said of an offer of which one version has one; the numbers of an offer looked up by its shown version. The new question after a save was not tested either. | Tests added; each is red now. |
| 8 | small | A trial that ended earlier today was "Ends today", and one of a day before "Over, closing soon". The server lists such a one only when it has a card and the payment is on its way: nothing closes. | "Has ended" for both. Test. |
| 9 | small | When a later question failed, the page said that the numbers could not be read, and they stood there. | It says that they may be out of date. Test. |
| 10 | small | The drawer named versions by their date, the running trials by number. A company with two versions counts at each in the drawer and once in the list, which nothing said. | The drawer has number and date, and a sentence. Test. |
| 11 | small | An address with the offer of a draft showed "All offers" although it was filtered. | The draft is then in the select. Test. |
| 12 | small | Opening the drawer counted over all companies again. | It uses the answer of the list; only what failed is asked for again. Test. |
| 13 | small | On a phone a trial without a last day had the label "Time left" with nothing after it. | No label there. Test. |
| 14 | small | The fixture of `trials.test.tsx` answered that no offer has numbers, which the server never does. | It answers for every stored offer. |
| 15 | small | The customer's page and the customer's tab round the days up by the hour, this page counts days of the calendar. Their number can be one higher. | Left: in a list by last day, two trials of the same day must not say 1 and 2. It is in the report. Making all three the same belongs to a step that owns those pages. |
| 16 | small | On entry the route waits for the offers and the plans before it draws, also for the running trials. When they fail, the trials are there; when they never answer, nothing is drawn. | Left: it is how every route here loads. The comment that said otherwise is changed. |
| 17 | small | "Used" and "Signed up" stand beside each other and can differ: one counts places taken, the other signups begun. | Left: "Used" is older and says of how many. |

## Answers

- **The three numbers:** yes, with the new text. Whether staff read it so without being told is not tested with people.
- **Figures that never come, come late or lack an offer:** the list stands and works. Never: "…" stays. Late: they appear. Failed or lacking: a dash, the reason, "Try again".
- **Reload and a shared address:** view, offer and card are read from the address and asked of the server; what is no id or no answer is dropped. Back changes the view, not a filter.
- **Keyboard, screen reader, 360 px, right to left:** the browser journey scans the running trials at both widths and in both languages. The table has its name, each row a header cell.
- **A colour, a side, an English word:** none in the code.
- **The shell's first load:** `router.tsx` imports only `queries.ts`; the new files hang on the page, which loads with its route.
- **The changed tests of before:** only the new buttons and the new question of the fake were added. None was weakened. One that had to change was missed (finding 3a).
- **The deviations:** right, all three. The pills are buttons of one page with `aria-pressed`, and the tabs elsewhere are links.

## Files changed by the review

- `apps/admin/src/routes/trials/{figures,running,page,queries}.ts(x)`, `apps/admin/src/views/page-parts.tsx`
- `packages/i18n/locales/en.json`, `ar-XB.json`
- `apps/admin/test/{trials,trials-running,trials-versions,page-parts,page-data}.test.tsx`
- `autobuild/reports/TOF3S02.md`

## What was run

- `npx vitest run apps/admin/test/trials`: green as delivered, also in the zones of Auckland and Los Angeles. 17 changes of one condition each, made in the files and put back: 7 stayed green at first (finding 7), and all 17 are red with the tests as they are now.
- `pnpm test:e2e e2e/admin/plans-billing.spec.ts`: passed, the running trials in 1.6 s. `pnpm test:e2e e2e/admin/plans-offers.spec.ts`: passed.
- On the final code: `npx vitest run apps/admin packages/i18n`: 68 files, 2063 tests passed. `tsc` of `apps/admin`, `npx biome check apps/admin e2e/admin packages/i18n` and `pnpm check`: each exit 0. After that only the fake of `page-data.test.tsx` was changed, and that file, `tsc` and biome were run again.

Not run: the whole `pnpm verify`, which this step does not run. Nothing went online.

## The frozen file

No frozen contract file was changed.
