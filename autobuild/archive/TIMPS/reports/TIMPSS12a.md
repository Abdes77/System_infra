STATUS: DONE

Attempt 2. Attempt 1 failed because it changed the protected `intake-cases/support.ts`. `register`, its numbers and `TimpsCase` now stand in the new file `packages/server/test/isolation/intake-cases/register.ts`; `support.ts` is as committed. The repairs themselves are those of attempt 1, unchanged. All commands below were run again in this attempt, unless a line says "attempt 1".

Three points of the brief are open by the session's decision (`TIMPSS12a.notes.md`): F2, F6 and F7 under `Findings:`.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| The cases | `timps-gate.mjs cases preview:7 preview:13 preview:16 load:2 load:4 load:5 load:6 load:16 load:17 load:18 report:14` | `timps-gate cases: ok` |
| The matrix | `timps-gate.mjs matrix preview load` | `timps-gate matrix: ok` |
| The switch is gone | `timps-gate.mjs switched` | `timps-gate switched: ok` |
| One line owed | `timps-gate.mjs owed` | `timps-gate owed: ok` |
| T06C and the frozen files | `timps-gate.mjs untouched` | `timps-gate untouched: ok` |
| The files of the step | `timps-gate.mjs owns TIMPSS12a`, with a draft of this report in place | `timps-gate owns: ok` |
| The intake folder | `pnpm test packages/server/test/intake` | exit 0; 140 files, 7,672 tests passed |
| K1 and K2, after the prune | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | exit 0 each, see below |
| typecheck, lint, check | `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

The full verify was not run (out of scope).

K1: 0 leaks (5036 cases, 0 failed; tenant tables 167 of 167, tenant procedures 374 of 374, tenant jobs 87 of 87), exit 0
K2: 100% (26761 of 26761 matrix cases pass, 0 fail), exit 0
Tenants: 30 -> 30 (counted around a second prune after all runs, which deleted 0. The prune before K1 and K2 also deleted 0; the tenants were not counted around that one)

Outside Owns: packages/server/src/intake/known.ts, a link gets its hash only when the record holds what the row gave it (F1)
Outside Owns: packages/server/src/intake/held.ts, new: what a record lacks of the row that was written to it (F1)
Outside Owns: packages/server/src/intake/room.ts, new: whether the workspace has room for a batch (F3)
Outside Owns: packages/server/src/intake/hand-over.ts, a batch of new records asks the quota (F3), and counts ids and separators (F4)
Outside Owns: packages/server/src/intake/load.ts, the commit of a batch takes back the answer on the quota when another import came in between (F3)

Not code: `docs/DECISIONS.md` (three lines), `autobuild/FABLE_OWED.md` (one line), `autobuild/kpi.json` (written by the KPI runs).

Quota: yes, before the repair the workspace ended above its limit (three loads of 2 records, limit 5: 6 records, attempt 1); now each batch asks again, the load without room ends `failed` with `quota_exceeded`, the rows written before stay, and the workspace ends at 4. `errorCode` is a plain text in the contract, so no contract file changed. One case is left, see "Not covered".

Examined:

The examination was made in attempt 1, whose own findings were written down before `TIMPSS12a.fable.md` and its tests were opened. In this attempt I read the repairs and their tests, and ran the tests again. "Tried" means a test was run; "read" means the code only.

1. **Whose rights, and when.** Read: a batch is written as the project's owner; the hand-over and the settling read the rights fresh, T06C's job through caches up to 30 seconds old. Tried: a field that is read-only only while the import writes, for a create, an update, a cleared cell and both passes of a table that points at itself. That is finding F1. Field and right to create lost between batches, membership, support session and configuration preview: the cases 4, 5 and 16, green. An API key reaches no `intake.*` procedure: read only. A preview as other roles can only narrow the rights: read only.
2. **The insert against `importStart`.** Read, each refusal and where the load has it: unknown type, right to import, unknown or hidden column -> `judge` through `prepareImport` (`plan_refused`; for `upsert` the right to update on top, which is stricter); too many rows -> 1,000 a batch; 5 MB -> `Filling.add`, which was a little short (F4); `records.count` -> `load.start` only, before the repair (F3); feature `records.csv` -> `load.start` and before each batch; billing stage -> the turn and T06C's job wait; configuration preview -> `changing`; support session -> refused, where `importStart` takes it. Modes: the matrix (create and update against `records.create` and `records.update`) is green. Tried: a record deleted between the hand-over and the write is not made a second time by the `upsert`; the row is `id_taken`.
3. **Ids.** Case 6, green (ids of records here and in another workspace as source ids). Links and keys are looked up by tenant and project, record ids come from `newId()`: read. Equal ids in two projects and a known command id: read, and the existing tests of `settle-load.test.ts`.
4. **Settling without a person's rights.** Read: audit entries and events hold ids and numbers, staged rows and links hold codes, a version, a hash and the owner the source names. F1 adds one code, `field_not_writable`, and no value; the records it compares are read with the owner's rights. Nothing found.
5. **Cases 4, 5, 7, 16, 17, two people, forged events.** All green. The forged events of the three topics are case 2 and `load.test.ts`; no new ones were written.
6. **Empty cells, defaults, unused columns, the hash.** Tried: F1, and a reference that cannot be read at the hand-over and can at the settling: the hash hid it in the same way. Plan, options and files cannot change without taking the preview away: read.
7. **Exactly once.** Read: every commit, the ends, the sweep beside a turn. Run in attempt 1, with the repairs in: KIMP4 without a stop and with seed 7, 100 stops, 0 differences. No order was found that writes twice or loses a row.
8. **Answers that carry a run.** `runs.get`, `runs.cancel`, `projects.get`, `projects.update` and `report.get` go through `runsShown`; the notices hold ids: read. `preview.get` does not: F2, tried in attempt 1.

Findings:

The tests are in `packages/server/test/intake/review-load.test.ts`. With `known.ts`, `hand-over.ts` and `load.ts` put back to their committed text, 11 of its 14 tests are red (tried in this attempt, then restored; 14 passed). The other 3 are trials and controls.

| # | Weight | What | State |
| --- | --- | --- | --- |
| F1 | MUST | A link's hash said the record holds a value the write had left out; the same file was `unchanged` for ever and nobody was told. Also for a reference, or a person, that was unknown at the hand-over and is known at the settling | Repaired in `known.ts` and `held.ts`. The record is compared with the row as the import's own write left it, later edits taken back. No match: no hash, so the next import writes it. A field the store left alone counts as `field_not_writable` in the report. Tests: "a link says of a record only what the record holds" (7). The case of a person was not tried, only that of a reference |
| F2 | SHOULD | `preview.get` names fields and sums of an outdated preview by the plan of now | Open. The session has it built, reviewed and tested right after the whole run due behind this step, and before S13a: `preview-read.ts` is not part of this step. Repair and red test are in `autobuild/handoff/TIMPS/s12a-owed.patch` |
| F3 | SHOULD; the brief asks for the repair | No batch asked the quota | Repaired in `room.ts`, `hand-over.ts`, `load.ts`. Tests: "the quota of records" (5) |
| F4 | SHOULD, low | A batch could pass 5 MB by its ids | Repaired in `hand-over.ts`. Test: "is no larger than a file an import takes, its ids and separators counted" |
| F5 | SHOULD, low | An edit between the hand-over and the write is written over | Answered: C11 and Q40.137 say so, and it is counted as `changed_during`. To send the version would change the design |
| F6 | brief | `estimatedSeconds` is too low for a small load | Open, for the reason of F2. In the patch: one constant, 16 s |
| F7 | brief | `KIMP4_SEED` | Open, for the reason of F2 (`load-once.slow.test.ts`). In the patch. Its line in `.env.example` is not there yet either, since nothing reads it |

`git apply --check` takes the patch on the present tree. Its tests were not run in this attempt. It does not hold the line for `.env.example`; that one has to be added with it.

Not covered, and known:

- F3 does not count the new records of a waiting `upsert` import that is not a load's: how many it makes is known only when it writes. So a load beside such an import can still end above the limit.
- F3 measures the workspace anew for each batch of new records, where a limit is enforced. What that costs in a very large workspace was not measured.
- F1 reads the written records once more for each batch, and the history of those that differ. S13a's run of KIMP5 shows what that takes.

Chain session: there is one fault that is also in main: M1, records quota, low. Its steps are in no file.

Cases changed: none in what they ask. `preview.ts`, `load.ts` and `report.ts` take `register` from `register.ts`; `ready.ts`, both `ready` folders and `TIMPS_CASES` are gone, so every case runs always.

Deviations: the brief wants `P1` (F2) in `review-load.test.ts`. It is in the patch instead, because it stays red until `preview-read.ts` is changed.

Skipped: none that needs an account or a key. KIMP4 with the seeds 1 to 3 and KIMP5 were not run: the repairs change the mark of the load, and S13a measures both again.

Reuse (rule 14): the step holds nothing generic, so nothing was searched and nothing was copied. The comparison uses `readHeader` and `readRow` of T06C and `validateValues` of `@erp/records`; the count uses `measureTenantUsage`.

For S13a to write in `docs/ARCHITECTURE.md`: the code `quota_exceeded` of a load, and when a link has no hash.

Verdict:

No MUST is open. What was tried of isolation, rights, ids and exactly once held after the repairs. F2 is open until the patch is in: it can name a field hidden since the run and show a sum of the person's own file, never a stored value. The repairs still have to be read on Fable, as the brief says.
