Verdict: pass
Model: Opus at high effort; it did not see the work
Commits: TLFCS05 1d96aa28 (review c3e49fcc); TLFCS06 d3c9f381 (review 52b2f64b); TLFCS07 0199d42b (review e7fd25e5); TLFCS15 90cd0a9e (review 3713892a)

TLFCS15 was read as uncommitted files. Their hashes are at the end; the track session compared them with commit 90cd0a9e: all 11 are the same. The code of TLFCS11, 12, 13 and 16 named in point 5 was read uncommitted too.

- **Can a tenant's file be reached?** No: no key given to `readShared`, on S3 or on disk, reaches a file under `t/`, and the import's store takes only keys of the catalogue. Only somebody who can already write into the folder of the local stand-in (never used in production) can arrange it there.
- **Can the client role change anything?** No: it may run `finder_catalogue_active()`, which only reads, and holds nothing else of this track.
- **Can somebody undo without the right?** No: the permission of the stored change's own kind is asked inside the transaction, before anything is written.

## 1. Migration 3900

Tried, on the test database, in transactions rolled back, as `erp_client` and `erp_admin`: the four functions; `set role` and `set session authorization` to the owner; reading, locking and truncating the tables; replacing and dropping a function; a temporary table that refers to `finder_changes`. Read: owner, `search_path`, access lists in the catalog, and the order of the states.

Found: no fault.
- `erp_client` may run `finder_catalogue_active` alone; everything else is 42501. `PUBLIC` holds nothing.
- `erp_admin` hears `NOT_ALLOWED` from `put` and `clean`, reads the table, and cannot lock it against others.
- All four functions belong to `erp_migrator`, with `pg_catalog, platform, pg_temp`. The file names every grant, so a fresh and an upgraded database end alike. I did not build a fresh database; I read this from the file.
- The lists that grew name exactly this function, and the isolation tests compare the surface with the catalog.

Changed: nothing.

## 2. Migration 3901, permissions and undo

Tried as both roles: update, delete, truncate, `for update`, an insert that updates on conflict, a rule, switching triggers off. All refused. Read: the undo's order, the locks of an undo against those of a switch, and the grant.

Found: no fault.
- The order is row, kind, permission, insert, undo of the kind, audit. Any refusal rolls all of it back. The locks cannot wait for each other in a circle.
- Two at once, an unknown kind, a value changed in between and a failure at the end each have a case that passes.
- The grant only adds names. `support` gets `advertising.read` alone, and other edits by staff stay.

Changed: nothing.

## 3. Shared reading in the file store

Tried by reading, against the tests: spellings, encodings, look-alike letters, line breaks and null characters, values that are not strings, links, a change between check and use, limits, errors.

Found: no fault. The key is a primitive string, matched to its very end and used unchanged. Only `readShared` was added, and no route calls it. Its one caller in the product is the catalogue reader: of a request only the country (two capitals, checked twice) gets into a key. Errors name a code or a catalogue file, never a tenant's key.

Accepted, on the local stand-in only, as the review of TLFCS07 also says: a hard link left after `removeTenant`, and a folder swapped between check and open. Both need write access to the folder. TLFCS18 should name them in the threat model.

Changed: nothing.

## 4. Staff procedures

Read the handlers, the gate's context, the audit scope and the cases, and ran them: no session, `support`, `usage.read` alone, `advertising.manage` alone, both advertising permissions, `advertising.read` with the permission of another kind. `support` is the case that has `advertising.read` without `manage`.

Found: no fault.
- The kind comes from the stored row, never from the input. An undo keeps the kind, so undoing it asks for the same permission.
- `FORBIDDEN` comes before any answer on the state of the change. `canUndo`, `NOT_FOUND` and `not_undoable` tell nothing that `changes.list` does not show.
- The audit row is written in the transaction of the change; a failure after it leaves neither.

Changed: nothing.

## 5. The import's side

Read `store.mjs`, `lock.mjs`, `clean.mjs`, `places-import.mjs`, `import.mjs` and the workflow.

Found:
- **The store cannot touch a tenant's file.** Keys and prefixes are built from checked names under `p/finder/places/`. A listed key outside the prefix is dropped. The store never reads `FILES_S3_*`; without its bucket it refuses in production.
- **Clean:** the database decides which release goes and marks it first, and the lock is asked again before every lot.
- **Repaired (medium): the workflow ran from any branch.** Somebody with write access could start it by hand on a branch, and that branch's code got the bucket's key and the address of the hosted database. In `ci.yml` every job with a secret is limited to `main`.

Changed: the job has `if: github.ref == 'refs/heads/main'`. A new case in `workflow.test.ts` holds that, and the same for the jobs of `ci.yml`; it fails without the condition.

What this does not close: GitHub takes the workflow file from the branch it runs on, so somebody with write access who means harm can remove the condition there. The same holds for every secret of the repository today, `ci.yml` included. Only a GitHub environment limited to `main` that holds the secrets closes it, or fewer people with write access. That is a setting of the repository, for all workflows, and not a fault of this track.

One more note: the way out in `39.TLFC-1` of `docs/HUMAN_TODO.md` (`StringLikeIfExists`) would let the import's key list the names of all files, tenants' ids included, though read none. Use it only when the first form fails.

Open: none

## Files changed

- `.github/workflows/finder-catalogue.yml`
- `tools/finder/test/workflow.test.ts`
- `autobuild/reviews/TLFC-isolation-permissions.md` (this report)

No frozen contract file changed.

## Run on the last state

- `pnpm test` on the seven paths of the brief, with the store, lock, clean and workflow tests of `tools/finder`: 90 files, 3,569 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Typecheck took 0.7 s, so it probably answered from its cache.
- Not run: the full verify (TLFCS17), the workflow on GitHub, anything against a real bucket or a hosted database.

I read the four step reviews after the diffs. They agree with the above; the review of TLFCS16 had named the branch question and left it.

## TLFCS15 as read (first 16 digits of the SHA-256)

- `packages/api-contract-admin/src/finder.ts` ebc9d3e4909fb04b
- `packages/api-contract-admin/src/contract.ts` dfa1c71a38de8e61
- `packages/api-contract-admin/src/index.ts` 80337deeb21a0e3c
- `packages/api-contract-admin/test/contract.test.ts` 46ad8240954b46e0
- `packages/server-admin/src/procedures/finder.ts` 1f212104265afd86
- `packages/server-admin/src/procedures/index.ts` 5d53de925ab849f3
- `packages/server-admin/src/audit.ts` 483acca477fe272f
- `packages/server-admin/test/finder/procedures.test.ts` ae8fd4b99b36e2a6
- `packages/server-admin/test/coverage.test.ts` 48e40990895c56e2
- `packages/server-admin/test/gate/gate.test.ts` dce06505550adde3
- `packages/server-admin/test/overrides/no-record-data.test.ts` 43665a583b827a14
