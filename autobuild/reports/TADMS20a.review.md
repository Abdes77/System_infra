No changes needed.

Reviewed: the diff e003cffbc..a82550987 without the orchestrator's files, against the brief, contract sections 6.14, 7 and 8, and
Q41.1224, Q41.1242, Q41.1282.

## What was checked

- **The first version's failure and more of its kind.** Own random model (scratch, not in the repository), 40,000 histories for each
  of three settings: transfers in and out that were done, refused with an answer, in doubt, failed by silence or settled by staff,
  entries up to 5,000 minutes late, transfers made by hand, the list read whole or in two parts, rows and entries shuffled.
  - "Put in" below what really went: 0 without tax, with and without transfers made by hand. With tax: observation 1.
  - Another answer for another order of the input: 0. A change when the list is read again: 0.
- **`judgeSearch`, an input that answers `again` although the account may exist.** Reads, time and pause give none: a pause after
  the last complete read only delays. A changed name does: observation 2.
- **Honest tests.** 29 planted faults ran against the step's tests in a scratch copy; 28 were caught. The one that passed (the last
  tie-break by row id removed) changes nothing, because the rows are sorted by id before and the sort is stable. One more planted
  fault did not apply, because its text is not in the code.
- **Brief.** Signatures equal the contract, every "Done when" case has a test, nothing outside "Owns" changed but the shared
  documents. No stub, no secret, no copied file, no `THIRD_PARTY.md` row needed, no frozen contract file changed.
- **Commands.** `tadm-checks.mjs tests` on the three files: 3 files, 73 tests passed. `free`, `contract`, `scope TADMS20a`,
  `attacks --step TADMS20a`: exit 0. `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. The full `pnpm verify`
  was not run (contract section 1).

## Observations for later steps (settled by the brief, not changed)

1. Low, for TADMS22 and KAD22. When two transfers back stand in exactly the ratio of the tax (-100 and -119), an entry
   -100 / -119 may be given to the row of -119, as "either amount matches, nearest by time" says. If TikTok's amount *without* tax is
   what came back, "put in" was up to the tax too low in 92 of 40,000 histories made only of such amounts. If the amount *with* tax
   came back, 0 of 40,000. KAD22 should draw such pairs.
2. Low, for TADMS15b. An account whose name no longer ends with exactly ` [<marker>]` (a space at the end, another case, a text
   after it) counts as not found, so after a day the answer is `again` and a second slot can be used. The brief wants the exact end.
   The caller could ask staff when a hit holds the marker elsewhere in its name.
3. Low, for TADMS15b. With two or more hits, an account id that is not made of digits only (such as `act_1`) throws in `BigInt`.
   The caller must pass the bare number.
4. The builder's finding holds: early complete reads followed only by broken ones answer `wait` without end. TADMS15b and TADMS20c
   need a task for a list that has not been read completely for long. Its line in `autobuild/FINDINGS.md` lacks the id
   `TADM-F<n>` that contract section 1 gives such lines.
