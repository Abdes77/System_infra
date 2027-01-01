STATUS: DONE

# TS6BS14b · Repairs of the security review: making and removing a database, the hosts

Verify: exit 0 in 3405 s

Next to that time: the local server runs with `fsync = off`, `synchronous_commit = off` and `full_page_writes = off` (postgresql.auto.conf; probably set by another agent's run from a tree with main, left as they are). The time cannot be compared with the 3731 s of 25 December.

**A run before it does not count.** A first `pnpm verify` of 29 December started at 12:18 UTC. At 12:20:55 UTC another agent ran vitest from a tree with current main, whose setup migrated the shared local test databases with migrations this tree does not have (told by the orchestrator). The run was stopped after 649 s (exit 143, by the stop; `.tmp/ts6bs14b/verify2-disturbed.log`), and neither its red nor its green results are used. Then, with no session left on them, erp_test, erp_multi_a, erp_multi_b, erp_multi_platform, erp_moved_platform, erp_moved_tenant and the one template erp_tpl_874eebbfa42463f8 were dropped, and `pnpm db:setup` and `pnpm db:migrate` were run. During the second run the applied migrations of erp_dev and of the six rebuilt databases were compared with the files of this tree by name and checksum: 105 of the platform and 118 of the tenant schema, none that is not in the tree. The databases of the split and region targets were empty before the second run. No code or test was changed because of it.

The code and the red runs are of the session that stopped on 25 December 2026 (`autobuild/steps/TS6BS14b.handover.md`; commits c6f9be32fd and ac0d1d4a08). The session of 29 December read the changes of the source files, changed nothing in the code, and ran everything under "Done when" on a new machine.

## Findings of this step

F1: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | never deletes the live database of a second platform that took the project of a creation stopped
F6: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | a row in schema tenant of a tenant without a row in hosting.tenants
F9: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | refuses a served server under another name, whoever owns the database it serves
F12: left | TS6BS16 writes the section; the check docs asks for every heading the code names
F14: repaired | packages/db/src/hosts/postgres.ts | tools/db/create.slow.test.ts | names the two schemes an owner URL may start with
F19: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/remove.slow.test.ts | a removed database never comes back: no other state, host or reference, and no creation
F20: repaired | packages/db/src/registry-write.ts | tools/db/databases.test.ts | names the databases whose creation is under way, and says to run it again
F21: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | refuses a second creation on the server while the first has not stored its credentials
F22: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | a finished removal asks the host for nothing, and leaves a later project of the name
F23: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | a key that sees no project ends no removal of a migrated database, whatever an earlier run asked
F29: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | stores no dispatch credential there, and says how background work reaches the database

A2: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | a row in schema tenant of a tenant without a row in hosting.tenants
A6: repaired | packages/db/src/hosts/postgres.ts | tools/db/create.slow.test.ts | names the two schemes an owner URL may start with
C6: repaired | packages/db/src/registry-write.ts | packages/db/test/hosts/remove.slow.test.ts | a removed database never comes back: no other state, host or reference, and no creation
C7: repaired | packages/db/src/registry-write.ts | tools/db/databases.test.ts | names the databases whose creation is under way, and says to run it again
C8: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | refuses a second creation on the server while the first has not stored its credentials
C9: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | looks again when it goes on: a project that came into use meanwhile stays, and the mark goes
C10: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | a finished removal asks the host for nothing, and leaves a later project of the name
C11: repaired | packages/db/src/create.ts | packages/db/test/hosts/remove.slow.test.ts | a key that sees no project ends no removal of a migrated database, whatever an earlier run asked
C23: repaired | packages/db/src/create.ts | packages/db/test/hosts/create.slow.test.ts | stores no dispatch credential there, and says how background work reaches the database

set-credential: repaired | packages/db/src/registry-write.ts | tools/db/databases.test.ts | refuses a server that is not this machine, before anything is stored, and takes a loopback one

Other cases of the same repairs:
- F19, F22, F23: packages/db/test/registry/placement.test.ts, "DATABASE_REMOVED for every state but retired, typed by hand, and 42501 for each write of erp_admin" (migration 3016); remove.slow.test.ts, "the mark and the note cannot be written by hand, on a row of any state".
- F23: remove.slow.test.ts, "a key that sees no project ends no removal of a creation that broke off", "ends on the operator’s word when the project was deleted by hand, and for that project only".
- C9: remove.slow.test.ts, "a removal that goes on looks again: another owner’s database of the name stays", "... a tenant that came meanwhile stays, and the mark goes", "a removal that goes on and cannot look keeps the mark, and names both ways on".

F29: whether the merge had settled it was looked at first. It had not: create.ts still stored the credential for every server, and autobuild/reports/TS6BmergeMain1a94b.review.md says "Open as stated". `git log --first-parent` was not read for it.

## The failing lines on the unrepaired code

From the handover. The logs were in `.tmp/ts6bs14b/` of the machine before and are gone with it; the red runs were not repeated on this one. "Not refused" stands for `Error: not refused with a fixed sentence: undefined`: the removal went through.

- F1: not refused, both rows
- C9: not refused
- F6, A2: failed; the unrepaired run dropped the file's database `kept`, so the three cases after it failed too
- F9: `not refused with a fixed sentence: Error`: the run got to the stop after "roles", so the passwords had been set
- F14, A6: `expected { code: 1, out: [], …(1) } to deeply equal { code: 1, out: [], …(1) }`
- F19, C6: not refused; the role test: `column "removed_ref" of relation "databases" does not exist`
- F20, C7: `expected 'already under key k2: 7 row(s)' to be 'still being created: …'`
- F21, C8: `expected Error: not refused with a fixed sentence:… to be an instance of Stop`: the second creation was not refused
- F22, C10: `expected { Object (id, hostRemoved) } to deeply equal …`: it answered true
- F23, C11: not refused, in both cases
- F29, C23: `expected [ Array(4) ] to deeply equal [ 'backup', 'client', 'migrator' ]`
- set-credential: `expected { code: +0, …(2) } to deeply equal { code: 1, out: [], …(1) }`

Two repairs were also taken out for a trial: without the unmarking five cases are red; when the note is believed without `3D000`, one is.

These passed before the repair too, so they guard and prove nothing: create.slow.test.ts "goes on without the owner URL there, where the dispatch credential was left out" (the credential used to be stored); remove.slow.test.ts "goes on when the answer to the deletion of a migrated database was lost" and "goes on without a look, because nothing is dropped there".

## Design

- `removed_ref jsonb` on `platform.databases` (migration 3016) is the lasting note of a finished removal. erp_admin holds rights on named columns only (3013), so it needs no revoke. `provider_ref` is still emptied. A removal that found nothing at all leaves no note.
- Marks in `provider_ref`: `removing`, and `deletionAsked` (a project id), written directly before the `DELETE`.
- A marked run asks `find` first. When something is found, all looks are made again. A certain refusal takes both marks out, under the lock; a look that could not be made leaves them.
- When nothing is found for a stored project id, that is believed only with `deletionAsked` for that id and `3D000` from every migrator URL there is, or with `--project-gone <project id>`.

## Done when

1. `node autobuild/steps/ts6b-checks.mjs findings TS6BS14b`
   -> `ts6b findings: ok, 29 finding(s), each answered; 32 open points judged, 24 to repair`
2. `node autobuild/steps/ts6b-checks.mjs frozen`
   -> `ts6b frozen: ok, every frozen contract file is reviewed`
3. the files of the gate, `node autobuild/steps/ts6b-checks.mjs tests <the 18 files of plan.json>`
   -> `ts6b tests: ok, 395 test(s) of 18 file(s) passed, none skipped`
4. `pnpm verify`, one full run to its end on the final code: the line at the top (`.tmp/ts6bs14b/verify3.log`); 2730 test files and 116442 tests passed, 35 files and 64 tests skipped (live checks without a key, three KPI files and the split run of the job tests; the same numbers as on 25 December). Slow files are not collected by it; the gate files of item 3 hold those of this step.

On 25 December four of seven runs of the gate files had ended with exit 1, although every test passed: `Unhandled Rejection … the platform database lacks migration 3016`. The cause was the new case "a platform database without migration 3016", which started two runs at once and awaited them in turn. It starts each when it is awaited now; the files then passed three times out of three, and again here.

Deviations:
- F9's case has the names the other way round (known by `localhost`, owner URL `127.0.0.1`): other rows of the file already know `localhost`, and `refuseUsedServer` would have refused first.
- F6's sentence gives the number of tenants, not of rows, which would mean reading whole tables. What stands beside a `moved` row still goes with the database, as docs/DECISIONS.md says.
- Changed assertions, none loosened: databases.test.ts "re-encrypts with the first key …" expects the new line too; no-leak-commands.slow.test.ts expects "was removed before" for a second removal, which no longer asks the host; remove.slow.test.ts "the mark cannot be written by hand …" covers the note and has a new title.
- Added beyond the brief: `db:create` names migration 3016 when the platform database lacks it.
- That `skippedRoles` does not name the `dispatch` role is shown by reading only: a run with scratch roles never ends `active`.

What stays open:
- F23: a creation without a stored credential whose removal stopped after `deletionAsked`, then a key of another account: "removed" is said and the project stands. No tenant's data is in it; its id is in `removed_ref`.
- F21: an alias of the server's address gets past the lock. F9's look then sees the first creation only once it is migrated.

Searched for existing code (rule 14): not applicable, platform-specific code only. The answers of tools/neon-mock did not change.

Skipped: nothing that this step asks for; what only a real host can answer is under `For HUMAN_TODO:` (TS6BS16 writes it there).

For TS6BS16:
- "A removal that has begun can only be finished" and "`set` refuses to take the row back" no longer hold. While the mark stands, `set` refuses another state, host or reference. A later run that finds for certain that the database is not to be dropped (in use by another platform, another id, name or owner, tenants on it, a creation that got further) refuses and takes the mark out; then `set` works again. A run that could not look leaves the mark.
- `pnpm db:create --remove <id> --confirm <id> --project-gone <project id>` is the operator's word that the project was deleted by hand. It is refused while the host shows the project or the migrator credential still opens a database.
- A finished removal leaves the row `retired` for good, with `removed_ref`; a second one says "was removed before" and asks the host for nothing.
- `reseal` names the ids in `preparing`: run it again before the old key goes out.
- `db:create` for a hosted server stores no `dispatch` credential. The operator sets the role's password as the owner, and `DISPATCH_TENANT_DATABASE_URL_<ID>`. The line names docs/RUNBOOK.md, "Run the job workers", which does not mention the variable with an id yet. `set-credential --role dispatch` refuses a hosted server; docs/RUNBOOK.md and docs/HOWTO.md still name it.

For HUMAN_TODO:
- On a trial Neon project: what the API answers a key of another account for a project's id (404 or 403), and what the proxy answers a login to a deleted project (`3D000` or another code). If it is not `3D000`, a removal whose answer was lost needs `--project-gone`.
- Before the first `pnpm db:create --host postgres` at a managed host: whether it has a database of its own that the owner may connect to and cannot open (Amazon RDS may). The creation would refuse with the SQLSTATE when its roles exist already.

For THREAT_MODEL:
- A database is dropped only after it was looked at in the same run; the mark of an earlier run no longer stands for a look. Between the look and the `DELETE` a few seconds remain.
- erp_admin can write neither the marks nor `removed_ref` (42501). SQL typed as the migrator can write both, though not move a removed row out of `retired`.
- No `dispatch` credential of a hosted server is stored by `db:create` or `set-credential` until TS6BS14d.

For FINDINGS:
- For tracks TS6D and TS6E: a move or a restore that fills a database tests `state = 'active'` and the marks in its own statement, or holds `erp:db-create:<id>`, because a removal does not look at `hosting.tenants` again before it drops.
