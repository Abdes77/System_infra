# TUI08S12b, formal review (24 December 2026)

No frozen contract file changed. The full verify was not run here: one verify covers all steps after the join.

## Found and repaired
1. **Could:** "Go to billing" in the read-only banner was 32 px high at phone width; 44 px now (QU08.16), held by a component test.

The repairs of the early review are kept. The open point of the notes is done in the joined tree: after an ended trial a member reads "Ask ... to add a payment", with and without a known payer.

## Removals (each undone, each red)
A trial with a card counted as ended; `pastDueSince` not first; no waiting for the first answer; `isFetchedAfterMount`; `aria-atomic`; the app's client; asking again after 30 s; the texts without a date; both texts on whom to ask after a trial; the toast's reason; the 44 px.

## Run
`read-only-banner.test.tsx`; `nonpayment.spec.ts` unchanged (3 passed); a real trial that ended a day ago, seen by the billing user at 1440 and 390 px: the banner on the first page and on `/billing` names the trial and the day the workspace closes, and no failed payment. The pictures of the first page (1440, ar-XB) and of `/billing` (390, en) were looked at; the banner's button on a phone was not looked at again after its repair.

## Not run
`pnpm bundle:report` (first load), `packages/i18n` tests.

## Open
`records.chat.error.readOnly` (another track) still speaks of a payment after an ended trial.
