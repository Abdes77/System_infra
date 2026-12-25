STATUS: DONE

# TLFCS11: the import's store

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `tools/finder/store.mjs`: `openFinderStore(env, { client })`, folder and bucket, as the contract says.
- `tools/finder/test/store.test.ts`: 24 cases.
- `.env.example`: the four `FINDER_S3_*` lines and their comment.
- Repaired after the author of TLFCS12 found it: the folder's `head` threw for a file over 4 MiB, which would have ended the import. It now answers the size and hash, as the bucket does. A case for each kind proves it, and the folder case puts the wanted file over the large one.

Reused: `@aws-sdk/client-s3` (root devDependency); from `object-store.ts` the client options, the missing-file rule, the error form, the layout `<dir>/<key>` and temp file and rename. No new package. `cleanText` of `tools/backup/s3.mjs` is not used: the errors carry no message, so there is nothing to clean.

## Done when

`pnpm test tools/finder/test/store.test.ts`: `Test Files 1 passed (1)`, `Tests 24 passed (24)`. `pnpm exec biome check` on the two files: no fixes. `node tools/checks/env-example.mjs`: `env-example ok`.

- **Recording client** (commands, keys, checksums; 2,500 files; partly failed delete; three tries; no secret, host or bucket in an error): the cases under "the bucket".
- **Both kinds** (put, head, get, second put, missing file, `removeRelease` leaves another release and `t/`, each kind of key): "the bucket" and "the folder".
- **Refused with nothing sent or opened** (keys under `t/`, `..`, another prefix; 15 malformed releases): "what is refused".
- **Variables** (production without the bucket but with all `FILES_S3_*`; no `FILES_S3_*` read or given to the client; bucket without its key): "the variables".
- **Three phases and full verify**: not run by this step; they run once for all steps (board order 159).

## Red in `pnpm test tools/finder`, outside this step

Last run: `Test Files 1 failed | 14 passed (15)`, `Tests 1 failed | 318 passed (319)`.

- `tools/finder/test/command.test.ts` > "takes the newest release of the list of the bucket" (TLFCS13): it fails alone too. The test expects `2026-02-16.10`, but `tools/finder/fixtures/release-list.xml` lists `2026-11-18.0` and `2026-12-16.0`. Fixture and test disagree; it does not use `head` in a way this step changed. Needs its owner before the shared verify.
- Earlier runs, under a load of up to 15 on 4 cores, also had two time-outs in `release.test.ts` (TLFCS10) and one failure in `workflow.test.ts` (TLFCS16, its files were being edited). Both were green in the last run.

## Deviations

- "Tried again at most 3 times" and "three tries": 3 attempts in all, waits of 100 and 200 ms.
- The S3 client has `maxAttempts: 1`; so head, get and list use the same loop (the brief names put and delete).
- `put` (both kinds) refuses over 4 MiB and a SHA-256 that is not the bytes'. The folder's `get` refuses over 4 MiB; the bucket's asks for `Range: bytes=0-4194304`, so a larger file is refused, not cut.
- `NoSuchBucket`, also a 404, is an error, not a missing file.
- `store.mjs` does not import `format.ts`: the second check is its own pattern plus the tile range of a square. The test builds the accepted keys with the five functions.
- No tsconfig covers `tools/`, so the typecheck phase does not check these two files.

## Skipped

- No real bucket: the checksum, range, list and delete answers are proven against a recording client only. The first real run is item 39.TLFC-1 of `docs/HUMAN_TODO.md`.
- Decision lines: `.tmp/decisions/TLFCS11.md`.
- `docs/HUMAN_TODO.md` (owned by TLFCS16): item 39.TLFC-1 already asks for `ListBucket` on `p/finder/*`; this step needs it, since without it S3 answers 403, not 404, for a missing file. Nothing to add.

## Not yet done

- The independent review of this step.
