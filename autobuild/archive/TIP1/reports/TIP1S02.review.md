# TIP1S02 review

Two small faults found and fixed, each with a test. No frozen contract file and no path the builder was forbidden to change was changed.

## Found and fixed

1. **Low: `wordsFor` could throw.** The brief says "Never throws", also for a pack no check has seen. A pack with a member that cannot be read (a getter or a proxy that throws) made it throw. Such a member now counts as missing (`own` in `packages/industry-packs/src/words/resolve.ts`). Test: `total: a member that cannot be read counts as missing`.
2. **Low: `resolveWords` could replace inside what it had just replaced.** With a table that has a key holding the opening (`'$t(words:unit'`), `$t(words:$t(words:unit.one)` put in two forms for one text. The tables `wordsFor` makes have no such key, so only another caller's table could show it. A place inside a replaced one is now passed over. Test: `resolve: a place inside a replaced one is not replaced again`.

## Checked, no change needed

- The ten words in both languages, compared by a script with the table of the brief: all 20 rows are equal.
- Fallback order, base language, capitals (Turkish, sharp s, characters outside the first plane, a lone surrogate, refused tags), keys and forms of `defineWord`, the ranges of `wordFormFault`.
- Prototype names as word, form and language; `known` of `wordsIn` against `resolveWords`; the linear search for the dot and the bracket.
- Tests: none skipped or weakened. The change in `test/lists.test.ts` (12 to 15 lists) is right: the package exports three more frozen objects, and the other assertions run over them too.
- The deviation about nested placeholders is real, and follows from the one pass the brief asks for; the report tells TIP8 of it.
- No copied file, so no row in `THIRD_PARTY.md`; no stub; nothing outside the step.

## Commands

After the fixes all 11 checks of the step in `autobuild/plan.json` were run and passed (typecheck, lint, check, 50 tests of the package, browser bundle, exports, greps). The full `pnpm verify` was not run again, as the brief tells the reviewer; the `Verify: exit 0` of the builder's report and its log are from before these two fixes.
