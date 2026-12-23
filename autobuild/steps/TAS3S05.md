# TAS3S05 · Keeping recordings, for the workspaces that want it

## Outcome

When a workspace switched `voice.keepRecordings` on, the sound of each successful transcription is stored for 30 days. Only the person who spoke can list and remove it, not a colleague, not an administrator, not support, and it does not leave with the archive staff make of a workspace. After 30 days a daily job
removes it, and whatever moment a process dies at, no sound is left behind without a row that leads the job to it.

## Read

- autobuild/SPEC.md: Q46.77, Q46.79 (attack case 4: tenant A's recording id used by B, and by a colleague in A, is `NOT_FOUND`)
- packages/server/src/voice/transcribe.ts, packages/server/src/procedures/voice.ts, packages/server/src/voice/settings.ts, packages/db/migrations/tenant/4620_voice_recordings.sql
- docs/HOWTO.md: "Store a file of a new kind", "Add a job", "Add a schedule"
- packages/server/src/print/outputs.ts from `finishOutput` (a `file_objects` row in the same change) and packages/server/src/jobs/print-outputs-cleanup.ts (the cleanup to follow); packages/server/test/print/cleanup.test.ts (its test, with the seam of the object store)
- packages/server/src/adapters/object-store.ts lines 85 to 112; packages/server/src/settings-module/index.ts (`moduleSettingsFor`)
- packages/server-admin/src/procedures/export.ts from line 95 (`catalogTables`, `exportTenant`) and packages/server-admin/test/export-delete/export-delete.test.ts from line 304
- packages/server/test/isolation-jobs/README.md and print.ts; packages/server/test/isolation-inputs/types.ts and packages/server/test/isolation/world.ts at `printOutputId` (three places)

## Owns

- packages/server/src/voice/recordings.ts, packages/server/src/jobs/voice-recordings-sweep.ts and its lines in jobs/index.ts; the two new members of the contract and of procedures/voice.ts; the keeping in transcribe.ts
- packages/server/test/voice/{recordings,recordings-sweep,recordings-isolation}.test.ts; `voiceRecordingId` in types.ts and world.ts; isolation-inputs/voice.ts; isolation-jobs/voice.ts; `voice.recordingList` in the list `reads` of packages/server/test/billing-stage/matrix.test.ts
- the exception in packages/server-admin/src/procedures/export.ts, `VOICE_RECORDING_KIND` in packages/server/src/index.ts, packages/server-admin/test/export-delete/voice-recordings.test.ts

## Interfaces

- **Storing**, after the provider answered with text and before the answer: `moduleSettingsFor(ctx).value('assistant', 'voice.keepRecordings')`; off: nothing is written. On, in this order: (1) one `commitChange` (actor the user, audit `voice.recording.kept` with id, seconds, language and bytes only)
  writes the `voice_recordings` row and its `tenant.file_objects` row, kind `voice_recording`, status `uploading`, name `<file id>.<extension>`; (2) `objectStore().write`; (3) a second change sets the status `clean` (the kind was read from the bytes; no scan). So a process killed anywhere leaves a row, never sound without one. `kept: true` only after (3).
  A failure in any of them, no object store, or no room in the quota `storage.bytes` (`checkQuota`): the text is still answered, `kept: false`, one log line with a code and no id, sound or text. The transcript is never stored.
- **At most 4 seconds** for all of the storing together (the function ends at 30 s, listening may take 20, and the store's client has no limit of its own). When they are over: the text goes out with `kept: false`, step (3) never runs, a write that ends later changes nothing, and the row stays `uploading` for the sweep.
- `voice.recordingList({ limit? (1 to 100, default 50), cursor? }) → { recordings: { id, seconds, lang, createdAt, expiresAt }[], nextCursor, keeping }`, effect `read`: the caller's own, newest first, not past `expiresAt`, only those with status `clean` and not deleted. No file id, no link: there is no procedure that plays a recording. `keeping` is the setting now: a member can learn before speaking that the sound will be kept (`UI deferred:` the microphone shows it before the first recording).
- `voice.recordingRemove({ id }) → { ok: true }`, effect `change`: the caller's own row or `NOT_FOUND`. The sound first, then in one change the row goes, the file row gets `deleted_at`, audit `voice.recording.removed`. Twice at once: one removes, the other is `NOT_FOUND`; a call after a kill between the two steps ends the work.
- Both: feature `assistant.voice`, `FORBIDDEN` in a support session and a preview.
- **`voice.recordings.sweep`**, daily, queue `bulk`, **feature `core`** (as `print.outputs.cleanup`: a workspace that loses `assistant.voice` must still lose its recordings after 30 days). A slice of at most 200 rows: past `expires_at`, or whose file is still `uploading` after one hour. Sound first, then row and file row in one `ctx.commit`;
  a sound that cannot be removed keeps its row for the next run; `again` after a full slice; stops at `ctx.signal`.
  **After a tenant restore** (`voice_recordings` is `keep`, `file_objects` is `restore`) two more rules: a recording without a file row is swept **at once**, not after 30 days; and a `file_objects` row of kind `voice_recording`, not deleted, older than one hour, without a `voice_recordings` row (removed after the snapshot, brought back by the restore): sound first,
  then `deleted_at`, else it counts in `storage.bytes` for ever. That second read names the statuses and only rows created in the last 90 days (a recording lives 30 days; this assumes that a restore reaches back at most 60: a decision line), which keeps it an index range on `file_objects_sweep_idx`; prove it with `explain`.
- **The staff export** (`exportTenant`) writes every table and every file. It leaves out the table `voice_recordings`, the `file_objects` rows of kind `voice_recording` and their bytes, else staff and whoever gets the archive hears what people said. Say it in the head comment. Decision line: the export is not complete here, on purpose.
- Switching the setting off keeps what is there until its day; the person can remove it.
- **The assistant's rule rows** (TAS8's check wants one per procedure; `main` is merged only at the end, so do not look for its folder). Write the finished file into the report under `For the chain session:`, with the sentence "whichever of TAS3 and TAS8 lands second adds this file":
  `packages/server/src/assistant/rules/voice.ts`: `defineRules('voice', {...})` with `voice.transcribe`, `voice.speak`, `voice.recordingList`, `voice.recordingRemove`, each `{ class: 'never', why: '<one English sentence>' }` (the microphone is the person's; recordings are only the speaker's), in the form of `docs/design/part-46.md` 4.1.

## Rules of this track

- No account, no key, no paid call: tests use an injected `fetch`, a server on 127.0.0.1 or the stand-in, never the vendor.
- Sound, text heard, text to speak and the provider's key never reach a log, an error message, a trace or a table (the one
  exception is the kept recording of TAS3S05). A missing variable never stops the app from starting.
