# TLFCS11 · The import's store

## Outcome

The import can put, look at, read and remove the catalogue's files, in a folder or in the bucket, with a key of its own that reaches no tenant's file. The app cannot write there (TLFCS07); this is the only code that does, and it lives in `tools/`.

## Read

- **A draft of this step is already in the working tree** (made in `/home/user/tlfc-prep/S11`; its note is `/home/user/tlfc-prep/S11/.tmp/draft-note.md`). Take over only `tools/finder/store.mjs`, `tools/finder/test/store.test.ts` and the lines of `.env.example`: its copies of TLFCS03's files are older than what is in the tree. Check it against this brief, which is newer, complete it, and run everything yourself; nothing in the note counts as proven.

- packages/server/src/finder/catalogue/format.ts, the five key functions; packages/server/src/adapters/object-store.ts lines 218 to 330 (how the app opens the bucket, checksum, `stat`, errors)
- tools/backup/s3.mjs and tools/backup/test/fake-s3.ts (an S3 driver of a tool, a recording client, errors without key, host or credential: reuse `cleanText` by import if it fits)
- .env.example lines 279 to 296

## Contract

`tools/finder/store.mjs`, run under `tsx`:

```ts
openFinderStore(env, options?: { client?: S3Like }): {
  kind: 's3' | 'local';
  /** Length and SHA-256 (hex) of the stored bytes; null when there is no such file. */
  head(key: string): Promise<{ size: number; sha256: string | null } | null>;
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, bytes: Uint8Array, sha256: string): Promise<void>;
  /** Removes every file of one release; answers how many. */
  removeRelease(release: string): Promise<number>;
}
```

- **Variables of its own:** `FINDER_S3_BUCKET`, `FINDER_S3_REGION` (default `eu-central-1`), `FINDER_S3_ACCESS_KEY_ID`, `FINDER_S3_SECRET_ACCESS_KEY`. It never reads an app key: `FILES_S3_*` give every tenant's files. With `FINDER_S3_BUCKET`: S3, and both key variables are required. Without it: outside production the folder `FILES_DIR` or `.tmp/objects`; **in production (`NODE_ENV` or `APP_ENV`
  `production`) an error that names the missing variable**, also when `FILES_S3_BUCKET` is set. The four variables go into `.env.example` with a comment (only the import, never a hosted app).
- Keys: only what `squareFileKey`, `indexFileKey`, `regionPartKey`, `postalPartKey` and `cityPartKey` can build is taken (the draft lacks two of them), checked again here by one pattern; `removeRelease` checks the release name and lists and deletes under `p/finder/places/<release>/` alone, and leaves out any listed key that does not begin so.
- S3: `PutObjectCommand` with `ChecksumSHA256`, content type `application/gzip`; `HeadObjectCommand` with `ChecksumMode: 'ENABLED'`; `get` at most 4 MiB; the list by pages of 1,000 (a release has more than 10,000 files in the US alone), deletes in lots of 1,000, an error in a delete answer is an error. A put or delete that fails for a passing reason is tried again at most 3 times.
- Folder: `put` writes a temporary file beside it and renames; no `.json` beside it; `head` reads and hashes; the layout is the one the app's local store reads (`<dir>/<key>`).
- An error's text holds the action, the error's name and status; never a key of the bucket's account, host, bucket or credential.

## Owns

- tools/finder/store.mjs, tools/finder/test/store.test.ts; .env.example (these four lines and their comment)

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Consumes `format.ts` (TLFCS03). Provides `openFinderStore` to TLFCS12, TLFCS13 and TLFCS17.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/finder`, `node tools/checks/env-example.mjs`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS11 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS11.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS11.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- with a recording client: exact commands, keys, checksums; paging over 2,500 files; a partly failed delete; three tries and then the error; an error that shows no secret, host or bucket (the test puts each into the client's error text)
- both kinds: put, head, get, a second put with other bytes, a missing file, `removeRelease` leaves another release and a file under `t/` as they were; each of the five kinds of key is taken
- refused, with nothing sent and nothing opened: a key under `t/`, `..`, another prefix, a malformed release (15 spellings)
- the variables: production without `FINDER_S3_BUCKET` but with all `FILES_S3_*` set is an error, and no value of `FILES_S3_*` ever reaches the client; a bucket without its key is an error
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`

## For the reviewer

You did not see the work. Look for a way to write or delete outside `p/finder/places/<release>/`, for a fallback to the key of the app, and for a secret in an error.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Order of writing, crashes, the database (TLFCS12); the command (TLFCS13).
