# TS6BS14b · handover (written 25 December 2026, 20:55 UTC, at the coordinator's word: weekly limit)

All repairs are built and in the working tree, not committed. `autobuild/reports/TS6BS14b.md` does not exist yet. No trial change is left in the source.

## State of each finding

`cs` = packages/db/test/hosts/create.slow.test.ts, `rs` = packages/db/test/hosts/remove.slow.test.ts, `cc` = tools/db/create.slow.test.ts, `dt` = tools/db/databases.test.ts, `pl` = packages/db/test/registry/placement.test.ts. "Not refused" stands for `Error: not refused with a fixed sentence: undefined`: the removal went through. The lines below in this form can go into the report as they are (write the paths out).

| Finding | State | Repaired in | Case | Failing line before the repair |
| --- | --- | --- | --- | --- |
| F1 | done | packages/db/src/create.ts | rs "never deletes the live database of a second platform that took the project of a creation stopped" (two rows, two registries) | not refused (rs:946) |
| C9 | done | same | rs "looks again when it goes on: a project that came into use meanwhile stays, and the mark goes" | not refused (rs:912) |
| F6, A2 | done | create.ts, `requireNoTenants`, `tenantsIn` | rs "a row in schema tenant of a tenant without a row in hosting.tenants" | failed; the unrepaired run dropped the file's database `kept`, so the three cases after it failed too |
| F9 | done | create.ts, `makeRoles` | cs "refuses a served server under another name, whoever owns the database it serves" | `not refused with a fixed sentence: Error`: the run got to the stop after "roles", so the passwords had been set |
| F12 | left | - | `F12: left \| TS6BS16 writes the section; the check docs asks for every heading the code names` | - |
| F14, A6 | done | packages/db/src/hosts/postgres.ts | cc "names the two schemes an owner URL may start with" | `expected { code: 1, out: [], …(1) } to deeply equal { code: 1, out: [], …(1) }` |
| F19, C6 | done | migration 3016, packages/db/src/registry-write.ts | rs "a removed database never comes back: no other state, host or reference, and no creation" | not refused |
| role test (42501), trigger | done | migration 3016 | pl "DATABASE_REMOVED for every state but retired, typed by hand, and 42501 for each write of erp_admin" | `column "removed_ref" of relation "databases" does not exist` |
| F20, C7 | done | registry-write.ts `resealCredentials`, tools/db/databases.mjs | dt "names the databases whose creation is under way, and says to run it again" | `expected 'already under key k2: 7 row(s)' to be 'still being created: …'` |
| F21, C8 | done | create.ts, `claimServer` | cs "refuses a second creation on the server while the first has not stored its credentials" | `expected Error: not refused with a fixed sentence:… to be an instance of Stop`: the second creation was not refused |
| F22, C10 | done | create.ts, migration 3016 | rs "a finished removal asks the host for nothing, and leaves a later project of the name" | `expected { Object (id, hostRemoved) } to deeply equal …` (it answered true) |
| F23, C11 | done | create.ts `requireGone`, `unseen`; hosts/neon.ts `beforeDelete` | rs "a key that sees no project ends no removal of a migrated database, whatever an earlier run asked"; also "a key that sees no project ends no removal of a creation that broke off", "ends on the operator’s word when the project was deleted by hand, and for that project only" | not refused (rs:997, rs:978) |
| F29, C23 | done | create.ts, `isUnstored`, `unstoredLine` | cs "stores no dispatch credential there, and says how background work reaches the database" | `expected [ Array(4) ] to deeply equal [ 'backup', 'client', 'migrator' ]` |
| set-credential | done | registry-write.ts, `replaceCredential` | dt "refuses a server that is not this machine, before anything is stored, and takes a loopback one" | `expected { code: +0, …(2) } to deeply equal { code: 1, out: [], …(1) }` |

Whether the merge had settled F29 was looked at first: it had not (create.ts still stored the credential for every server, and TS6BmergeMain1a94b.review.md says "Open as stated"; `git log --first-parent` was not read for it).

Passed before the repair too, so they guard and prove nothing: cs "goes on without the owner URL there, where the dispatch credential was left out" (the credential used to be stored), rs "goes on when the answer to the deletion of a migrated database was lost", rs "goes on without a look, because nothing is dropped there".

## What ran

- Red runs: `.tmp/ts6bs14b/red1.log`, `red2.log`, `red3.log`. In red1 the F9 case failed for a wrong reason (its setup); red3 has the corrected one.
- `pnpm verify`, one full run: **`Verify: exit 0 in 3731 s`** (`.tmp/ts6bs14b/verify.log`; 2730 files and 116442 tests passed, 35 files and 64 tests skipped). **Changed after it: one case of create.slow.test.ts (below) and this file.** An ordinary verify does not collect slow files, but typecheck and lint read that one.
- `ts6b-checks.mjs frozen`: ok. `pnpm check` and `pnpm typecheck`: exit 0, before the verify.
- The 18 gate files: all 395 tests passed in every run, but **vitest exited 1 in four of the seven runs that ended**: `Unhandled Rejection … the platform database lacks migration 3016`. The cause was my own case "a platform database without migration 3016" (cs): it started two runs at once and awaited them in turn. It now starts each when it is awaited. After that only `-t "without migration"` ran, three times, exit 0. **The gate files have not been run in full since the fix.**
- Repairs taken out for a trial: taking out the unmarking turned five cases red; believing the note without `3D000` turned one red. Both are back.
- Not run: `ts6b-checks.mjs findings TS6BS14b` (it needs the report).

