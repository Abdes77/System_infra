# TIMPS2S06 · The independent review

> **You did not see this work.** docs/REQUIREMENTS.md section 12 asks for a review by an agent that did not. If you built or reviewed an earlier step of this track, stop with `STATUS: BLOCKED`.
> The track deletes a customer's records from a job: it does not merge without this step. It runs on opus at high in place of Fable, with a line in autobuild/FABLE_OWED.md.

## Outcome

Someone who knows only the requirements has tried to make the undo delete, change or tell something it must not; every finding is repaired with a test that fails without the repair, and K1 and K2 are whole.

## Read

- docs/REQUIREMENTS.md section 12; autobuild/SPEC.md whole; docs/design/part-40-core.md C5, C17, C19, 5.4, 5.6, section 6 (the points under TIMPS2)
- The track's code: `git diff origin/main...HEAD -- packages`. Form your own list **before** you open a report in autobuild/reports/.

## Owns

- Every file this track made or changed, for repairs and their tests. `intake-cases/` and `part-40-undo*`: only added or stricter cases; each change listed with its reason (a changed title on a line `- was: <old title>`)
- **autobuild/FABLE_OWED.md** (added lines only): this brief is your leave to write that file, against builder rule 11

## Do not change

- `packages/intake/**`, `packages/intake-files/**`, `packages/server/src/intake/{sources,documents}/**`, `packages/jobs/**`: other tracks'. No file
  `load.ts` or `preview.ts` in `packages/server/src/intake/`: track TIMPS, built at the same time.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED), `apps/**`, `docs/design/**`, `autobuild/UI_DEFERRED.md`.

## Interfaces

**Examine**, each with what you tried and what happened:

1. Whose rights: every write of the undo goes through the person's store of this moment. Take a role, a field, the membership away between two slices, and between the read and the write. No path uses a system policy or the shared 30-second caches.
2. It deletes nothing it did not create: every way a ledger row, a link or a command id can name a record the import did not make (another project's link, two source rows of one record, an id used again, a record of another type with the same id, a row of a run of `people`).
3. The version rule: present version, link, later saves less what was taken back. Look for a person's save that is overwritten or deleted without a trace: between the reads, before a second load, in a pass 2, after a restore, over 50 saves, on a field that left the type.
4. `isPointedAt`: every delete rule, both layouts; what a person can learn from `in_use` about a record they may not see (yes or no, nothing else, and only with the right to delete); a pointing record saved between the question and the delete (what DECISIONS says is left, and no more).
5. Never twice, never half: stops at every commit; a load whose import is still writing when the undo starts; the command log emptied; two undo runs one after the other; an old id sent late; the 30 days and the sweep at work during a start.
6. Case 18: a restore before and inside an undo, in both layouts, and a second restore; a load the restore cut.
7. The mark: can a person make a write of their own quiet with an undo id; does any write of the undo get loud when the run was quiet, deletes included.
8. The procedures: every refusal and its order, the lock, colleagues and administrators, previews; `kept` and `hidden`; no value, name, source key or count in an answer, log, notice, event or audit entry that is not the owner's (the audit list for a reader without rights).
9. The index 4007 under load: built concurrently, used by the queries (`explain`), no line in a list missing.
10. The frozen clauses: none changed. Nothing of other tracks changed; the shared lists only got single lines.

Then take out, one at a time, each condition of undo.ts and of the start, see a test fail, put it back; list each trial. A condition nothing holds gets a test. A finding outside this track goes under `For the chain session:`, not into the code.

**FABLE_OWED.md**, one line at the end of the list: `- TIMPS2 TIMPS2S06: independent review of the undo of an import (tenant isolation and permissions: it deletes records with a person's rights), and the reviews of S02 to S05b, done on opus at high — commits <hashes>; autobuild/reports/TIMPS2S06.md`.
The hashes: `git log --oneline --grep '^TIMPS2S0'`. The reports move to autobuild/archive/TIMPS2/ at closing: S07 looks after the path.

## Done when

- `node autobuild/steps/timps2-gate.mjs beside packages/server/test/intake/undo packages/server/test/intake/loaded-run.test.ts packages/server/test/intake/mark.test.ts packages/server/test/intake/settle packages/server/test/intake/sweep.test.ts packages/records/test/links-pointed.test.ts packages/records/test/writes-since.test.ts packages/server-admin/test/restore/intake-undo.test.ts` exits 0
  (the rest of `test/intake`, other tracks' suites and a speed test, runs in the whole verify of the same files)
- `node autobuild/steps/timps2-gate.mjs green case matrix mark`, `mounted`, `fences`, `owed` exit 0
- `node autobuild/steps/timps2-gate.mjs prepare`, then `pnpm kpi:k1 --gate`, `prepare` again, then `pnpm kpi:k2 --gate` exit 0
- `git diff --quiet origin/main...HEAD -- docs/contracts ':(glob)packages/*/test/contract/**'` exits 0
- The report has `Examined:` (the ten points), `Trials:`, `Findings:`, `K1:` and `K2:` (the readings, the seconds, the tenants before and after), `For the chain session:` and `Verdict:` (approve, or what stands in the way)

## Out of scope

- New features, documents (S07), the screen.

## Your checks and your full run

- Order 1263: the command `run` below decides by itself what runs. For S04, S05b and S06 that is typecheck, lint, check and all tests of the packages changed since the last whole green run and of those that use them; for S05 and S07 the whole verify. Start it the same way in every step.
- Order 1256: when a permission check refuses a command, do not make the same change with another tool. Stop, and report what was refused. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` first. `node autobuild/steps/timps2-gate.mjs beside <test files>` runs `pnpm test` of them **beside** one lane of typecheck, lint and check, as `pnpm verify` does. That is the only thing that runs side by side: never two
  vitest processes, and never anything beside `red`, `green`, `kpi:*` or a whole verify (4 CPUs, 15 GB, one test database). Leave out no test or check to save time. Before each of K1 and K2: `timps2-gate.mjs prepare`. If K1 misses its time alone with every case passing, write "missed on time, complete run passed" with the reading: the limit is not touched and no case is dropped.
- When all of "Done when" holds, start the whole verify detached as your **last command**:
  `mkdir -p .tmp/timps2; setsid nohup node autobuild/steps/timps2-gate.mjs run TIMPS2S06 > .tmp/timps2/start-TIMPS2S06.log 2>&1 &`
  Then write autobuild/reports/TIMPS2S06.md (first line `STATUS: DONE`) and end. **Do not wait for the run and do not write a `Verify:` line**: the gate waits for the run, judges it and writes the line. After the start change no file but your report: the run is judged
  by a hash of all files taken before and after it. A tree that already passed is not run again, so start it in every case.
- A red run is a red step. Before a test is called chance, its log and the database's (`/var/log/postgresql/`) are read; then the run may be started again on the same files, and the report says why.

## Note for the reviewer

You did not see this work either. Read the ten answers, repeat the two you trust least, and check that each repair's test fails without the repair. Never wait for a whole `pnpm verify`.
As your **last command**, before you write your report, start the `run` of the section above (detached, the same command): it does nothing when you changed nothing, and else the gate waits for it.
