Verdict: APPROVED, by reading only: no MUST; three SHOULD to settle before the first screen or run asks with these cards or builds a permit.

Independent review of the repair of T15Dmerge9-S1, S2 and M1.

# Reviewed commit

`11c8fb6dcaed42cacccf1290725f818b42f51a4f`

# MUST

None.

# SHOULD

S1. `packages/server/src/assistant/rules/finance.ts:19-39` with the text `periodOpens`: "What is dated after that day can be posted in this area again" is false while the other lock still holds.
- A posting is refused by the area's own lock or by the `all` lock (`packages/server/src/finance/periods.ts`, `assertPeriodOpen`: `area in ($3, 'all')`; the guards of migration 1510 say the same).
- Scenario 1: `all` and `sales` are both closed to 31 March; "reopen sales back to 31 January". The card says that sales can be posted again, the person confirms, the save succeeds, and an invoice of 10 February is still refused with `period_locked`.
- Scenario 2: `all` is reopened to 31 January while `sales` has a lock of its own to 31 March. The card says "all areas ... again", and sales stays closed.
- The refusal is on the safe side, so nothing is posted wrongly; but the card promises what the save does not do, which is what this commit repairs elsewhere.
- Smallest repair: a text that is true in every case, "This lock no longer stops what is dated after that day", in the three catalogs. Better for the person: also a row with the day of the other lock when it is later than `through`; `finance.periods.list` already returns it.

S2. `packages/server/src/assistant/permit.ts:51-55` and `rules/records.ts:136` (`recordCovers`): only a comment stops a permit for a field the store fills.
- `recordCovers` compares the call with the permit and knows no field, and `takeCovered` does not look at the card. If whoever builds the `PermitSchema` sets `readOnly` from the policy alone, "Set the status of this invoice to \"posted\"" is covered, saved without asking, and the store drops the value.
- No code in the repository builds a `PermitSchema` or calls `takeCovered`, so nobody can reach this today, and the comment is correct and enough for now. But T15Dmerge9-S1 in `autobuild/FINDINGS.md` is marked REPAIRED, and its repair reads "hides the card and stops a permit"; the second half is not done, and nothing would go red if it were forgotten.
- Smallest repair: keep that half open in FINDINGS.md under the step that first builds a `PermitSchema`, with its test: a system, a computed and a numbered field are `readOnly` there. One shared function ("the store drops a value sent for this field") for the card and that builder is better than two lists.

S3. `packages/server/test/assistant/card.test.ts` ("the company, the area and the day of a period"): the promises of the card are only partly held.
- No case has both an area's lock and an `all` lock, which is how S1 was missed.
- The words of `purchases`, `inventory` and `ledger` are not tested: `purchases: 'areaSales'` would stay green, and the card would name the wrong area.
- `old` is not asserted on a reopening, where it matters most.
- Smallest repair: one loop over `periodAreas()` with the expected word of each, which also fails when an area is added without a word; `old` on a reopening of `sales`; the two scenarios of S1.

# MAY

M1. `rules/finance.ts:21-38`: a card is also drawn for a move that will be refused: a lock at the same or an earlier day than now (`not_later`), a reopening at the same or a later day (`not_earlier`), a reopening without a lock (`NOT_FOUND`). The person confirms "can be posted again" and gets a refusal. Nothing is saved, and the first two show on the card by the day the lock stands at now. Repair, if wanted: `hidden` for a reopening when `lockedThrough` is null or not after `through`, and for a lock when `through` is not after it.

M2. `rules/records.ts:73-97`, older than this commit and not one of the four drops: an emptied value can be saved as something else. The card shows "nothing", and the store writes the default company (required legal entity, `fillDefaultEntity`), the creator's unit (`orgUnitDefault: 'creator'`, `fillDefaultOrgUnit`), both on create, or `supplier` for `service_place` of an invoice line on update (`withDefaults`). Repair: hide the card, or say "the default", for null in such a field.

M3. `card.test.ts` ("is hidden for a field the system fills"): only `records.create` on `rt_invoice` is tried. Update runs the same line, so this is no gap in the code; one update and one field of `rt_invoice_line` (`net_amount`) would hold it. I found no case for a numbered field (`autoNumber`) in `packages/server/test/assistant` either.

M4. "in this area" beside "all areas" reads oddly. The wording of S1 removes it for the reopening.

# What was judged

1. S1, the card. The four drops of `packages/records/src/store/write.ts` are the same for create (385-389) and update (589-593), and each has its counterpart on the card:
   - `dropLocked` (hidden and read-only): hidden fields are taken out in `names.ts`, read-only ones are refused in `records.ts`, both from the same rule of the policy (`types[id] ?? all`).
   - `dropNumbered`: `autoNumber`. The card does not ask for the type `text`, so it is the stricter one.
   - `dropComputed`: `computed`, in every mode.
   - `dropSystem`: the same function `isSystemField`, which covers system and operational columns.
   - It goes by the column, not by the field's key or id, so a `status` mapped under another name is found, and a workspace's own field called "status" is not hidden by mistake. The resolved type carries `storage`, `table` and `column`.
   - Lines: `net_amount`, `net_base`, `tax_category`, `tax_rate` and `posted_tax_code` are hidden; `invoice_id` is a person's to set and is shown. Tax rows: every column is a system one, and the store refuses any write (`refuseSystemRows`), not silently.
   - A field id in capitals is compared in small letters by the card, so it cannot slip past the check.
   - No other row of the assistant's rules takes field values of a record with a card of its own.
   So no card shows a value that one of these drops takes away.
2. S2 and M1, the period cards.
   - `periodCloses` is true for each area, for `all`, and whatever the other lock is. A lock at an earlier day is refused (`not_later`), so it never opens anything unseen.
   - `periodOpens` is not always true: S1 above.
   - `old` is right as "the day of this area's own lock", null without one, for `all` too. It is read when the card is drawn, like every other old value.
   - An area without a word shows as stored; `Object.hasOwn` keeps names such as `constructor` out. The reason still gets its row, because it is not in `used`.
   - Access: `lockedThrough` goes through `finance.periods.list` with the caller's rights behind the gate, in the caller's workspace only. The company's name is asked first, so another workspace's company hides the card before a lock is read. Every member may read the locks by the contract, so nothing hidden is named.
3. Tests and texts.
   - The S1 case would go red for each of its three fields without the repair, and its control (`note` alone gives a card) shows that they are the reason. The period case would go red for the word of `all`, for the two effect rows, for another area's day taken as `old`, and for an unknown area.
   - The seven texts are in both English catalogs with equal wording and in `ar-XB`. They name no side or direction.

# Not checked

- No test, typecheck, lint, check or database query was run; whether the new cases pass is for the runs of others.
- How a screen draws `old` and a row whose value is `true`; no screen of these cards was looked at.
- The rest of TAS8, and the forms a permit reads.

## After the review

S1 and S3 are repaired: the text of a reopening speaks of its own lock only, and the case holds every area's word and both locks together. S2 and M1 to M3 are open in `autobuild/FINDINGS.md`.
