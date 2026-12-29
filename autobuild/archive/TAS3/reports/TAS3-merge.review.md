# TAS3 merge of main (b069e2035): independent review

Reviewed: the merge `4f1f0a4af` (parents `d526ac56f`, `b069e2035`) through `git show --remerge-diff`, and `eb3ce2934`. I saw none of the work.

## Verdict

**The merge is sound. Two things repaired, one of them in product code.** Nothing of main's or of the track's was dropped, no test, limit or check was loosened, and no reader that main added hands a recording to anyone but its speaker. The change from 14 to 12 turns is right for the cost, but the question behind it had a worse answer than the merge knew: on a loaded machine an honest recording was refused, with 12 turns and with 14 alike.

No frozen contract file changed (`packages/*/test/contract/**` and `docs/contracts/**` equal main's).

## Problems

### 1. MEDIUM, repaired: a loaded machine refused honest recordings (`packages/server/src/voice/sound.ts`)

`readSound` counted the parser's work on the clock. The clock also runs while another process has the processor, so on a busy machine the 700 ms were used up by the neighbours. The floor of turns (14, now 12) only hides this for a file that is finished within that many turns; two minutes of the app's own recording take 7 to 13 turns on a quiet machine and 11 to 24 on a loaded one.

Measured here, four processors, 40 busy processes beside the reading, the code of the merge:

| File | 12 turns | 14 turns |
|---|---|---|
| Two minutes of WebM as a browser records it (449 KB) | refused `sound_kind` in 1 of 8 and 1 of 4 runs: 739 ms on the clock, 65 ms of work | refused in 1 of 4: 720 ms on the clock, 67 ms of work |
| Two minutes of MP4 in pieces of 100 ms (1.1 MB) | refused in 1 of 8 and 1 of 4: 716 to 737 ms on the clock, 70 to 75 ms of work | read |
| 1.5 MB that look like the start of an MP3 frame | 462 to 783 ms of processor time | 540 to **1,036 ms** |

So the failure the merge "could not bring back" comes back under load with 14 turns (1,036 ms against the 1,000 the test allows), and 12 turns end it. That part of the merge is confirmed. With 16 busy processes nothing honest was refused.

**Cause and repair.** The work is now counted in processor time of the thread (`process.threadCpuUsage`; Node before 22.19, which `engines` still allows, has only the whole process). The pause every 5 ms stays on the clock. Unchanged: 0.7 s, at least 12 turns, 40,000 pieces. After the repair, same load, 8 runs each: every recording read (up to 950 ms on the clock, at most 89 ms of work); the costly MP3 711 to 811 ms.

**Test.** `harden-sound.test.ts`, "a machine that gives this process a fiftieth of a processor refuses no recording": the clock runs fifty times as fast as the work. Against the `sound.ts` of the merge it fails (`expected 'sound_kind' to be 'audio/webm 120'`); with the repair it passes, quiet and under 40 busy processes (34 to 104 ms of work against 700).

**Not a security finding**, so nothing is added to `docs/security/findings.json`: one request cannot do this to another inside the process (only the time between a file's own pauses was counted); it takes other processes on the machine.

**What stays, LOW.** The costliest file is bounded by `max(0.7 s, 12 stretches)`. A stretch is one look-ahead of the parser (64 KB), about 48 ms quiet and up to 68 ms on shared processors, and cannot be cut from outside the library. `sound.test.ts` asks that file for more than ten pauses and `harden-sound.test.ts` for under 1,000 ms, so together they leave room for a stretch of 83 ms. Measured worst: 811 ms. The merge's own failing run had about 80 ms a stretch, which would be 957 ms now. A machine slower than that fails the case again; neither test may be loosened, and the floor cannot go below 11.

### 2. LOW, repaired (a missing proof, no fault): the dated half of what the archive leaves out had no test

`ROWS_KEPT_OUT` in `packages/server-admin/src/lifecycle/export.ts` names `audit_log_v2` and `outbox_v2`. The test run writes `audit_log` and `outbox`, so nothing failed with those two lines removed; a switched database writes only the dated tables, and the archive would then have told who was recorded and when. The code is right. `voice-recordings.test.ts` now plants a row about a recording and another row in each dated table and asks for the second and not the first. Without the line of `audit_log_v2` it fails (`not to contain 'voice_recording'`), without that of `outbox_v2` too (`'voice.recording'`).

## What was checked

**1. The staff archive and main's other readers.** Read `lifecycle/export.ts` whole. Left out: the table (never listed, so no count and no entry), the sound (the files phase filters on the kind), the `file_objects` rows, live and deleted, the audit rows and the events. `counts`, `entries` and the progress staff see are made from what was written, so they hold nothing of a recording; the test compares every tenant count with an archive made before anybody spoke. The three filtered columns are `not null`, so `not (…)` drops no other row. The branch source (`branch.ts`) reads through the same statements.

| Reader main added | Finding |
|---|---|
| `lifecycle/delete.ts` | Removes every object under the tenant's prefix, then every tenant table from the catalog (`purge_order`): the sounds and `voice_recordings` go. The certificate's `files_removed` counts all file rows, recordings among them: a number only. |
| `lifecycle/archive.ts`, `retained.ts` | The audit log of old months and of a deleted workspace, audit rows about recordings included. Staff with `audit.read` read the same rows live through `audit.list`, which is older than the track. I agree with the merge's line in DECISIONS. |
| `assistant/files/*` (TAS9) | Reaches `kind = 'attachment'` only. |
| `files/held.ts` | A file is reached through a record; a recording has none. |
| The public API with a key | Serves `publicContract` only; no `voice` procedure is public. |
| Outgoing webhooks | A fixed list of topics; none of `voice.*`. |
| `ai/actions.ts` | Records and button workflows only. |
| `jobs/file-jobs.ts` | `kind = 'attachment'` only. |
| SCIM `deleteUser` | Removes a member. Their recordings stay unlisted until the sweep, as for `members.remove` before the merge. |
| Restore | `voice_recordings` is `keep`, the hook is registered by the job and by `pnpm tenant:restore`, the only two callers of `advanceRun`. `restore/voice.test.ts` passes. |
| Object store (`readShared`) | `p/finder/` only. |

Main has no erasure of a person yet (`privacy.erasures` is only named in `restore/replay.ts`).

**2. `sound.ts`.** Above. Honest files of every kind were made with ffmpeg (two minutes; MP3 at 32 and 96 kbit/s and VBR, Opus and Vorbis in OGG, WebM with and without `-live`, AAC plain and in pieces, a WAV of 1.5 MB): all read, 0 to 13 turns. The earlier failure of a full verify (`sound.test.ts`, more than ten pauses) cannot return: the clock ends nothing before the twelfth turn, which gives the test 12.

**3. Isolation and permissions.** `whole.ts` has no line for the voice table and needs none: the fingerprint reads every table of schema `tenant` from the catalog, and `NOT_COMPARED` names platform tables only. `TENANT_TABLES.voice_recordings` is `keep`, which is true (the archive leaves the table out by name, not through `transient`). The four procedure inputs make a valid call that must answer 200 with every feature on, so a refusal of B's id is the boundary's. The job case removes A's recording and checks B's and C's rows and sounds. Against main the isolation folder differs by 12 lines of `world.ts`, the two input files and five lines of `types.ts`. Feature, quota, `QUOTA_SITES`, the limit key and the job are registered; K1 counts 131 tables, 310 procedures and 70 jobs against main's 130, 306 and 69. The public-API case is stronger than before: a working key of the speaker's role, proven on `publicApi/self`, gets 404, and what is no key gets 401.

**4. Conflicts.** All 40 files of the remerge diff read. `!key.startsWith('assistant.')` became three named keys, which are all there are. Main's `leak-support.ts` in place of `sinks.ts` reads more, not less (`secret_box` is no longer cut by default). Counts in `tenant-tables.test.ts` are main's plus one. The DECISIONS lines say what the code does.

## Commands

| Command | Exit | Result |
|---|---|---|
| vitest `packages/server/test/voice` | 0 | 22 files, 357 passed, 1 skipped, 32 s |
| vitest `server-admin/test/export-delete`, `lifecycle`, `restore/voice.test.ts` | 0 | 18 files, 178 passed, 54 s; the four `*.slow.test.ts` of `lifecycle` do not run without their switch |
| vitest `packages/server/test/isolation` | 0 | 73 files, 3,849 passed, 352 s |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks, 3,849 cases, 0 failed; 131 of 131, 310 of 310, 70 of 70; 369 s |
| `verify.mjs --only typecheck`, `lint`, `check`, together | 0, 0, 0 | 68, 39, 106 s; lint 0 errors, 92 warnings, 45 infos |
| The two sound files under 24 busy processes | 0 | 87 passed |

Isolation and K1 ran with the repaired `sound.ts`; after them only two test files and DECISIONS changed. A first lint run failed on the formatting of my own new case. The full `pnpm verify`, the browser suites and the client's tests were not run.

## Not green

- **K1's time:** 369 s against the suite's 240 s, as the merge reported. The track adds 18 of 3,849 cases.
- **The room of the costly file**, above: 811 ms measured against 1,000.
- `voice-recordings.test.ts` with `LOGS_TEST_FLAG=v2` fails at its last two lines, which ask for lines in `audit_log` and `outbox`; everything about recordings passes before them. No script runs the file that way.

## For main

- `docs/ARCHITECTURE.md`, "Metering, export, deletion", still calls the manifest's file count `objects`; format 2 has `entries.file_objects`.
- `export-delete.test.ts` imports `getTenantDb` without using it.
- `lifecycle/export-pieces.test.ts` and `export-support.ts` take the list of tables from the product's own `exportTableNames`, so they would not notice a table left out by mistake. `export-delete.test.ts` names its lists and does.
- When the erasure of a person is built (T12I), it must remove that person's recordings: rows, file rows and sounds.
