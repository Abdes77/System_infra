# TAS9S04 · Procedures and clean-up

## Outcome

A user can hand their own upload to the assistant, see its state and take it back. Contract
`packages/api-contract/src/contract/assistant-files.ts` (group `assistantFiles`), handlers
`packages/server/src/procedures/assistant-files.ts`, database work `packages/server/src/assistant/files/store.ts`.
All three: feature `assistant.files`, scope `tenant`, effect `change` (`get` too: it may store the reading), no grant, not public.

- `add({ fileId }) → { state, kind, code? }`
- `get({ fileId }) → { name, state, kind, pages, code?, notices }` (`pages` null until read)
- `remove({ fileId }) → { removed: true }`: deletes the row; the file itself is left to `files.sweep`.

Rules:
- **Whose file.** Only a `tenant.file_objects` row of kind `attachment`, `uploaded_by` the caller, `record_id` and `attached_at` null. Anything
  else is `NOT_FOUND`: no such id, another tenant's, a colleague's, held by a record, older than 24 hours, `uploading`, `clean` with `deleted_at` set. A file
  that is `infected` or `failed` is found even with `deleted_at` set (its scan removes the bytes at once): it answers `file_blocked`.
  The check runs on every call, also when the assistant's row exists: once a record holds the file, the row is reached by nobody.
  `get` and `remove` need the row as well, not expired.
- **Who.** `NOT_FOUND` from all three for a support session (`session.supportStaffId`), a preview (`previewAsked(headers)` of `device/mode.ts`) and a tenant without
  `files.attachments` (the request path checks only `assistant.files`). One function `mayUseFiles(ctx)` in `store.ts`, checking both keys; TAS9S05 uses it too.
- **State.** `scanning` is `waiting`. `infected`, `failed`: `unreadable`, code `file_blocked`. `clean`: read once, then `ready`, or `unreadable`
  with the reader's code. Kind from `kindOf(content type)`; no reader: `kind_not_readable`, without reading bytes.
- **Reading** happens in `add` or `get`, whichever first finds the file clean, outside any transaction, by `readStored(ref, { contentType, name, size })` in
  `stored.ts`, which TAS9S05 uses too: for `text/plain` and `text/csv` only bytes 0 to `TEXT_READ_BYTES` with `readRange`, `complete` false when the file is larger; else `read`; then `readContent`.
  A test looks at the byte range asked for a 25 MB text. Missing bytes: `damaged`. A store that fails throws, the row stays `waiting` and the next `get` tries again. The result is
  stored by one `commitChange` whose update asks for `state = 'waiting'`; who comes second writes nothing and answers the stored row.
  For a picture only kind, state and `sha256` are stored, never bytes. `lines` as `[page, text]` pairs (table 4630).
  `sha256` is always the hash of the stored original, `file_objects.sha256` (computed from the object only when that is null), never of the cut copy: TAS2 finds the same paper again by it.
- **`add` twice** answers the present state. `expires_at` is the file's `created_at` plus 24 hours, the moment `files.sweep` may remove its
  bytes. At most 20 at a time: under a per-user advisory lock (as `lockUploader` in `procedures/files.ts`), count the user's unexpired rows
  whose file is still held by no record and not deleted; the 21st is `VALIDATION` `too_many`.
- **The stop for all.** If TAS1's refusal is in the tree (`assistantMode()` asked before `voice.*`), all three use the same refusal, with a test. If not, write under
  `For the track session:` that TAS1 adds it (`autobuild/specs/TAS1/SPEC.md`, Q46.34).
- No object store: `CONFLICT` `files_not_configured`, as `files.*`.
- Every write through `commitChange` with at least one event (topics `assistantFiles.added`, `.read`, `.removed`, `.swept`); audit and event hold
  the file id, state and code, never name, line, or notices.

**The job** `assistant.files.sweep` in `packages/server/src/jobs/assistant-files-sweep.ts`, daily per tenant, queue `bulk`, feature `core` (rows go even
when the key was switched off). The spec calls it `assistantFiles.sweep`; job names must be lower case (`JOB_NAME` in `packages/jobs/src/registry.ts`).
In pages it deletes rows past `expires_at`; of younger rows whose file a record holds or whose bytes are gone it sets `lines` to null and keeps the rest until expiry, because
TAS2 asks whether the same `sha256` came in the last 24 hours. It ends within the slice with `again` and changes nothing when run twice. Register it in `registerServerJobs()`.

If `packages/server/src/assistant/rules/` exists in the tree (TAS8 merged), add `rules/assistantFiles.ts` with all three `never`, as its
neighbours do. If not, do nothing: TAS8 adds the rows; write that under `For the track session:` in the report.

