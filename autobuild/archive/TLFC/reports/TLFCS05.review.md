No changes needed.

I read the brief, the whole diff, migration 0060, the `fx_rates` tests and what TLFCS06, 08, 13 and 15 expect from this step.

Checked by running:

- **Tests of the step.** `finder-catalogues.test.ts`, `packages/db/test/security` and the three isolation files: 10 files, 708 tests, all passed. `pnpm check:migrations`: ok, 147 files.
- **Order of calls.** A scratch program (not kept) made 3,600 random calls of `put`, `activate` and `clean` over four releases, `.9` and `.10` among them, and compared each answer and the states after it with a model written from the brief: no difference.
- **Several at once.** 8 connections of the owner for 1.5 s, once at `read committed` and once at `repeatable read`: never two active releases, never an active one marked as cleaned. At `repeatable read` a call that lost ended with 40001 or 23505 and changed nothing.

Checked by reading:

- **None active that nobody asked for.** The old one and the new one change in one function call, so a failure undoes both. Only `activate(null, <the active one>)` leaves none.
- **Rights.** The client role gets `EXECUTE` on `finder_catalogue_active` alone and nothing on the table. `erp_admin` only reads the table; `put` and `clean` refuse it by `session_user`, which `set role` does not change. The grants are stated by name, so they do not depend on whether the file runs before or after the other migrations.
- **Functions.** `search_path` with `pg_temp` last, types qualified, no dynamic SQL, the lock taken before anything is read.
- **Additive.** The file only creates one table, one index and four functions; its `revoke` and `grant` lines name only these.
- **Tests.** The changed line in `client-functions.test.ts` makes an exact list longer; the `bigint` entries add inputs. Nothing was loosened. The seven deviations in the builder's report hold, number 3 included: it only ever keeps more than the brief asks.
- **Scope.** No frozen contract file changed, no copied file, no new package.

Not run by me: the full verify, the three `--only` phases and `pnpm kpi:k2 --gate`, because no file changed. The builder's log ends with `VERIFY-END exit 0 in 1544 s`.

For later steps (nothing changed here):

- TLFCS12, TLFCS13: call `put` and `clean` at the default isolation level (`read committed`). At `repeatable read` the lock does not refresh what the transaction already read; the call may fail with 40001, and `clean` may judge the way back by old rows.
- TLFCS12: the pattern of `release` accepts a day that does not exist (`2026-02-31.0`), as the brief gives it.
- TLFCS15: a cleaned release that is imported anew keeps its old `activated_at` while it is `importing` or `ready`; a list should go by `state`.
