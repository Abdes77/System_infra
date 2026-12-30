# Review of TIP1S13

No changes needed.

## Checked

- **The set (`packs/broken.mjs`).** The 160 made entries, listed with their answers and read against the rules of TIP1S05 and TIP1S06 and the content of the three packs: one change each, whole answers, right paths. A field taken out is `not_defined` only in the `fields` of the classes, with `before` also `removed_field`; an identifier taken out likewise, not at `main`; a new `id` under an old key is only `key_changed`. 40, 80, 55 and 25 entries.
- **The judge (`KIP1.mjs`).** Attempts go through `checkPackWith`, all others through `checkPack`; a throw counts as accepted; path and code are compared in order, `detail` is not. A good pack counts once over its three ways. A `PackRegistryError` names packs by key or `#<index>`, as `registry.ts` writes them.
- **The reading (`KIP2.mjs`).** The pattern of a place fits what `neutral-words.mjs` and `finish` print, line 0 included; lines about exceptions do not match. A signal, another exit code, exit 1 without a place, a success under 2,000 files and a fixture that is no longer found all throw.
- **Tests.** The false checks give the numbers of the brief; the guards of `measure` are tested; nothing is skipped or weakened.
- **Deviations.** The code in an entry's name and the tests above the minimum are harmless; the first has its DECISIONS line.
- **Scope.** No barred path and no frozen contract file was changed; nothing was copied, so `THIRD_PARTY.md` needs no row.
- **The verify log.** Its last line is `TIP1S13 verify exit 0`, and the code and test files are older than its start.

Noted, no fault: `KIP2.mjs` was last saved four minutes after its reading was written (the report names a corrected error text). The measurement run again with `--gate --no-write` gives the same result.

## Run

All of this step's checks from `autobuild/plan.json` exit 0: typecheck, lint, `pnpm check`, the tests (920 passed, every label counted), both figures with `--gate --no-write` (target met), the script over `brokenPacks` and `judgePacks`, the report, log and decision lines. The full `pnpm verify` was not run again, as the brief says.
