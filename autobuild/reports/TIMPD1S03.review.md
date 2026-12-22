No changes needed.

# TIMPD1S03 · Review

No file was changed. No frozen contract file was changed by the step, and no file was copied from elsewhere.

## What was checked

- **`fields.ts` against C4, C5 and design D5/D8.** Read line by line. A reference table written separately for this review gave the same whole answer (`does`, `base`, all flags) in 9,680 combinations of ten values on each side, eleven bases, four `wins` and `required`. The hash, the imports and the outcome of a record follow the contract.
- **The model (`history.ts`) against C6.** `seen`, `touched`, the lost base, the pending decision and their resets follow the text. The verdict comes from plain values; only `fieldHash` is called, for starting bases.
- **Whether the model can fail.** The brief's six wrong rules are caught. Of nine more tried on a copy, eight were caught, by losses, `unexplained` or `groundless`: line 4 takes; line 3 takes; an ask moves the base; line 1 moves the base; `here` in line 6 keeps the base; line 5 asks; `same` keeps the old base; line 9 stores the value here as base. The ninth, line 8 keeps, is not seen by the model, because C6 accepts a lost base as a reason to differ. The table cases of line 8 expect a take, so they cover it.
- **The KPI line.** Played again: 10,000 histories, losses 0, unexplained 0, takes 19,878, asks 13,945, by a decision 1,221, refilled 1,923 (27 after `here`), 0.71 s. Same counts as the report. Seed 99 with 5,000 histories: also 0 losses, 0 unexplained.
- **The deviation** (an untouched field may ask after its base was lost). It is right: line 9 moves the base, so the next change there reaches line 6. The test still allows no other ask, and `docs/DECISIONS.md` has the line.
- **Scope.** Beside the build's own files, only the paths under "Owns" changed.

## Commands run

- All checks of the step in the plan: exit 0 (400 tests without a database, none skipped; `fields.test.ts` 185 of 185). `pnpm typecheck`, `pnpm lint` and `pnpm check` were run side by side: exit 0 each.
- The full verify was not run again, as contract C1 says when no file under `intake/decide` changed. The builder's copy has exit 0 and is newer than every file of the track.

## Left for others, not faults of this step

- For TIMPD: a field a person emptied and decided `here` is filled again if its base is lost before the next run (line 8 ignores `wins`). The step follows the table and recorded this in `docs/DECISIONS.md`; the design has to settle it before decisions are stored.
- The first full run of the builder was red in `packages/server/test/isolation/oauth.test.ts` (TOAU attack 10) and the second was green. The cause is not known and was not looked into here. Nothing in this step touches that code, but it is a tenant isolation test, so its owner should look at it.
