# TLFCS07 · Shared reading in the file store

## Outcome

The file store can read one kind of file that belongs to no tenant: the catalogue under `p/finder/`. It can read nothing else in that way, and
nothing can be written, listed, linked to or deleted there through it. **This changes tenant isolation:** so far no caller could name a key at all.

## Read

- **A draft of this step is already in the working tree** (made in `/home/user/tlfc-prep/S07`; its note is `/home/user/tlfc-prep/S07/.tmp/draft-note.md`). It is complete but for the full verify and the decision lines. Check it against this brief, which is newer, complete it, and run everything yourself; nothing in the note counts as proven.

- packages/server/src/adapters/object-store.ts, whole (its first lines state the rule that is opened here); packages/server/src/adapters/index.ts lines 100 to 125
- packages/server/test/files/object-store.test.ts and support.ts; packages/server/test/isolation/part-03.test.ts, its first 80 lines (how an isolation case is written)
- docs/design/part-39.md section 9.2, last paragraph; autobuild/SPEC.md Q39.206

## Contract

Design 9.2: "The file store has only tenants' files today (`adapters/object-store.ts`); TLFC adds `readShared(key)` to the server's adapter, and writing exists only in the import program." In `ObjectStore`:

```ts
/**
 * Every byte of a shared file of the platform, under `p/finder/` alone; null when it does not exist. Never a tenant's file:
 * a key of another form is refused before anything is asked of the store.
 */
readShared(key: string): Promise<Uint8Array | null>;
```

- `sharedKey(key: unknown): string` beside `objectKey`, used by both stores, by an allow list and not by a list of bad things: `p/finder/` followed by 1 to 6 parts separated by one `/`, each part
  `[A-Za-z0-9][A-Za-z0-9._-]{0,79}`, no part holding `..`, at most 300 characters, a string, matched to its very end (a trailing line break fails). Everything else is `bad_input` with a message that does
  not repeat the key. So `t/…`, `/p/finder/…`, `P/finder/…`, `p/finder/../t/…`, `p/finder/%2e%2e/t/…`, `p//finder/…`, `p/finder//…`, `p\\finder\\…`, look-alike letters, a null character, an object with `toString` are all refused.
  The key is used exactly as checked; it is never decoded, normalised or trimmed.
- At most 4 MiB packed: S3 is asked for `Range: bytes=0-4194304`, the local store looks at the size first; more is `store_failed`. An empty object is an empty answer, not null.
- S3: `GetObjectCommand` with the store's own bucket and credentials; missing (404) is null; any other failure is `store_failed` as today (a bucket that may not be listed answers 403 for a missing key: that stays an error, never "no file").
- The local stand-in reads `<dir>/<key>`; after resolving links the file must still lie under `<dir>/p/finder/` and have one name only (a hard link cannot be seen by resolving), else `store_failed`; a folder is null, as S3 has no object there.
- No other method changes. There is no `writeShared`, no `statShared`, no link, and no route answers a shared file: `routes/files-local.ts` still builds tenant keys only.
- The header comment of the file is brought up to date: what is still true for tenants' files, what is new, and why it cannot reach them.

## Owns

- packages/server/src/adapters/object-store.ts, packages/server/test/files/shared-read.test.ts, packages/server/test/files/shared-support.ts (the refused spellings, used by both tests), packages/server/test/isolation/finder-shared.test.ts
- packages/server/src/adapters/index.ts only if a name must be exported; packages/server-admin/test/restore/dry-run.test.ts only if its hand-made store no longer typechecks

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

- Provides `readShared` to TLFCS08. The import writes its files itself (TLFCS11) and does not use this adapter.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test packages/server/test/files packages/server/test/isolation/finder-shared.test.ts packages/server/test/isolation/part-03.test.ts packages/server-admin/test/restore/dry-run.test.ts`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS07 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS07.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS07.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- `shared-read.test.ts`, for both stores (S3 with a recording client): at least 60 refused spellings, each with nothing sent to S3 and nothing opened on disk; the good forms are read byte for byte
- `finder-shared.test.ts` (K1): tenants A and B each have a file; no key built from their ids, in any of the spellings above, plain or as a link inside `p/finder/`, returns a byte of either; `removeTenant(A)` leaves the shared files, and a shared read
  after it still answers; a tenant's own `read` cannot reach a shared file
- a file over 4 MiB, a missing file, an empty file and a refused request each have a case, on both stores
- every test of `packages/server/test/files` passes unchanged
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0`
- the report has a section `For docs/THREAT_MODEL.md:` with the row TLFCS18 will add (what is opened, what closes it, which test proves it)

## For the reviewer

You did not see the work. This is a change to tenant isolation (docs/REQUIREMENTS.md section 12). Try to make `readShared` return a byte under `t/`, on S3 and on disk: spellings, encodings, types that are not strings, a key that changes between check and use, links, limits. Check that no caller passes text of a request into it, that no error or log carries a key of a tenant, and that nothing but reading was opened. Say in the report in one sentence whether a tenant's file can be reached.
If you changed a file, run the step's tests, the three `--only` phases, `pnpm test packages/server/test/isolation packages/db/test/security` and
`pnpm kpi:k2 --gate` again; the full verify is run again by TLFCS17 (this replaces "keep pnpm verify passing" of your prompt). This step is also part of the
combined review on Fable that the track session starts before TLFCS17 (`autobuild/steps/TLFC-fable-review.md`); it does not replace yours.

## Out of scope

- Unpacking, the index, memory (TLFCS08); writing (TLFCS11).
