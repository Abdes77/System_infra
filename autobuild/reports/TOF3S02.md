STATUS: DONE

# TOF3S02 · Running trials and figures on staff's page of offers

On `/trials` staff see beside each offer who signed up, which companies there are and which pay, and on a second view every running trial with its last day, the nearest first, with a way to the customer.

## What was added

- `routes/trials/running.tsx`: company, plan, offer and version, card, last day, days left; pages of 50 with "Show more"; filters by offer and card.
- `routes/trials/figures.tsx`: the three numbers of an offer in the list and of each version in its drawer.
- `routes/trials/filter-pills.tsx`: the pills of `page.tsx`, moved out, because both views use them.
- `page.tsx`: the switch of the two views; "Running trials" in the row of an offer. `queries.ts`: `view`, `offer` and `card` in the address, the two questions, the days left.
- Texts in `en.json` and the test language.

NOT FROM BLOCKS: /trials: a staff page over all companies that exists as a hand-coded page; this step adds two sections.

Red first: apps/admin/test/trials.test.tsx: five cases named the buttons and the alerts of the page as it was, before the new ones were added to them. `trials-running.test.tsx` was written beside the code.

## Rules

- **The list never waits for the numbers.** They are asked for once, when it is there, for all offers. On their way: "…", and "Being counted" for a screen reader. Failed: a dash with the reason, and "Try again" under the table.
- **The address** holds the view and both filters; Back leads from one view to the other. What is no id or no answer is dropped.
- **Days left** go by the calendar of UTC, in which the last day is shown: "Ends today", "1 day left", "Over, closing soon".
- **An offer without an end** has no running trials, and the view says so.
- **After "Show more"** the focus is on the first new company.

## Deviations

- **`offer-form.tsx` got two lines:** the numbers per version stand in the drawer, which is that file.
- **The view switch is the page's own pills**, not the tabs of another page: those are links between pages.
- **The browser journey** of `plans-billing.spec.ts` finds the company, because that one makes it; `plans-offers.spec.ts` reads the numbers of a new offer.

Browser time: 2.5 s (the running trials 2.4 s, scanned at both widths and in both languages)

Deploy: nothing. The procedures are those of TOF3S01.

Not verified: how staff read the three words without having been told; the sentence under the table says how is counted.

## Closing block

```ts
/trials?view=running&offer=<family>&card=yes|no
figuresQuery(), runningQuery(search), daysLeft(lastDay, now), offersFilter(search)
<VersionFigures row={OfferRow} /> <FigureCells figures failed /> <FigureHeads /> <FiguresNote failed retry />
```
