No changes needed.

Checked, against the brief and the diff `91f5d803c..cc3f71a95`:

- **Columns and rules of `tenant.assistant_turns` (4610)**: every column, type, default and limit of the brief's table, the five added columns, both indexes, fill factor 80, `tenant_fn.protect`. Null passes the checks of the nullable columns, as wanted. The Drizzle definition says the same as the SQL.
- **`tenant.ai_proposals` (4611, 4612)**: no new check refuses a row main writes. `insertProposals` (`packages/server/src/ai/proposals.ts`) always sets conversation and message, writes the kinds `create`, `update`, `workflow`, and names neither `procedure` nor `input`. Its reads name their columns, so new columns do not reach an old server.
- **Locks**: 4611 is one transaction and holds `ACCESS EXCLUSIVE` from its first `alter table` to its end, `validate` included; the report and the file's comment say so correctly. No row is rewritten, no other table is locked, and it is the pattern of 3612 and 3723. The unique index is built concurrently with `if not exists` in its own file (4612), so the migrator can clear a build that was cut off. I judged the locks by reading, not with `pg_locks`.
- **Restore kind**: `keep` is right: a restore must not bring back a swept turn with a user's text.
- **Staff rights**: `erp_admin` only reads. Keeping `select` follows the brief's fallback; the tenant export needs it and DECISIONS names the path.
- **Independence**: no migration names a table or function of 4600, 4601, or of 4620 and up.
- **Tests**: each bad row is refused by the name of its check, and one case compares those names with the catalog. Isolation, rights, defaults, null columns and the turn key are covered. The two counts in `tenant-tables.test.ts` were raised as the brief says. The edit in `base-tables.test.ts`, outside "Owns", only adds the new table to two lists; nothing was loosened.
- **DECISIONS**: the line on the five columns and `permit_asked_at` is there. No second implementation, no stub, no copied file, no secret. No frozen contract file changed.

Run by me: `pnpm check:migrations` (`migrations ok: 202 migration files`); the three test files of the step (3 files, 67 tests passed; the setup applied 0 migrations); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each).
Not run again by me: `packages/server/test/ai`, K1, K4 and the full `pnpm verify`. The builder's log `.tmp/tas1/verify-TAS1S01.log` ends with `VERIFY-END exit 0 in 2314 s`.

For later steps, not a fault of this one: the `Deploy:` line in the brief of TAS1S14 names migrations 4610 and 4611 only; it must also name 4612.
