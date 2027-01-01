# TS6BS10a review: `removeDatabase`

Verify: exit 0 in 1974 s

One full `pnpm verify` on the final code, `NEON_API_KEY` unset (`.tmp/ts6bs10a-review-verify.log`): `Tests 72624 passed | 51 skipped (72675)`.
The gate command of "Done when", after it: `ts6b tests: ok, 111 test(s) of 4 file(s) passed, none skipped`. Also run on this code:
`registry-write.slow.test.ts` and `tools/db/databases.test.ts` (passed). No test database was left on the server.

## Found and repaired

1. **High: the mark `removing` outlived the state `retired`.** A run that stopped between the mark and the drop left a marked row. Put back
   into use and retired again, it skipped every look inside the database, so a tenant's data could be dropped.
   `setDatabase` (`packages/db/src/registry-write.ts`) now refuses a marked row every other state, host and reference. The condition is in
   the `update` itself, so a change that waited for the mark is refused too. A removal that has begun can only be finished.
2. **High, same cause: the mark could be written by hand.** `pnpm db:databases set --provider-ref '{"removing":"true"}'` on a row of any
   state had the same effect. `setDatabase` refuses that key.
3. **Medium: the host of a marked row could be changed.** The next run would then have called another host's `remove` without a look.
   Covered by 1. A host changed during the looks of a first run now stops it before the mark (`and host = $3` in `create.ts`; its sentence
   says "the row" instead of "the state").

Tests, all in `remove.slow.test.ts`: every other state, host and reference refused on a marked row, through `setDatabase` and three of them
through the command line, and the removal then finished; the mark by hand on an active and a retired row; a change that waits behind the
mark's row lock; a host and a state changed during the looks. The older case "also with the mark of an earlier run" wrote the mark through
`setDatabase`; it now writes it in SQL, with the same expectations.

`docs/DECISIONS.md` has one new line; it replaces "takes the mark out of `provider_ref` first" of the builder's line.

## Whether the repair holds for every writer

| Writer of state or reference | Why it holds |
|---|---|
| `setDatabase`, so `createDatabase` and `pnpm db:databases set` too | refused, tested |
| `addDatabase` | writes no reference, and only a new row |
| `removeDatabase` | sets the mark only on a `retired` row; empties the reference at the end |
| `databases.update` of TS6BS13 (not built yet) | its brief refuses any change of state of a `retired` row, under a row lock, and takes no host or reference; so it holds only if built as written, with its own test |
| SQL typed by hand on the platform database | **not stopped** |

The last row needs a trigger: `platform.databases_state_guard`, extended to refuse a state other than `retired` while `provider_ref` holds
`removing`. That is the right place for the full guarantee, and it would cover TS6BS13 as well. As instructed, no migration was added.

## The brief's questions

- **Another platform's Neon project:** only one without schema `tenant`, `hosting` or `platform` in any database its owner can connect to,
  so a creation that has not reached its migrations. No tenant is in it. I agree with the builder's answer.
- **Is the database looked at the one dropped?** Yes: its own id, then the advisory lock found again as the owner at the host
  (`requireSameAtHost`). The reference it proved is the one stored with the mark and given to `remove`.
- **Ways to drop a tenant's data:** the builder's table is right. Its first open point is closed by 1 to 3, except for SQL by hand. The
  second stays: rows in schema `tenant` of a tenant without a row in `hosting.tenants` are not looked for (the brief does not ask for it).

## Checked, no change needed

The rolled-back `no force` read; the row count per table (in the test database every table of schema `tenant` has `tenant_id`, and the only
policy form there is the tenant one); both cases of a creation that broke off; refusals without URL, password or cause; the lock before each
change; `find` sends no `POST`; no stubs; no frozen contract file changed; nothing copied.

## For later steps

- TS6BS11: `set` on a marked row fails with "the removal of database <id> has begun, so its state, host and reference stay; finish the
  removal". The runbook should say that a begun removal cannot be taken back with `pnpm db:databases`.
- TS6BS13: keep the refusal for `retired` rows as the brief has it; it is what protects a marked row there until a trigger exists.
- Not run here either: the look at several databases of one project on a server that is not loopback (only through `inProject`).
