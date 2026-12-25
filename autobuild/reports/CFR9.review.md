# Review: chain F, repairs 9 (25 December 2026)

**Independent Claude review: approved.** Reviewed is everything from fccd63fb6 to c9bcf7dece (G7 to G12), in three looks: at 843cd64870 and 85a3ca4c40 changes were needed, at c9bcf7dece none are. The reviewer did not see the work.

Changed frozen files, both reviewed and approved:

- `docs/contracts/configuration.md` (§7.3, §7.14, §7.15, §10.7)
- `docs/contracts/records.md` (§6.1)

No frozen contract test changed.

## The clauses

- configuration.md §7.3: a write of the configuration takes its turn on an advisory lock per tenant before the row lock. Additive. Imports no longer starve draft saves (8 imports with 1 saver: longest save 0.8 s, none failed), and one tenant does not wait for another.
- configuration.md §7.14, §7.15: `publish` and `rollback` refuse `type_changed` when a field's id comes with another type than it had last on its record type while records hold old values. It refuses only what made lists and saves answer 500 before. Right in both storages, for long text and for typed tables.
- configuration.md §10.7: an upgrade is refused in the same way. The reason given for no check at the rollback of an upgrade holds: it goes back one version, and the field had that very type there.
- records.md §6.1: `beforeWrite` is optional and runs first in the transaction of `create`, `update`, `remove` and `setRecordOwner`, once, with and without a command id; not in `recompute`. A store without it behaves as before.

## Found and repaired

1. MUST: a rollback could still give a live field another type over old values.
2. MUST: records.md §6.1 named `setRecordOwner`, which did not run `beforeWrite`.
3. SHOULD: a cancel between the Calendly hold and its record was lost; overlapping imports starved publishes; an id used under another record type passed the check; tests missed what the repairs stand on.

## Checked

- Last look: 355 tests of the changed parts pass on a private Postgres; config, records and server typecheck. 44 planted faults over the three looks: in the first, 13 of 27 survived, in the second 1 of 12, in the third 0 of 5. Tests were added after each look; the 13 of the first look were not all planted again.
- Not run: the full `pnpm verify`, browser suites, a real tenant restore during an import.

Known limits, none of them blocking: many clients saving the draft without a pause can slow imports past their transaction limit; a tenant that already has the damage of G9 cannot leave it by a rollback (in FINDINGS).
