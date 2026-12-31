# Review of TS6BS10

One problem found and fixed, with a test.

Verify: exit 0 in 1892 s

(`.tmp/ts6bs10-review-verify.log`, on the final code, `NEON_API_KEY` unset: `Test Files 1811 passed | 28 skipped`,
`Tests 72624 passed | 51 skipped`.) The `tests` command of the brief, run before it on the same code:
`ts6b tests: ok, 83 test(s) of 4 file(s) passed, none skipped`.

## Found and changed

1. **High: new passwords on a database of another platform.** Without a stored reference the host `neon` adopts the project named
   `erp-<id>`. A second platform in the same Neon organization (staging beside production) can have one of that id. Neither look
   refused it: no credential of this registry names its server, and `server_in_use` looks for *another* database of `erp_migrator`,
   while here the database has the same name. The run would have set new passwords for its login roles, taken that database offline
   for its own platform, stored the credentials here and gone on to migrate it.
   - Evidence: the new test failed on the step's code. The run got past stages 3 and 4 and stopped only at the migration, because
     scratch roles may not migrate.
   - Changed: `makeRoles` in `packages/db/src/create.ts` refuses, before a password is set, a database that holds the schema `tenant`
     or `hosting` while the registry has no credential of its id (servers that are not loopback). A run's own database is migrated
     only after its credentials are stored, so no resumed run is refused. It also holds for the next run, which finds the adopted
     reference stored.
   - Test: "sets no password on a database that is in use under this id elsewhere" in `packages/db/test/hosts/create.slow.test.ts`.
     It uses an injected host and scratch roles, not the stand-in, because the stand-in is a loopback server.
   - One line `- TS6BS10 (review): …` in `docs/DECISIONS.md`.

## The brief's question

- **Two projects:** not by a stop or by two runs at once. The whole run holds the lock, and the session is compared before each call
  to Neon. Two windows remain: the session is lost while a `POST` is under way, or Neon's list does not yet show a project whose
  answer was lost. Then a second project is possible; the next run without a stored reference that sees both says `mismatch`.
- **A project nobody knows:** the row exists before the host is called, and the next run finds the project by its name.
- **A password on another database's server:** yes before the fix above. What remains is a project of another platform whose own
  creation stopped between its stages 2 and 5: it holds no schema yet and looks like this run's own. No tenant can be in it.

## Not changed, to know

- For TS6BS10a and TS6BS11: the refusal above leaves a `preparing` row whose `provider_ref` names the **other platform's** project.
  The removal of "a creation that broke off" (a row without a migrator credential) would delete that project at Neon. TS6BS10a's brief
  says "nothing of a tenant can be there" for this case, which is not true here. It should look for the two schemas first, or
  refuse a project it cannot look into.
- An operator who deleted every credential of a migrated database is now refused and stores them again with
  `pnpm db:databases set-credential`.
- A stored credential that opens but that the server no longer accepts stops every run at a later stage (the builder's report says so).

## Checked

- `create.ts` whole, against `roles.ts`, `neon.ts`, `local.ts`, `postgres.ts`, `registry-write.ts`, `migrate.ts`, `migrate-targets.ts` and
  `env.ts`: the order of the refusals before stage 1, the lock and its loss, what each stage repeats, which passwords are set and
  stored, pooler and TLS parameters, `failed` of `migrate`, the gate of stage 7, errors without a URL, password or `cause`.
- The tests against the list in the brief: each case is there and asserts what it names.
- The deviations in the report are sound; `beforeCall` adds no call to Neon.
- The four decisions the brief asks for are in `docs/DECISIONS.md`. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
  No frozen contract file changed.
- After the runs no `ts6b`, `erp_neon` or `ts6a_create` database and no `ts6b…` role was left on the server.
