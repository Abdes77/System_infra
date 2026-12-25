# R16: repairs 16 (N4, N5, N6 of review R6)

Reviewer: independent Claude review. Commit 199916bcd8, three commits on f3915ab601. Private Postgres 16 with its own data directory; the shared cluster was not used.

**Verdict: APPROVED.** No MUST, no SHOULD. Four LOW notes, none blocks the merge.

## Findings

- **L1 (LOW) `packages/script-sdk/runtime/worker.mjs`, `isFirst` and its comment; `docs/DECISIONS.md` (N6): "a run that kept the isolate busy makes nobody look cancelled" is not true.** The first look of a newcomer has `since` = now, so after a stretch of more than 200 ms without a turn for timers it takes every honest waiter for cancelled and goes first. Proof, Node with held timers: A runs, W1 and W2 wait, the clock moves on 600 ms, N arrives: order `A, N, W2, W1`. Proof, real `workerd`: 30 requests per round, each burning about 260 ms of CPU: 2 of 14 rounds out of order (e.g. 12 before 8), and 1 of 4 in an earlier run at about 400 ms. A trial change (no judging on the first look) did not cure it (also 2 of 14), so there is a second way; probably waiters that get no look between two busy runs (not proven). Effect: only the order. In these runs nobody was passed by more than one request, every request answered `ok`, and a waiter passed over keeps its old place. It needs a run with over 200 ms of CPU in one stretch (default `cpuMs` 200, ceiling 5,000). Correct the sentence, or count missed looks instead of time.
- **L2 (LOW) `packages/script-sdk/test/entries.test.ts`: the rule "judged from the look before, not from now" has no test.** Fault F13 passes all 41 tests; so does a silence of 0 ms (F14).
- **L3 (LOW) `packages/server-admin/test/lifecycle/export.test.ts`: the test cuts the export before the count is ever saved.** With `cursorOf` dropping `notClean` (F9) all 7 tests pass. The code is right: with the cut moved to the phase `platform` the test passes on the code and fails on F9. Move the cut, or cut twice.
- **L4 (LOW, read, not run) `export.ts`:** an export already past some files when the new version is deployed resumes with `notClean` empty and counts only the rest. A row still `uploading` whose bytes are stored is counted as `uploading`, a status DECISIONS does not list.

## What was checked

- **N4.** Two places sum storage, `usage-sweep.ts` (also behind `limits.measure`) and `kept-files/storage.ts`; both use `KEEPS_BYTES`. No other sum over `file_objects` exists in `packages/*/src`. The sum is over one row per file: 10 bytes while scanning, after the verdict, after a late `clean`, after the record let go, 0 after the sweep. Files that failed otherwise stay out. Every removal sets `deleted_at`, which ends the count.
- **Lock-out by a deploy: not possible here.** Before the N1 repair such a file stayed `scanning` and was counted; the detail `cannot be scanned` is not on `origin/main`, so no released workspace has files that would suddenly count. By default there is no storage limit and limits only observe; when enforced, a new upload answers `QUOTA_EXCEEDED` with used and limit, and nothing stored is touched.
- **N5.** `notClean` holds only statuses and numbers, no id, name or detail. Only the entries really in the archive are counted. It is an added key, and no code in the repository reads the manifest strictly, so format 2 is true.
- **N6.** One isolate is one script version (`deploymentName`), so one tenant cannot block another. In `workerd`: waiting requests cancelled by their caller block nobody; behind a cancelled run that hangs, the line goes on after `wallMs` + 1 s, in order. The line uses objects without a prototype and functions taken at load.

## Runs

Named files: 45/45 (four database files), 75/75 (`packages/script-sdk/test`). No full `pnpm verify`.

## Planted faults (14; 11 caught, all restored)

| Fault | Result |
| --- | --- |
| F1 every `failed` file counts | caught (8) |
| F2 deleted files still count | caught (9) |
| F3 a file its record let go of no longer counts | caught (1) |
| F4 daily figure with the old rule | caught (1) |
| F5 limit's sum with the old rule | caught (2) |
| F6 any detail instead of the exact one | caught (2) |
| F7 `notClean` counts files without bytes | caught (1) |
| F8 `notClean` counts only `scanning` | caught (1) |
| F9 `notClean` lost when the export resumes | **not caught** (L3) |
| F10 no order | caught (2) |
| F11 a cancelled request is never passed | caught (1) |
| F12 a late request goes to the end | caught (1) |
| F13 silence judged from now | **not caught** (L2) |
| F14 silence of 0 ms | **not caught** (L2) |

## Not looked at

Cloudflare's hosted service, a real GuardDuty, an export from a database branch, the split database target.

## Second look: 788cfb3743 (closes L1 to L4)

**Verdict: APPROVED.** L1 to L4 are closed, nothing new. The sections above describe 199916bcd8.

- **The line (`lookedAt: 0`) is right.** On its first look a request has `since` 0, so it passes nobody; its real time is written before it enters the line. The case `A, N, W2, W1` is now in order (new test in `entries.test.ts`; it fails with the old line). A cancelled request at the front is passed on a later look, about 10 ms later than before.
- **Nobody waits for ever.** `workerd`, 14 rounds of 30 requests, each burning about 260 ms: 2 rounds out of order, as before; nobody passed by more than one request, all `ok`, longest wait 1.8 s. DECISIONS and the comment now say that the order is not exact under load. This is measured, not a proven bound.
- **Cancelled callers block nobody.** Behind a hung cancelled run and a cancelled waiter, three requests went on after `wallMs` + 1 s, in order. Local `workerd` still ran the cancelled waiter; a waiter whose timers never fire again is shown only in the Node test (F11 fails it).
- **Faults, run again:** F9, F13 and F14 are now caught, and so are F10, F11, F12 and the old line. Not run again: F1 to F8.
- **L4** is accepted in DECISIONS, which now also lists `uploading`.
- Runs: 76/76 (`packages/script-sdk/test`), 7/7 (`export.test.ts`, private Postgres). Nothing committed, checkout restored.
