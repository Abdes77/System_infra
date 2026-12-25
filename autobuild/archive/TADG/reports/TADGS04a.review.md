# TADGS04a review

No changes needed.

## The four points of the brief

1. **Can an accepted id change the meaning of an address, a resource name or a query?** No. Every form is anchored,
   `\d` is ASCII only, and `$` without the `m` flag refuses a line break at the end. What passes holds only digits, `~`,
   `g`, `ad`, one of `S P D O`, or one leading `-` in `resource`. The account and the collection are checked too.
   Two functions leave the check to the caller, and their comments say so: `lastId` only cuts the text (it can give
   `''`), and `readCursor` returns the token unchecked.
2. **Is any amount rounded in a float, and is the direction right?** No float step, and the direction is right.
   Compared with a separate `BigInt` calculation, 200,000 random amounts over 0 to 6 digits: no difference in `toMinor`
   from text or number, in `toMicros` and back, or in `toUnits` and back (that one below 10^15 minor units). `-0`
   gives 0.
3. **Can a text leave its quotes?** No, by the rules of OP11 in the research document (Google's page was not opened
   again, as the brief says). 200,000 random texts of `' " \ % [ ] _`, a letter and a space were read back by a second
   reader written for this review: each came back unchanged from `quoted` and `contains`, with no free wildcard.
   Control characters, U+2028 and U+2029 throw. `select` checks fields, resource, order and limit. A condition is only
   checked for control characters and emptiness; its caller must build it from checked values, as the file says.
4. **Does an error message quote an input?** No. Every message is fixed text, with the member's name where the caller
   gives one. The errors of `Intl`, `atob` and `TextDecoder`, which could name a value, are caught.

## Also checked

- `utcOf` against a search of the wall clock in steps of five minutes, around 19 dates in 15 zones, among them Lord Howe
  (half an hour), Casablanca, Troll, Dublin, Havana (change at midnight), Apia and Kwajalein (a day left out): no
  difference. Twice gives the earlier instant, skipped gives the jump.
- Cursor: only the text `writeCursor` writes is accepted; other versions, stages, padding and spare bits throw.
- Interfaces match the brief. Each "Done when" item has tests that assert values. No stub, no copied file (so no row in
  `THIRD_PARTY.md`), no dependency, no frozen contract file changed, nothing outside "Owns" but `docs/DECISIONS.md`
  and the builder's report. The log `.tmp/TADGS04a.log` ends with `exit 0 in 1194 s`, as the report says.

## For later steps (no fault here)

- These functions throw, but `parse` must never throw (`wire.ts`). A negative or too large amount, a broken time or a
  wrong id in Google's answer has to become an error of class `unknown` in the caller. This matters most in TADGS12a
  (`toMinor`, `unitsToMinor`) and TADGS12b (`utcOf`).
- `contains('')` is `'%%'`, which finds everything. `findTargets` (TADGS05) must decide what an empty search text does.
- OP16 is not in the research document yet (TADGS01b adds it), so the form of the lead time that `utcOf` reads follows
  the brief only. TADGS12b should compare the two.

## Commands

- `pnpm test packages/ads-wire-google`: 7 files, 504 tests passed.
- `node tools/verify.mjs --only typecheck` (0.3 s, so most likely from the cache; no file changed since the builder's
  run), `--only lint`, `--only check`: each exit 0. The full `pnpm verify` was not run, as the brief says.
