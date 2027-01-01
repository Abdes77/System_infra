STATUS: DONE

# TOF1S08a · The staff page makes any offer

On `/trials` staff make and change any offer without a developer: with an end or without, with all kinds of record or some, with what follows, a title and a text. They keep a draft, publish it, see the earlier versions, offer one again and copy the link.

## What was built

- **The list** (`page.tsx`, `queries.ts`): one row an offer, by its `family`. It shows the offered version, else the newest. A draft has a badge and the filter of the status knows it. A save that is answered under another id leaves one row, also when an older list arrives after it.
- **The form** (`offer-form.tsx`, `offer-fields.tsx`): the order of the brief. What cannot be combined cannot be chosen: no card and nothing that follows without an end. For whom, code, address and plan of a published offer can be read, not typed.
- **Before a save that makes a version** the drawer says what it means for companies that are on the offer. A change of until when, how often or status does not say it.
- **Draft and publish:** "Save as draft" and "Publish"; publishing asks once. A published offer has "Save".
- **Earlier versions** (`versions.ts`): when each was made and what differs from the next, and "Offer this version again" with a question; read-only for `support`.
- **Refusals** stand at their field, `not_yet` at the length among them. What was typed stays.
- **Three settings of the shared `FormDrawer`** (`views/page-parts.tsx`): `submit`, `second` and `note`. Without them it is as before.

## Runs

On `af84464baa`, 1 January 2027, one after another:

| Run | Result |
|---|---|
| `pnpm test apps/` | exit 0, 233 files, 7,326 tests |
| `pnpm test packages/{i18n,ui,blocks,blocks-staff,builder,runtime,site}/` | exit 0, 570 files, 12,920 tests |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `pnpm test:e2e e2e/admin/plans-offers.spec.ts e2e/admin/plans-billing.spec.ts` | exit 0 |

**Not run:** a whole `pnpm verify`, the other browser suites.

Whole run: owed until TOF1S08b

NOT FROM BLOCKS: /trials: it exists as a hand-coded staff page over all companies; this step adds fields and a section, no page.

Browser time: 4.9 s more

The part on trial offers in `e2e/admin/plans-offers.spec.ts` took 3.0 s before and 7.9 s now.

Deploy: nothing of its own. The staff app goes out with or after the server of TOF1S06b (migration 4202); with an older server it shows each offer as one version.

## Existing tests that changed

- **`apps/admin/test/trials.test.tsx`:** a new offer is sent with "Publish" and its question, or "Save as draft", where it was "Save"; the text after it is "is published". The brief: "'Save as draft' and 'Publish' for a draft; publishing asks once." Each save also sends `recordTypes`, `nextFamily`, `title`, `description`, and a new one its `status`. The brief: "each combination of end, card and kinds that can be chosen is sent as the contract wants it".
- **`e2e/admin/plans-offers.spec.ts`:** the same button and question, and the field is now "Number of days" beside the choice of an end. It also changes the offer and sees one row with the new version, as the brief asks.

No expectation was made weaker.

## Deviations

- **One source file** (`versions.ts`) was changed once by a script and not with the editor; so was `limits-zero.test.ts` in TOF1S07b.
- **A draft can be ended** from the list, as any other offer: the server takes it, and otherwise nobody could put one away.
- **`FormDrawer` is a shared part:** it lacked a second way to send and a place for the sentence before a save.

Existing code (rule 14): reused `StaffPage`, `TableBox`, `FormDrawer`, `Field`, `ChoiceRow`, `Badge`, `ConfirmDialog` of the staff app; nothing was searched outside.

Skipped: none. Nothing needed an account or a key.

## Closing block

For S08b, S09a and S10.

- **S09a and S09ab** take out the two texts `not_yet` of `admin.trialsPage` (the length; the kinds of record) with the server's refusals.
- **S08b:** the offers of the seed show here as any other: a draft with its badge, and no link before it is published.
- **Kinds of record** are keys a company's template brings; the page checks only that one is typed, the server the rest.
