STATUS: DONE

Verify: exit 0 in 1595 s

Built: kept recordings (`packages/server/src/voice/recordings.ts`), `voice.recordingList` and `voice.recordingRemove`, the daily job `voice.recordings.sweep`, and the exception in the staff export.

Attempt 1 failed on time only: `pnpm kpi:k1 --gate` passed its 240 s. It now takes 199 to 219 s (see "K1" below).

## Done when

The first five items passed together in `pnpm test packages/server/test/voice packages/server/test/billing-stage packages/server-admin/test/export-delete packages/server/test/files/object-store.test.ts`: 22 files, 409 passed, 1 skipped (the environment case of `latency.test.ts`, from an earlier step). They passed again in the full verify.

- **`recordings.test.ts`**:
  - Off writes no row and no object. On gives `kept: true`, the stored bytes equal the sound and the row lives 30 days. A failed transcription keeps nothing.
  - The text is answered with `kept: false` for: no store, no room, refused rows, a failing store, a row swept meanwhile, a store that never answers (4 s). A write that ends later changes nothing.
  - `keeping` follows the setting. What was heard is in no table (audit and outbox included) and no log line.
- **A process killed** after (1), after (2) and between the two steps of a removal (same file, "a process killed between two writes"): nothing is listed that cannot be removed, and the sweep leaves no sound and no row.
- **`recordings-sweep.test.ts`**: 29 days stays and 31 goes; twice and twice at once; a failed and a hanging removal; 201 rows in two slices; both directions of a restore; other tenants and other kinds untouched; runs with `assistant.voice` off. `explain` shows an index range on `file_objects_sweep_idx`.
- **`recordings-isolation.test.ts`**: B with A's id, a colleague, an administrator and the owner: `NOT_FOUND`. Support session and preview: `FORBIDDEN`. Nothing changed, and each list holds only the caller's own.
- **`voice-recordings.test.ts`** (server-admin): the archive holds neither the bytes nor a line about a recording, and everything else as before.
- **`pnpm kpi:k1 --gate`**: exit 0 in 202 s and 199 s, two runs after the full verify, each under a `timeout 240`: `K1: 0 leaks (2528 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 229 of 229; tenant jobs covered 50 of 50)`. Three earlier runs of the suite in this attempt took 219 s (the first after a restart of the machine), 211 s and 201 s.
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Full verify**: 1,591 files and 62,573 tests passed, 49 skipped. No code, test or document but this report changed after it; K1 wrote `autobuild/kpi.json`.
- **The four rule rows**: under "For the chain session:".

## The full verify was run twice in this attempt

The first run ended with exit 1 (1,800 s, 5 failed tests in 4 files, log `.tmp/tas3/verify-TAS3S05-run2.txt`). None tests this step's code, and all four files passed when run by themselves right after:

| Test | Cause |
| --- | --- |
| `server-admin/test/limits.test.ts` (2 cases) | most likely: the report shows at most 500 rows of the shared database, and about ten K1 runs before it had left `over.*` rows there |
| `tools/db/prune-test-tenants.test.ts` | 120 s limit; it deletes every closed test tenant, and about 2,500 were left (known: DECISIONS, T18P closing) |
| `server-admin/test/plans/billing-policies.test.ts` | another test made a plan between its two reads |
| `server-admin/test/fleet/alert-rules.test.ts` | not established; `credits_pending` was missing, perhaps because `credits/month.test.ts` works on the same months and ran at that time |

I dropped and rebuilt the local test databases (`erp_test`, `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b`), the known remedy of CHAIN_C.md difference 5, changed no file, and the second run exited 0. The last two causes are clashes between tests that run at once, so they may show again.

## K1

- Only `packages/server/test/isolation/world.ts` was made faster. No case, check or limit changed. `fingerprint` keeps its two statements prepared, `refresh` is one statement, and A and B are built at the same time.
- `pnpm kpi:k1:selftest` ran to its end on this code (1,011 s): green without a fault, red for each of the four planted ones and for a job without a case.
- What is left is spread out: loading modules and building a world for each of 49 files is roughly 100 s of the run. Later isolation cases will use up the margin of 20 to 40 s; TAS3S08 and TAS3S09 run K1 again.

Deviations:
- **The archive leaves out more than the interface names**: also the audit rows and events about recordings, because "Done when" asks for no line about them. Nothing is removed from the audit log itself.
- **The setting's key is `voice.keep_recordings`** as TAS3S02 built it; the brief writes `voice.keepRecordings`.
- **`recordingRemove` takes only whole (`clean`) recordings.** One still being written is `NOT_FOUND`; the sweep takes it after an hour.
- **If the commit of step (3) alone passes the four seconds**, the answer says `kept: false` although the recording is listed. The person sees it there and can remove it.
- **A write to the store is cancelled after four seconds**: `WriteInput` in `adapters/object-store.ts` has an optional `signal`, with a test.
- **Changed outside "Owns"**, to use what exists instead of copying it: `removeObjects` (`jobs/file-jobs.ts`) and the cursor functions (`procedures/print.ts`) are exported; the sound extensions moved from `speech.ts` to `adapters/sound-extensions.ts`; the archive reader of `export-delete.test.ts` moved to `archive.ts`, and that test now expects `voice_recordings` to be left out; `test/voice/calls.ts` knows the two procedures.
- **The K1 world books the second free slot of the schedule**: the first can start that very minute and was refused once.
- `docs/ARCHITECTURE.md` (the `voice` row, the export) and lines in `docs/DECISIONS.md`.

Skipped: none. No live check belongs to this step.

For the chain session:
Whichever of TAS3 and TAS8 lands second adds this file, `packages/server/src/assistant/rules/voice.ts`:

```ts
// The assistant's rules for `voice.*` (docs/design/part-46.md 4.1): it uses none of them.
import { defineRules } from './types.ts';

defineRules('voice', {
  'voice.transcribe': {
    class: 'never',
    why: 'The microphone is the person\'s: only they decide when they are heard.',
  },
  'voice.speak': {
    class: 'never',
    why: 'Reading aloud is started by the person at their own device, never by the assistant.',
  },
  'voice.recordingList': {
    class: 'never',
    why: 'Kept recordings are for the person who spoke alone, not for the assistant.',
  },
  'voice.recordingRemove': {
    class: 'never',
    why: 'Only the person who spoke removes a recording of theirs.',
  },
});
```

UI deferred:
- TAS3, TAS3S05: the microphone says before the first recording that the sound will be kept for 30 days (`keeping` of `voice.recordingList`).
- TAS3, TAS3S05: a list of one's own recordings (date, length, language, last day) with a button to remove one: `voice.recordingList`, `voice.recordingRemove`. No playing.
- TAS3, TAS3S05: the workspace's switch `voice.keep_recordings` among the settings of module `assistant`: `settings.module.set`.

Existing code (rule 14): nothing generic was written, so nothing was searched. Storage, quota, jobs, cursor and settings are the repository's own.