- Tracks TAS8, TAS9 and TAS10 are built beside this one: in shared files add lines, restructure nothing. Decisions are lines
  `- TAS3S05: …` in the section `## Final build, track TAS3` at the end of docs/DECISIONS.md (make it if it is missing).

## Commands

`pg_ctlcluster 16 main start` first. While you work, the step's own checks: `pnpm test packages/server/test/voice packages/server/test/billing-stage packages/server-admin/test/export-delete`, then once `pnpm kpi:k1 --gate` (about 220 s, in the background; it runs the whole isolation folder).
Then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (44 s, 4 s, 76 s; the gate runs them again). Last, when
every other file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile. Expect
about 30 minutes (1,820 to 1,910 s measured by the neighbour tracks); over 1,000 s is no failure of this step.

```sh
mkdir -p .tmp/tas3; cat > .tmp/tas3/verify.sh <<'SH'
L=.tmp/tas3/verify-$1.log; rm -f $L; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/verify.sh TAS3S05 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S05.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S05.log
```

Repeat the last line until `VERIFY-END` shows. Exit 0: the report gets the line `Verify: exit 0 in <n> s`, from the first
character, no bullet. The gate reads the last line of the log and refuses a log older than changed code: after a later edit of code
or a test, run it again. A red test caused by an earlier step of this track is repaired here and named under `Deviations:`; one that
has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its name. Never raise a limit, skip or loosen a test.

## Done when

- `recordings.test.ts`: off writes no row and no object; on gives `kept: true`, the bytes in the store equal the sound, and the row 30 days; a failed transcription keeps nothing; every failure of storing, a store that never answers among them (4 s, injected clock or limit), still answers the text with `kept: false`; a write that ends after that never makes the recording appear; `keeping` follows the setting; the transcript is in no table, audit row or event
- killed after (1), after (2) and between the two steps of a removal (a throwing seam of the object store): nothing is listed that cannot be removed, and the next sweep leaves no object and no row
- `recordings-sweep.test.ts`: 29 days stays, 31 days goes, run twice and twice at once changes nothing more, a removal that fails is tried again, 201 rows take two slices, both directions of a restore (row without file, file without row), another tenant's rows and other kinds of files are untouched, it runs with `assistant.voice` off
- `recordings-isolation.test.ts`: B with A's id, a colleague, an administrator and the owner of A with another member's id, a support session: `NOT_FOUND` or `FORBIDDEN` and nothing changed; the list shows only the caller's own
- `voice-recordings.test.ts` (server-admin): the archive of a workspace with a recording holds neither its bytes nor a line about it, and everything else as before
- `pnpm kpi:k1 --gate` exits 0 within 240 s with the two procedures, the table and the job covered; its seconds stand in the report
- the report has the four rule rows and the line `Verify: exit 0 in <n> s`

## For the reviewer

You did not see the work. A new access rule: only the speaker. Try as a colleague, administrator, owner, staff in a support session, staff with the export, and after a restore. Then kill the process, in thought and in a test, between every two writes: is there ever sound without a row, or a row nobody sweeps?
Run the step's own checks and the three `node tools/verify.mjs --only …` phases. Run the full `pnpm verify` **only if you changed
product code** (anything but tests and documents), with `bash .tmp/tas3/verify.sh TAS3S05` as under "Commands" (about 30 minutes); the
gate asks for it then. This replaces "keep pnpm verify passing" of your prompt and rule 4. A second implementation of something the
repository already has is a MUST.

## Out of scope

- Playing or downloading recordings; keeping spoken answers; the screens (list and remove; the switch): `UI deferred:`
