STATUS: DONE

# TLFCS23, part B: the import's key, its role, its secrets and the words

Verify: shared run after the review, started by the track session. Not run by this part.

## One line a point

- **S13, built.** `runImport` and `cleanReleases` ask `store.proveLimits()` themselves, before the lock, the row and any file; the command no longer does. A store without the function fails. Once a run; `--if-new` with nothing new and both dry runs still send nothing. Red first: `key-limits.test.ts`, "are asked by runImport and cleanReleases themselves".
- **S3, built.** A question more: `ListObjectVersions` under `t/`, one entry; any answer but `AccessDenied` ends the run. Red first: `command.test.ts`, "lists old versions", "is answered with no old version"; `key-limits.test.ts`, "lists old versions", "lists old versions of t/".
- **S2, built.** `PutObject` of the canary with `If-None-Match: *` and `DeleteObject` of `t/finder-never` with `If-Match: *`; see "Why S2 could be built". 412 and 409 count as "may write" or "may delete". Red first: ten cases of the two files, among them the missing canary and a bucket that ignores the condition.
- **The policy of 39.TLFC-1 still passes.** `key-limits.test.ts` reads it out of docs/HUMAN_TODO.md and has a bucket decide by it (`policy-bucket.ts`: rights, prefixes, versions, delete markers, conditions): two imports, an activation, a clean; refused are exactly the seven questions of each run, and no version of a file outside `p/finder/` is added. Seven wider policies are refused, with no version more of any name.
- **S1, the hand check, written.** 39.TLFC-1: `head-object` of the canary with the app's key must answer before the first run.
- **S4, built.** `environment: finder-import` in the job. 39.TLFC-1 makes the environment, limited to `main`, before any secret, with the commands, how to check it and what to do with a `FINDER_*` secret of the repository; the workflow's comments, the runbook and `.env.example` say why. No other document told anybody to make them secrets of the repository. Red first: `workflow.test.ts`, "takes its secrets from the environment of main".
- **S5, built.** The role is refused, with the reason, when it is a superuser, has BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION, is a member of another role, or may read `platform.tenants` (also one column, also through `PUBLIC`). Red first: "is refused as a role made with ..." (real roles, made and dropped by the test) and "not one that reads the tenants" (a real grant).
- **S5, the host, built.** Taken from the driver's own options: `?host=`, the address, `PGHOST`, several hosts, a socket's path. Of several hosts each counts. Red first: "take the host from where the driver takes it" (13 addresses, both ways).
- **S5, the owner's address.** It was already not read in production, with a bucket, or once the import's variable is set; a test now records every variable that is read in each of these ("reads no address of the owner where none can be allowed"; it was green before, so not red first). The sentence in TLFCS22.md is corrected.
- **S8, the words, written.** 39.TLFC-4 and the runbook ("What this does, all of it"). The 30 days are those of item 2.11 of docs/HUMAN_TODO.md.
- **S6, the two codes.** `CATALOGUE_TOO_LARGE` and `TOO_MANY_CATALOGUES` each have a line in words and an entry in the runbook. Red first: "says in words what the database refuses".
- **S14, noted.** TLFC-F10: the reader does not check a place's `site`; who shows or fetches it must. TLFC-F6, F8 and F9 are corrected to what is true now.
- For part A's work the runbook also has `content` (S10), `position` and `inUse` (S8), completing a row and `cannot_join` (S9), and the alert `finder_canary_missing` (S1).

## Why S2 could be built

Read of AWS: "How to prevent object overwrites with conditional writes", "How to perform conditional deletes", DeleteObject, ListObjectVersions.

- The write needs `s3:PutObject` alone. With the canary there it is 412 and nothing changes. Without it (also under a delete marker) a key that may write puts the canary there, with the byte it has anyway; the run ends all the same.
- A plain delete of a name that never was leaves a delete marker in a bucket with versions. With `If-Match: *` it needs `s3:DeleteObject` alone and is refused where nothing is, so it leaves none.
- Both names lie directly under `t/`; those of tenants lie in `t/<uuid>/`. The two are asked last, after reading and listing were refused.

## Run

- `pnpm test tools/finder tools/kpi/test/finder-catalogue.test.ts`: `Test Files 21 passed (21)`, `Tests 451 passed (451)`.
- Red first: the new tests with the old sources, workflow and HUMAN_TODO: 33 failed, 90 passed (command, key-limits, workflow, clean).
- `finder-catalogue.mjs`, part `kill`, 2,000 places, readings into a scratch folder: 0 of 67 files differ after 20 kills, 0 times ready too early.
- biome on tools/finder: no fixes. `env-example`: ok. `pnpm check:licences`: ok, 814 packages.
- `node tools/verify.mjs --only lint` and `check`: exit 0. `typecheck`: exit 0, with part A's files as they were then.

Tests changed because the contract did: the stand-in buckets of `command.test.ts` and `clean.test.ts` answer the new questions, the store of the memory case in `import.test.ts` has `proveLimits`, the exact list of questions has seven entries.

Deviations:

- The powers of the role are looked at whenever `FINDER_IMPORT_DATABASE_URL` is used, not on a hosted run alone.
- F6 is corrected, not only left: S2 is built. Both questions stand in the hand check as "not verified against a real bucket" all the same.

Not verified:

- No real bucket. That S3 looks at the right before the condition (so that the limited key hears `AccessDenied`, not 412) is what its documentation implies, not a sentence in it; were it otherwise, every import would end with "may write among tenants' files", and nothing would be harmed. 39.TLFC-1 has the check.
- Not asked: reading or deleting an old version by its id, other folders than `t/`, single tenants' folders, a list allowed only with a delimiter (runbook, TLFC-F6).
- The GitHub commands for the environment were not run, nor the workflow.
- A host name that resolves to this machine is not seen as this machine; the marker in the bucket is what stops such a run.
- The driver takes `PGHOST` from the process, not from the `env` a caller hands to `placesImport`; from the command line both are the same.

Skipped: the live checks, item 39.TLFC-1 of docs/HUMAN_TODO.md.

Rule 14: no search, nothing generic was written; `@aws-sdk/client-s3` and `postgres` are used. Nothing was copied.
