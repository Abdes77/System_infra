# Review: `money.counter.raise` rows in the audit log (T14N merge repair)

Independent review of the uncommitted change on HEAD ebeb477eb. One medium leak found and repaired. **I changed product code** (`packages/server/src/money/numbering.ts`).

## Read

The whole diff; `money/numbering.ts`, `procedures/audit.ts`, `routes/audit-export.ts`, `packages/records/src/store/audit-detail.ts`, `getMany`, `listEntities`; the policy in
`packages/server/src/context.ts`; the staff `audit.list` and `tenant-config.ts`; every source file that names the log tables; the changed test setups.

## Findings

1. **Medium, repaired. The masking failed open for scopes the present pattern cannot produce.** Only a second part that is a UUID was judged; the period was never looked at and any
   other text was shown. After a pattern change, the values of a counter once dated by or counted per a now hidden field were shown (`2026|` on a field that no longer has a period, a
   removed option such as `old_option`), and so were malformed objects. `money.numbering.list` drops all of these. The form check of `setNext` is now one function, `namedBy`, used by
   `setNext` and `visibleCounterObjects`: period form, present options, entity (with its fiscal range), record. What it does not know gives `{}`. `setNext` answers as before.
   Consequence: after a pattern change, old raises show no values to anyone in the workspace; the rows stay.
2. **Low, repaired. Documents.** The DECISIONS line named only unknown ids; ARCHITECTURE's masking paragraph did not name counters. Both corrected, and one comment in `audit.ts`.
3. **Low, tests added.** A second case (4 scopes shown, 15 masked: earlier patterns, another tenant's entity, a field not numbered, an unknown field, malformed objects, an
   archived entity that stays visible) and a reader without access to the customers' type.

## Left as it is

- **An unknown new audit action is not masked by default.** The log's rule is "every other row is returned as written" (`audit-detail.ts`), so a new action that holds sensitive
  values must be added by hand. That is how this gap arose. It is main's design (T12G), wider than this repair; the owner of that track should decide on a default.
- With `money.numbering` off the values still show to a reader who passes the rule. No other row of the log is masked by a feature key, and the grant, field and record checks still hold.
- The row keeps its object id (field id, period, option, entity or record id) for every reader, as every row of the log does. No names or values are in it.
- Rows past the list's bounds (200 per field, 1000 in all) are shown when the rule allows them: the bounds are about size, not access.

## Checked, no problem

- **Paths:** the tenant's list and export both go through `auditItems`, so both mask. The staff list hides all values (`cleanDetail` turns `changes` into the names of its members).
  Record history reads record rows only. No job and no other source file reads these details, and the event of a raise carries no value.
- **Hidden fields:** the policy of the request is the effective one, so a number dated by or counted per a hidden field is itself hidden. Deleted types and fields, a field no longer
  numbered and an unreadable type give `{}`. Archived entities show, as in the list. A deleted record's counter is masked. Without `customize`: `{}`.
- **Tenants:** entities and records are read through the caller's own tenant handle and store.
- **Queries per page:** at most one for entities, and one per referenced type for each `GET_MANY_IDS_MAX` ids; none without such rows.
- **Test setups:** the first write in `world()` only adds the tenant's hosting row early; no assertion changed. The `manageMembers` option is additive. The new packs case asserts both rules.

## Run (narrow, one file at a time, from the repository root)

- `money/numbering.test.ts` 36 passed. With the masking line removed both audit cases fail; with the earlier loose scope rule the new case fails (8 more rows shown).
- `money/numbering-hardening` 38, `procedures/audit` 24, `procedures/audit-export` 17, `isolation/part-14-numbering` 6, `isolation/audit-log` 9, permissions `matrix/part-14-numbering` 10,
  records `numbers` 65, `numbers-entity` 68, `packs/packs` 26: all passed.
- `tsc` of packages/server clean; biome clean on the changed files of packages/server and the two records test files, except that `packs.test.ts` was not linted; the checks imports,
  log-tables, frozen, markers and db-access ok.
- Not run: `pnpm verify`, browser suites (as instructed).

The change may ship, with the repairs above, once `pnpm verify` passes.
