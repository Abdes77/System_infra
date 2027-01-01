# Review of TUI08S06 (62981ca38..d5a7cb532)

Three problems in product code found and repaired, the first of them serious, and gaps in the tests filled.

**Full verify after this change: not run, still open.** Product code changed, so the step waits for a new full verify. This report deliberately has no line of the form the gate looks for. The line in `TUI08S06.md` rests on the ruling in `TUI08S05.review.md` ("The full verify after the review") and covers the step as built, not these repairs.

## Found and changed

1. **High: every offer made on the page switched off the platform's protection against abuse of a trial.** The columns `features_off` and `limits` of `platform.trial_offers` have defaults (0640_billing_plans.sql, part-06.md 2.15): `domains.custom` off, `email.external` 0 (no mail to outside addresses), 200,000 AI tokens a month, 1 GiB of files, 60 requests a minute per API key. The server uses them only for a field that is left out. The form sends every field, as the brief asks, but began empty, so it sent `featuresOff: []` and `limits: {}`: a free trial from such an offer had the plan's full allowances and could send mail to anyone. Nothing on the page said so. Now a new offer starts with these defaults, shown and changeable (`TRIAL_DEFAULTS` in `queries.ts`); a test compares them with the migration. My early review read this contract and missed it.
   Two expectations of existing cases were changed, because they held the fault: the empty `featuresOff` and `limits` of a new offer in "each kind has its own field only..." and the two lists in "a campaign with everything filled in...".
2. **Medium: a trial limit of 0 was not explained.** For most limits 0 means "no limit" or the default, not "none" (found in S05), and a trial's limit is laid over the plan's, so 0 AI tokens gives a trial unlimited AI. The fields now say what 0 does, with the same `zeroHelp` as the plan page.
3. **Low: the drawer and the question stood beside each other under the same React key** (both count from 1). The browser logged "two children with the same key" once both had been opened. Each now has a key of its own.

`trials.test.tsx` has 7 new cases (50 in all) and one more expectation in an old one. Two lines added to `docs/DECISIONS.md`. No catalog text, frozen contract file or `protect` path changed; nothing copied from elsewhere.

## Compared with the early review

My repairs were kept: the second filter, the list that answers late, the plans asked for again, "only the path is copied", and the router case for the filters in `page-data.test.tsx`. New since then and read in full: "Expired" and "Used up" (boundaries equal to `trial_offer_resolve`), `mutateAsync` in the save and the end, the late-body guard in `staff-page.tsx`, one case per page in `page-data.test.tsx`.

`git hash-object` against ed3991837: `routes/trials/**`, both trials tests, `staff-page.tsx`, `page-parts.tsx`, `limit-names.ts` and `plans/queries.ts` were identical before my change.

## Run

- Step's own tests, before my change: 3 files, 102 passed.
- After it: `pnpm test --project browser apps/admin --maxWorkers=1`: 17 files, 357 passed. `pnpm test packages/i18n --maxWorkers=1`: 9 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `ECONNREFUSED` on port 3000 still appears in the log: `page-data.test.tsx` draws the real `Root`, which asks for `/api/design/default`; the code catches it. Not this step's.
- A look in Chromium at 1440 and 390 px, English and ar-XB, with a faked API and before repair 3: list, drawer, its limits, the question. No serious or critical axe finding, no sideways scrolling of the page, controls 44 px high at 390 px, right to left in order. The copied link was read back from the clipboard with its plan. Server stopped.

## Parts removed one at a time

Tried on the code with repairs 1 and 2, each restored and compared by checksum. Red:

| Removed | Cases that caught it |
|---|---|
| words of a refusal; `code_taken` and `plan_offer_exists` at the field; a refused limit at its row | the refusal cases, stale |
| the question before an end; the refusal in it | asks first and the end cases; sends one call |
| the version; the opened version replaced by another | sends every field; stale |
| typed text kept after `stale`; the newest values read | stale (two cases) |
| the moment sent as ISO; its seconds kept; the zone in the list; a moment typed in part | everything filled in; sends every field; the list; what is no number |
| empty "most uses" as null | sends every field; each kind |
| trial defaults; what 0 does | starts with what the server holds back; says at a limit what 0 does |
| page permission; `plans.write` for buttons; read-only form; ended is read-only | read-only; an ended offer |
| the other kind's code left out; kind fixed on a change | each kind; sends every field |
| plan in the link; a late clipboard answer silent | the signup link cases |
| retired plan left out; "Expired"; "Used up" | everything filled in; the boundaries of signup |
| a late list asked for again; the filter in the loader | two late-list cases; the router case |
| focus at an added limit | everything filled in |
| own key of the question | keys of their own |

Green at first, red with a new case or expectation: the end shown in local time (the tests ran in UTC, so nothing could see it; the new case sets New York), the focus after a limit is removed, "Take the newest values", the refusal dropped when the kind changes.

**Still green:** `mutate` in place of `mutateAsync` for the end and for the save. No fault could be shown without it: `busy` alone already holds the second click. It does no harm and stays.

## Only read

- Callers: `trials.offers.list`, `save` and `end` are called by `/trials` only (its loader and its page); `plans.list` also by `/plans`. `signupLink` has no other caller yet (S14 reads it). `trials.extend` has no caller; it is S07b's.
- Server: permissions, the version under the row's lock, and each refusal have words on the page. Its tests need the database and were not run.
- No floating `fc.assert`; the step has no browser test, S10 has its journey.

## Left as it is

- At 1440 px the English row is wider than its box: "End the offer" is reached by scrolling the box sideways. Low; a shorter "Copy link" would do.
- On the local stack the link keeps port 3001, as the brief says, while the customers' app is on 3000.
- After a colleague ended the offer, the read-only drawer still shows what was typed; the shared text says so.
- Offers already made on the page without the defaults keep empty limits. I did not look for any in a database; whoever made one with this page should check its limits.
