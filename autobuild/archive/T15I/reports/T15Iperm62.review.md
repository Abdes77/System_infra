VERDICT: APPROVED

Reviewed: `docs/contracts/permissions.md`, clause 6.2, the text added from "Completed after T15IS17 and T15IS17a", against the working tree. Second reading: the first asked for four corrections, whose wording this review gave; all four were taken over word for word and read against the code again. Read only; no test was run. The reviewer did not see the work. Paths without a folder are in `packages/server/src/invoicing/`.

## Corrected since the first reading

1. The history `recalc.ts` reads without a policy to find the invoices is now named, with what is read of it: `recalc.ts:103-125`. "Nothing more of one that is no draft" now stands after it and is true.
2. The exception for `already_voided` now says what `payTells` does: only fields that conditions name count, and a link whose own field is hidden does not (`payments.ts:161-183`).
3. The `hidden_field` of `documents.credit` is now named: `post.ts:1470-1475`.
4. The reason in the record (`docs/DECISIONS.md:19573`) now names the steps since which the clause said too little, and its `clause` names the two additions.

## Right as written

- The row of every invoice an event leads to is read as the system, and the lines only of a draft: `recalc.ts:340-343`, `rows.ts:137-143`.
- The tax rows a draft has are read as the system and replaced: `recalc.ts:262`, `post.ts:965`.
- `documents.credit` refuses who may not see the kind, the status, or on the lines the field of the invoice or the posted tax code: `post.ts:1403-1409`, `credit.ts:48-53`.
- A poster from whom the status is hidden: `forPoster` (`post.ts:1283`) turns every `ValidationError`, `InvoicingConflict` and `ForbiddenError` into `hidden_field`, "not found" stays; `key_reused` comes from `packages/db/src/command-log.ts:130`.
- No right to post at all, a malformed command id and a malformed rate are refused before the first system read: `post.ts:1344-1349`.
- A payer from whom the status is hidden: `forPayer` (`payments.ts:190-206`) hides the right missing on this invoice and a change made meanwhile; `key_reused` is told as it is.
- Nothing added contradicts 6.1 or the older sentences of 6.2, and no rule changes meaning.
- The sha256 in the record is that of the file as reviewed (`f7b08d26d3fa544f31517d79c13b45d43a7a050b486b9d0e2bec4b7af7ba47e6`), also in `tools/contract-frozen.json`; `node tools/checks/frozen.mjs` answers `frozen ok`.

Open: the job's own follow-up event (`recalc.ts:394-399`, no version) names its invoice directly, so no history is read for it (`recalc.ts:109`). The text says less there than it could; it hides no read and needs no change.
Open: `place.ts` (`saidPlaces`, used through `load.ts:346` by the job, a posting and `calculate`) also reads the history of lines without a policy, to tell whether somebody said the place. 6.2 only hints at it ("a line on which nobody said a place"). It is outside the files of this review.
Open: whether a link whose own field is hidden should also hide `already_voided` is a question about the code, not about this text; no leak was shown here.
