# TAS3: merge of main (b069e2035)

Merge commit `4f1f0a4af` (parents `d526ac56f` and `b069e2035`), then `eb3ce2934` (one repair, K1's reading). The full verify below ran on `eb3ce2934`; only this report came after it.

## Conflicts (30 files)

| What | Decision |
|---|---|
| `packages/server-admin/src/procedures/export.ts` | Main's file. Main moved the archive to `src/lifecycle/export.ts`, so what TAS3S05 keeps out moved there: the table `voice_recordings`, the sound, and the rows about a recording in `file_objects`, both audit tables and both outboxes. |
| `packages/server-admin/test/export-delete/export-delete.test.ts`, `archive.ts`, `voice-recordings.test.ts` | Main's cases. Main's helpers moved to the track's shared `archive.ts`; the voice case now runs an export operation. The left-out list has main's totals tables and `voice_recordings`. |
| `packages/server/test/isolation/world.ts` | Main's world, with the two kept recordings per tenant added. The track's own speed-up of the same code is dropped: main had done the same work in another way. Its fix for the first slot is covered by main's `slotsAhead` and `pickSlots`. |
| `packages/server/test/connectors/leak.test.ts`, `sinks.ts` | Main's. Main has the same helpers in `leak-support.ts`, so `sinks.ts` is gone and the voice tests use main's. Kept from the track: three reading connections and the list of schemas to pass over. |
| `packages/db/test/tenant-tables.test.ts` | Counts from the merged table list: 65 `keep`, 63 without the feed's two. `voice_recordings` is `keep`. |
| Feature keys, contract index, jobs, procedures, schema, tenant rows, `package.json`, plan helpers | Both sides. `assistant.voice` is listed beside main's `assistant.files` and `assistant.screens` instead of the track's `assistant.*` prefix. |
| `packages/server/test/limits/status.test.ts` | Both quota lines, in the order of the limits; main's new case also lists `voice.seconds_month`. |
| `docs/security/findings.json`, lock, `docs/BUILD_REPORT.md` | Both sides, 57 unique ids. The tool wrote the security line. It has no mode that writes the lock; the lock was joined and is byte for byte what the findings file gives. |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | Main's. K1 was measured again afterwards. |
| `pnpm-lock.yaml` | Main's, then `pnpm install`. |
| `THIRD_PARTY.md`, `ARCHITECTURE`, `DECISIONS`, `KPI_LOG`, `e2e/README.md` | Both sides. |

`docs/plan`, `docs/design`, `docs/REQUIREMENTS.md` and `docs/contracts` equal main's. `e2e` differs only by `a11y/voice.spec.ts` and two lines of its README. `pnpm contract:record`: nothing to record, no merge line needed.

## What main newly demands

- **K1's fingerprint:** it reads every table of schema `tenant` from the catalog, so `tenant.voice_recordings` has its entry. No exemption was written.
- **JSON:** the check `json-types` is green and the track opens no connection of its own. The brief said `$n::jsonb` with a text that is already JSON now stores wrongly. The code says the reverse (`packages/db/src/json-types.ts`): such a text is stored as the document. The track's statements pass exactly that, so none was changed.
- **fast-check:** no test of this track uses it.

## Repaired after the merge

- `harden-recordings.test.ts`, "the public API has no path for it": main's public API answers 401 for what is no key before it looks at the path. The case now asks with a working key of the speaker's role (404) and with a false key or a session (401).
- `harden-sound.test.ts`, "1.5 MB that look like the start of a frame", failed once in the runs of the voice folder: 1,117 ms of processor time, 1,000 allowed. It is the track's own code: `readSound` gave a file at least 14 turns, and one turn of this file is about 48 ms. The product now gives 12; the test's limit is unchanged. **The failure could not be brought back:** five runs under load passed with 14 turns and five with 12. So the repair rests on the arithmetic, not on a red run turned green.

## Commands

| Command | Exit | Time | Result |
|---|---|---|---|
| `verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | 58, 33, 96 s | the first round had red typecheck and lint in merged test files, repaired |
| vitest, the folders of the brief | 0 | 826 s | 404 files; 10,921 passed, 1 skipped |
| `packages/server/test/voice` alone | 0 | see below | 356 passed, 1 skipped |
| `pnpm kpi:k1 --gate` | 0 | 365 s | 0 leaks, 3,849 cases, 0 failed; tables 131 of 131, procedures 310 of 310, jobs 70 of 70 |
| `pnpm verify`, whole, nothing beside it | 0 | 3,386 s | 2,397 files passed, 35 skipped; 97,326 tests passed, 77 skipped |
| `frozen.mjs --reviewed` | 0 | | 54 frozen files match and are reviewed; asks for no report |
| `e2e-gate.mjs --reviewed` | 0 | | 0 exceptions; asks for no report |
| `tas3-checks.mjs browser` | 0 | 45 s | 1 passed |

The voice folder took 18.1, 17.3 and 17.7 s from its first test to its last, which is how the brief of TAS3S08 defines the 20 s. Those three came before the change to 12 turns. The whole command takes 30 to 35 s with its start.

## Not met, not done

- **K1's time:** 365 s against the 240 s of the suite `kpi:k1`. No leak, but the suite would be stopped by its limit here. `pnpm accept:run --only kpi:k1` was not run, and main alone was not timed on this machine, so the track's share is unknown.
- **The verify took 56 minutes**, not the 30 to 40 expected.
- **No independent review has seen** the move of the voice rules into `lifecycle/export.ts` or the change from 14 to 12 turns.
- The other browser suites were not run.
- `pnpm accept:run --help` was typed by mistake to see its options. It has none and started the whole acceptance run; it was stopped after about ten minutes, inside its first suite. No tracked file changed and no process was left.

## For main

- `docs/ARCHITECTURE.md`, "Metering, export, deletion", still says that the archive's manifest counts files as `objects`; format 2 has `entries.file_objects`.
- `packages/server-admin/test/export-delete/export-delete.test.ts` imports `getTenantDb` without using it (a lint warning).
