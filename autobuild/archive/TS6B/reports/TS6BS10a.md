STATUS: DONE

# TS6BS10a: `removeDatabase`

Built: `removeDatabase` in `packages/db/src/create.ts`, the look `find` of the hosts `neon` and `local`,
`packages/db/test/hosts/remove.slow.test.ts` (39 cases), three cases for `find` in `neon.slow.test.ts` and one in
`local.slow.test.ts`, helpers `retire` and `remove` in `support.ts`, nine lines in `docs/DECISIONS.md`.

## Done when

- `pnpm verify`, one full run on the final code, in the background, `NEON_API_KEY` unset (`.tmp/ts6bs10a-verify.log`):
  `Test Files 1811 passed | 28 skipped (1839)`, `Tests 72624 passed | 51 skipped (72675)`, `verify: ok in 1729.2 s`. The slow test
  files are not part of it.

Verify: exit 0 in 1729 s

- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/remove.slow.test.ts:28 packages/db/test/hosts/create.slow.test.ts
  packages/db/test/hosts/local.slow.test.ts packages/db/test/hosts/neon.slow.test.ts`, after it:
  `ts6b tests: ok, 107 test(s) of 4 file(s) passed, none skipped`. Afterwards no database with `ts6b`, `erp_neon` or `ts6a_remove` in
  its name was on the server.
- `docs/DECISIONS.md` has nine `- TS6BS10a:` lines (two of them `- TS6BS10a (extends Q30.28)`): the rolled-back `no force` read, the two
  removable cases, the identity check, the creation that broke off, by name at Neon, the look into a project, the mark `removing`,
  the kept `retired` row, and one more for the method `find`.

## For the reviewer

**Can it delete a Neon project of another platform in the same organization?** Only one that holds no schema `tenant`, `hosting` or
`platform` in any database its owner can connect to: another platform's creation that has not begun its migrations (broken off, or
under way at that moment). It holds no tenant. One in use is refused by `requireUnused`, or by `requireSameAtHost` when a credential is
stored. A project of another name stops at `checkName` in `neon.ts`. After a stop, the next run deletes the project by the id stored
with the mark, never a newer project of the same name.

**Is the database that was looked at the one that is dropped?** Yes. Besides the id it says of itself, `requireSameAtHost` takes an
advisory lock with a random key in it and looks for that lock in `pg_locks` as the owner of the database the host names. A test points
the credential at an exact copy with the same id: refused, at `local` and at Neon.

**How data a tenant owns could be dropped, and what stops it** (all in `create.ts`):

| Way | What stops it |
|---|---|
| The database is in use, or a tenant is placed on it | `row.state !== 'retired'` and `if (tenant)`, on every run, marked ones too; both again in the `update` that writes the mark |
| Tenants there that the platform no longer routes to it (`incoming`, `read_only`, `restored`, `active`) | `requireNoTenants` |
| The forced policy hides them | the `no force` and `row_security = off` lines there |
| An `active` row of a deleted customer with data left | the look at every table of schema `tenant` there |
| A wrong credential or `provider_ref` | `databaseId !== id`, then `requireSameAtHost` |
| Other databases of the same Neon project | `databasesInUse` |
| `main` where it is the platform database too | `holdsSchema(tenantSql, ['platform'])` |
| A creation that only looks broken off | `neverMigrated`, then `requireUnused` or the schema look |

What is left:
- A row that carries the mark skips the looks, as the brief says. If a run stops between the mark and the drop, and an operator then
  puts the row back into use and retires it later, only the state and the tenant rows of the platform are checked. The operator has to
  take the mark out of `provider_ref` first (in `docs/DECISIONS.md`; nothing enforces it).
- Rows in schema `tenant` of a tenant that has no row in `hosting.tenants` at all are not looked for. Such a tenant would have written
  nothing since migration 3001, and have no row in `platform.tenants` on this database.

## For TS6BS11

- Errors are the same classes as for `createDatabase`; `deps.log` gets one line when another run holds the lock.
- `hostRemoved: false` means that nothing was dropped: host `postgres` (removed by hand there), or nothing was there (a creation
  stopped at `registered`, or a second run at any host). Only for `postgres` is there something left to do by hand.
- A database the environment names is refused as unreachable on a second run, because its URL still leads nowhere.
- A database of the host `postgres` that the operator dropped before this command ran is refused too, as it cannot be reached.

Deviations:
- `packages/db/src/hosts/local.ts` is outside "Owns": it got a `find` as `neon` has, so that one code path proves for both hosts that
  the database looked at is the one dropped. `create` there only shares two small helpers with it.
- Stricter than the brief: the lock proof above, the schema `platform` beside `tenant` and `hosting`, the other databases of a Neon
  project also when a credential is stored, and the look into a `local` database without a credential.
- The project a search by name finds is stored with the mark, and `remove` gets its id. When no project is found, `remove` is not
  called and `hostRemoved` is false.
- On a loopback server only the owner's own database of a "project" is looked at, because all projects of the stand-in share the one
  local server. The look at several databases is tested through the test-only option `inProject`; without it, on a server that is not
  loopback, it was not run here.
- `packages/db/test/write-path/exports.test.ts`: only the comment beside `create.ts` changed, since it said "no tenant data". No
  expectation changed.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

Skipped: none. Nothing was created at a real host.