**Tests.** `packages/server/test/assistant-files/procedures.test.ts` (over the API with the local store, helpers of `test/files/support.ts`): every
rule above, the file taken by a record between `add` and `get`, two `get` at once store one reading, the 20 under two `add` at once, feature off.
`sweep-job.test.ts`: each rule (held: lines gone, hash there; after 24 hours: row gone), the run killed between two pages and run again, run twice, another tenant untouched.
Isolation: `test/isolation-inputs/assistant-files.ts` (all three swap in B's file id) and `test/isolation-jobs/assistant-files.ts` (with a control that
A's expired row goes), with the seeded files in `test/isolation/world.ts` and its `TenantIds`.

K1 took 219 s of its 240 s in the last recorded acceptance and the limit is not raised: seed with plain SQL as `seedKnowledge` does, and put every case
K1 does not ask for in `test/assistant-files/`, not in `test/isolation/`. K1 must take under 240 s with nothing beside it; if not, make the
new seeding cheaper in this step. Report its time before and after.

## Read

- `docs/ARCHITECTURE.md` line 2242 (the row of `files`)
- `packages/server/src/procedures/files.ts`; `packages/server/src/jobs/file-jobs.ts` lines 60 to 215 and 485 to 545; `packages/server/src/jobs/index.ts`
- `packages/server/src/assistant/files/readers.ts`; `packages/db/migrations/tenant/4630_assistant_files.sql`; `packages/server/src/device/mode.ts`
- `packages/api-contract/src/contract/files.ts`; `docs/HOWTO.md`: "Set `effect` on a new procedure", "Add a job", "Add a schedule"
- `packages/server/test/isolation-inputs/files.ts`, `knowledge.ts`; `packages/server/test/isolation-jobs/README.md`, `files.ts`; `seedKnowledge` in `test/isolation/world.ts`

## Owns

- the new files named above; one row in the procedure table of `docs/ARCHITECTURE.md` section 10, after the row of `files`, in its form:
  ``| `assistantFiles` (feature `assistant.files`) | `add`, `get`, `remove` (track TAS9: …) |`` (`packages/api-contract/test/contract.test.ts` compares that table with the contract); added lines in `api-contract/src/contract/index.ts`, `server/src/procedures/index.ts`, `server/src/jobs/index.ts`,
  `test/isolation/world.ts`, `test/isolation-inputs/types.ts` (others add lines there too: keep yours together)

## Do not change

- `procedures/files.ts`, `jobs/file-jobs.ts`, `files/detect.ts`, `tools/kpi/**`, `tools/accept/**`.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- Provides to TAS9S05 `ownFile(ctx, fileId)` in `store.ts`: the caller's own file, read if needed, as `{ name, contentType, state, kind, code, pages, lines,
  notices, sha256 }` or `NotFoundError`, under exactly the rules above. The procedures to TAS9S06.

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests. Then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs them again). Last, when
every file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile
(20 to 25 minutes on this container):

```sh
mkdir -p .tmp/tas9; cat > .tmp/tas9/verify.sh <<'SH'
L=.tmp/tas9/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas9/verify.sh TAS9S04 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S04.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S04.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`.

## Done when

- `pnpm test packages/server/test/assistant-files packages/server/test/billing-stage/matrix.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/api-contract/test/contract.test.ts` passes
- `pnpm kpi:k1 --gate` passes and names the table, three procedures and the job as covered, in under 240 s; the report gives its time
- `pnpm check:contract` and `pnpm check:frozen` pass
- the commands above pass and the report has its `Verify: exit 0` line

## For the reviewer

You did not see the work; this decides who reaches which file. Follow every query: tenant, user, held, deleted, expired. Look for a difference
between "not yours" and "does not exist" in answer or time spent reading, for a name or line in an audit row, event, log or error, and for bytes
read inside a transaction.
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- What the model gets, attachments of records (TAS9S05); any screen (rule 16).

## K1 and the local test database

K1 is measured on a fresh local test database, so that what earlier runs left in `erp_test` plays no part. The time still varies with the container: on fresh databases the same
code took 188 to 263 s on 23 December 2026, and the base without this track 185 to 257 s. The limit of 240 s stays. A run over it is reported with its time, never hidden. Before a K1 run, with no other test running:

```
pg_ctlcluster 16 main start >/dev/null 2>&1; su postgres -c 'dropdb --if-exists erp_test' && pnpm db:setup && pnpm db:migrate --target test
```

Second attempt: the first built everything and stopped only at the K1 time (`autobuild/reports/TAS9S04.md`). Its work is in the working tree. Check it against this brief, measure K1 this way, and
bring the report up to date. The full verify of the first attempt stays valid only if no code file changes; else run it again.
The gate prepares the database in the same way before its K1.
