One problem found and repaired.

Verify: tests of the changed parts, typecheck, lint, check exit 0

## Problems

1. **Low (a full set-up). Repaired.** `keptOf` in `intake/setup.ts` protects, besides the chosen items, the items whose new object a chosen one uses. It compared ids only, and an item of kind
   `options` has the id of a field that exists. So when a chosen item was mapped to that field, the options item was protected although nobody chose it: a new look pushed out another item, or was
   refused with `too_many` while an unchosen item was left. Items of kind `options` are no longer counted as makers. Test: "look: the options nobody chose make room too, also those of a
   field that a chosen item uses"; it fails with `too_many` without the repair (tried, put back).

Left as it is, recorded in `docs/DECISIONS.md`: an item whose new options were put first by itself (P8, a type without records) stands in `chosen`, so it also keeps its place when a look needs
room. The row cannot tell it from one the person set. The effect is that an item without a choice waits for a further round instead; `too_many` only when all others are chosen too.

Changed after the whole run:
- `packages/server/src/intake/setup.ts`
- `packages/server/test/intake/setup-save.test.ts`
- `docs/DECISIONS.md`

## Checked

- **Hidden, read-only and unknown targets**: judged only by what `seenOf` gives; the whole configuration reaches only the `problems` of a save that worked. The cases 57 compare the answers byte for
  byte for a hidden field (of the wished and of another type), a hidden record type, a read-only field and a read-only record type; they and case 58 pass.
- **Refusals**: `unknown_item`, `required`, `too_many` and `repeated`, which the builder had not tried, each taken out once: the test of each fails, put back. The builder's list of the others was
  not repeated.
- **Writes**: project row locked before the set-up row, plan version, active run and revision compared again under the lock, audit and event with ids and numbers only. The label, the name shown and
  the file id are cleaned or checked before they are stored; the logo is read within the tenant and every wrong file gets one answer.
- **By reading**: an item mapped to itself, two record types mapped to each other, a parent that changes in the same save, and a map to what a left-out item would have made are all refused.
- **Shared files**: single lines or one entry. `setup-wishes.ts` is outside "Owns"; the change is needed, else the next proposal drops a chosen item.
- No file copied, no dependency added, no frozen contract file changed, no protected path changed.

## Commands

- `setup-save` (23 tests), `setup-propose`, `setup-wishes`, `isolation/intake`, `procedures-valid`, `parity`, `matrix` and `contract` in one run: 8 files, 424 tests passed.
- `timpc-checks.mjs mounted propose save` and `cases 57 58`: ok. `pnpm contract:record`: nothing to record. `timpc-checks.mjs static`: typecheck, lint and check exit 0.
