# TAS9S07 · Independent review: who reaches which file (before its gate: SPEC, Fable usage)

## Outcome

`attachmentForModel` is a new way to the bytes of attachments, which is a change to permissions (`docs/REQUIREMENTS.md` section 12). This step attacks the finished
track, repairs what it finds, and then a reviewer who saw none of it reviews it before the merge. You did not build the track.

Write `packages/server/test/assistant-files/attacks.test.ts`, each case with a control that shows the same call works where it belongs, titled `TAS9 attack <n>: …`:

1. Tenant A's file id used by B, and by a colleague in A, with `assistantFiles.add`, `get`, `remove` and `fileForModel`: `NOT_FOUND`, the same answer as for an id that does not exist.
2. The uploader of a hostile file reads it as themselves; then the record holds it and a colleague reads it with `attachmentForModel`: the colleague gets one closed block per page, no
   mark of their own prompt is opened or closed, by content or by name.
3. The colleague loses the role, or the field becomes hidden, or the file leaves the field between two calls: the next call refuses.
4. The uploader loses the right to the record after attaching: neither `fileForModel`, `assistantFiles.get` nor `attachmentForModel` gives the file.
5. A record id, type, field and file that belong to four different places, in every mix: `NOT_FOUND`, and no object is read from the store.
6. Support session, preview (read-only, live, as roles), feature off, `files.attachments` off: nothing.
7. A photo whose header lies about its kind or size; hidden data in it: refused, cut out.
8. **Nothing leaks**, looked for in what `assistantFiles.*`, `assistant.files.sweep`, `fileForModel` and `attachmentForModel` write: compare only rows, events and lines written after the upload was
   completed. (`file_objects.name` and the audit row of `files.uploadStart` hold the name by the existing design; that stays.) A marker in the name, the text, a CSV cell and the hidden data of a photo, sent through every path that fails (damaged, too slow, a reader that throws, a
   store that fails, the job, a refused call). It is in no console line, no error given to `reportError`, no audit row, no outbox payload, no command log, no job record.
   Bytes and lines only in `tenant.assistant_files.lines` of that user, and `lines` is empty after the clean-up job once a record holds the file.
9. Two calls at once and a call killed after reading and before storing: one stored reading, nothing half written.

A defect found is repaired here with its case. A defect of security that reached the code also gets an entry in `docs/security/findings.json` and `findings.lock.json`
(next free `F-` number, `step` `TAS9S07`, `closedBy` the test file, which contains the id), then `node tools/checks/findings.mjs --report --write`. None found: no entry.

## Read

- `packages/server/src/assistant/files/*.ts`; `packages/server/src/procedures/assistant-files.ts`; `packages/server/src/jobs/assistant-files-sweep.ts`
- `packages/server/src/procedures/files.ts` lines 60 to 100 and 303 to 335; `packages/records/src/store/attachments.ts` lines 125 to 265
- clause 5.4 of `docs/contracts/permissions.md`; `packages/server/test/security/F-12-scrub.test.ts` (catching console lines)
- the header comment of `tools/checks/findings.mjs`

## Owns

- `packages/server/test/assistant-files/attacks.test.ts`; repairs in the files of TAS9S01 to TAS9S05 named in their briefs (never the applied migration);
  `docs/security/findings.json`, `findings.lock.json` and the generated lines of `docs/BUILD_REPORT.md` when there is a finding

## Do not change

- `packages/records/**`, `packages/permissions/**`, `tools/**`. Existing tests are not loosened. K1 is near its 240 s, which the gate holds: new cases stay out of `test/isolation/`.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- The exports of `assistant/files/index.ts` keep their shape: TAS2 and TAS12 build on them (optional members may come later, such as TAS12's page pictures).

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
nohup setsid bash .tmp/tas9/verify.sh TAS9S07 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S07.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S07.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`, `Findings: …`.

## Done when

- `pnpm test packages/server/test/assistant-files` passes with at least nine titles `TAS9 attack`
- `node tools/checks/findings.mjs --closed TAS9S07`, `--schema` and `--report` exit 0
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- the commands above pass and the report has its `Verify: exit 0` line and `Findings:` (each with its case, or "none")

The track session follows `autobuild/SPEC.md`, "Independent review", before it runs this step's gates.

## For the reviewer

You are the independent review of a change to permissions; you saw none of the work. Read the whole track, not only this step's diff:
`packages/server/src/assistant/files/`, the procedures, the job, migration 4630. The question: can anybody, with any input, get a byte, a line or the name of a file that
`files.download` or `files.pending` would not give them at that moment? Read once as the sender of a hostile file and once as a colleague. Then: does anything of
a file stay longer than a day or stand in a log. Repair with a case for each finding; name each finding's severity in your report.
If `autobuild/plan.json` names `opus` as reviewer of TAS9S07, add this row to the table of `autobuild/FABLE_OWED.md`, with the commits:
`| TAS9 | TAS9S07 (review) | independent review of attachmentForModel and who reaches which file (permissions), done on Opus at high | <commits> |`
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- What the assistant may do (TAS8), what it does with a file (TAS1, TAS2).

## K1 and the local test database

K1 is measured on a fresh local test database, so that what earlier runs left in `erp_test` plays no part. The time still varies with the container: on fresh databases the same
code took 188 to 263 s on 23 December 2026, and the base without this track 185 to 257 s. The limit of 240 s stays. A run over it is reported with its time, never hidden. Before a K1 run, with no other test running:

```
pg_ctlcluster 16 main start >/dev/null 2>&1; su postgres -c 'dropdb --if-exists erp_test' && pnpm db:setup && pnpm db:migrate --target test
```

The gate prepares the database in the same way before its K1.

## Note from the review of TAS9S05

Lines of a file may still hold U+2028 and U+2029. They cannot break out of the `<file>` block, but they can imitate a further numbered line. Decide it here: repair it with a case, or record why it stays.