## Left, in this order

1. `git status`: the files are create.ts, hosts/{database-roles,index,neon,postgres}.ts, registry-write.ts, schema/platform.ts, migration 3016, the seven test files, tools/db/{create,databases}.mjs, docs/DECISIONS.md (eight lines at its end).
2. The gate files with `node autobuild/steps/ts6b-checks.mjs tests <files of plan.json>`, at least three times (two minutes each), because the error above did not come every time.
3. A full `pnpm verify` when the rule is read strictly (a test file changed after the last one) or when main was merged in meanwhile; else the line above with that remark.
4. Write `autobuild/reports/TS6BS14b.md` from this file, then `findings TS6BS14b` and `frozen`.

## Design, and traps

- `removed_ref jsonb` on `platform.databases` is the lasting note. erp_admin holds column rights only (3013), so it needs no revoke. `provider_ref` is still emptied, as older cases expect.
- Marks in `provider_ref`: `removing` ('true'), and `deletionAsked` (a project id), which `beforeDelete` writes directly before the `DELETE`. `REMOVAL_MARKS` in registry-write.ts lists them.
- A marked run asks `find` first; something found: `lookBeforeDrop` in full. Certain refusals are `NotToBeDropped` or a `HostError` with code `mismatch`: only these take the marks out.
- `removeDatabase` answers a finished removal without a further property: older cases compare the result with `toEqual`. The command knows it because no adapter was made.
- On loopback all platforms share the role passwords, so the case of the second platform sets a wrong credential itself.
- `databasesInUse` counts the owner's own database only on a loopback server; a case that needs more passes `inProject`.
- A later creation run leaves the password of an existing `dispatch` role alone.

## Ready for the report

Deviations:
- F9's case has the names the other way round (known by `localhost`, owner URL `127.0.0.1`): other rows of the file already know `localhost`, and `refuseUsedServer` would have refused first.
- F6's sentence counts tenants, not rows.
- Changed assertions, none loosened: dt "re-encrypts with the first key …" expects the new line too; no-leak-commands.slow.test.ts expects "was removed before" for a second removal, which no longer asks the host; rs "the mark cannot be written by hand …" covers the note and has a new title.
- Added beyond the brief: `db:create` names migration 3016 when the platform lacks it.
- That `skippedRoles` does not name the `dispatch` role is by reading only: a run with scratch roles never ends `active`.

What stays open: a creation without a stored credential whose removal stopped after `deletionAsked`, then a key of another account: "removed" is said and the project stands; its id is in `removed_ref`. F21: an alias of the address gets past the lock; F9's look sees the first creation only once it is migrated.

Searched for existing code (rule 14): not applicable, platform-specific code only.

For TS6BS16:
- "A removal that has begun can only be finished" and "`set` refuses to take the row back" hold no longer. While the mark stands, `set` refuses another state, host or reference. A later run that finds for certain that the database is not to be dropped (in use by another platform, another id, name or owner, tenants on it, a creation that got further) refuses and takes the mark out; then `set` works again. A run that could not look leaves the mark.
- `pnpm db:create --remove <id> --confirm <id> --project-gone <project id>`: the word that the project was deleted by hand. Refused while the host shows the project or the migrator credential still opens a database.
- A finished removal leaves the row `retired` for good, with `removed_ref`; a second one says "was removed before" and asks the host for nothing.
- `reseal` names the ids in `preparing`: run it again before the old key goes out.
- `db:create` for a hosted server stores no `dispatch` credential; the operator sets the role's password as the owner and `DISPATCH_TENANT_DATABASE_URL_<ID>`. The line names docs/RUNBOOK.md, "Run the job workers", which does not mention the variable with an id yet. `set-credential --role dispatch` refuses a hosted server; RUNBOOK and HOWTO still name it.

For HUMAN_TODO:
- On a trial Neon project: what the API answers a key of another account for a project's id (404 or 403), and what the proxy answers a login to a deleted project (`3D000` or another code). If it is not `3D000`, a removal whose answer was lost needs `--project-gone`.
- Before the first `pnpm db:create --host postgres` at a managed host: whether it has a database of its own that the owner may connect to and cannot open (Amazon RDS may); the creation would refuse with the SQLSTATE when its roles exist already.

For THREAT_MODEL:
- A database is dropped only after it was looked at in the same run; the mark of an earlier run no longer stands for a look. Between the look and the `DELETE` a few seconds remain.
- erp_admin can write neither the marks nor `removed_ref` (42501). SQL typed as the migrator can write both, though not move a removed row out of `retired`.
- No `dispatch` credential of a hosted server is stored by `db:create` or `set-credential` until TS6BS14d.

For FINDINGS:
- For tracks TS6D and TS6E: a move or a restore that fills a database tests `state = 'active'` and the marks in its own statement, or holds `erp:db-create:<id>`, because a removal does not look at `hosting.tenants` again before it drops.

## After the stop (25 December 2026, 20:57 UTC, by the orchestrator)

Item 1 of what is left is done: the 18 gate files with `ERP_SLOW_TESTS=1`, on the code of c6f9be32fd, three runs one after the
other, each exit 0, 395 tests passed, no unhandled rejection. Left: the decision on a new full `pnpm verify` (only one slow test
file changed after the last), the report, `findings TS6BS14b`, `frozen`, the gate, the review.
