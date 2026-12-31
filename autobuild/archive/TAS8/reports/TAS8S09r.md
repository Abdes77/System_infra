STATUS: DONE

Verify: exit 0 in 1971.2 s

K1: 208 s (the cases this step added: 6, together 0.37 s)

This was the second full run; the first one failed. See "Full verify" below.

## Done when

- **The step's own tests.** `pnpm test packages/server/test/procedures/assistant.test.ts packages/server/test/assistant packages/server-admin/test/assistant-switch.test.ts`: `Test Files 6 passed (6)`, `Tests 83 passed (83)`.
- **Roles, coverage, stages, contract.** `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test`: `Test Files 15 passed (15)`, `Tests 510 passed (510)`.
- **K1.** `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2526 cases, 0 failed; tenant tables covered 97 of 97; tenant procedures covered 227 of 227; tenant jobs covered 49 of 49)`. It was 225 procedures in `reports/TAS8S02.md`. The six cases of `assistant.settingsGet` and `assistant.settingsSet` took 103, 42, 42, 114, 33 and 40 ms in the JSON report of this same run (`.tmp/k1-report-TAS8S09r.json`).
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Full verify.**
  - Run 1: exit 1 after 1945.9 s, `3 failed | 62361 passed`, log `.tmp/verify-TAS8S09r-run1.log`. All three are in `packages/server/test/ai-eval/builder.test.ts`. "plays every step of every script" passed its 5 s limit (5009 ms). The next two cases then failed with wrong results (`CONFLICT`, an empty issue list). I take the cause to be the timed-out loop, which kept running on the same draft and stand-in model; I did not prove it.
  - The file does not use this step's code. Alone it passed twice, 13 of 13; the slow case took 3.7 s in the run where I timed it. I changed neither the file nor any code between the two runs. **It can time out again on a loaded machine.**
  - Run 2: exit 0 in 1971.2 s, `Test Files 1582 passed | 26 skipped (1608)`, `Tests 62364 passed | 48 skipped (62412)`, log `.tmp/verify-TAS8S09r.log`.

## What was built

- **The user's switch:** `packages/api-contract/src/contract/assistant.ts`, `packages/server/src/procedures/assistant.ts`, both rows `never` in `packages/server/src/assistant/rules/assistant.ts`.
- **The mode:** `packages/server/src/assistant/mode.ts`. `assistantModeReader({ read, readTimeoutMs })` makes a reader with a memory of its own (the tests' seam); `assistantMode` is the one of the process.
- **Staff:** `assistantSwitch.get` and `.set` in `packages/api-contract-admin/src/contract.ts` and `packages/server-admin/src/procedures/assistant-switch.ts`; `get` is in `READ_ONLY_PROCEDURES`.
- **Around them:** both indexes on each side, the isolation inputs, the stage matrix, `docs/ARCHITECTURE.md` (the client row, and a row in the staff table), the line in `autobuild/UI_DEFERRED.md`, four lines in `docs/DECISIONS.md`.
- **Lists in existing tests that name every staff procedure or group**, each with the new entries only: `packages/api-contract-admin/test/contract.test.ts` (also its title), `packages/server-admin/test/gate/gate.test.ts`, `packages/server-admin/test/overrides/no-record-data.test.ts` (its `set` is refused, so the shared row is not written there).

Reused: `commitChange`, `previewAsked` (`device/mode.ts`), `cleanReason` (`overrides.ts`), the staff audit scope, the shape of `design.platformSet`, the existing test helpers. No search for outside code: the step is platform-specific (rule 14).

## Deviations

- **Preview:** the brief points to `preview-guard.ts`; I used the stricter `previewAsked`, because `readOnlyPreview` lets a live preview through. Any request with the preview header is refused.
- **The write of the settings** is two statements: `insert … on conflict do update … returning` makes or locks the row and answers the old values, then an update sets only the members that change. One statement could not say which member changed.
- **Read limit:** a read of the mode that takes over 4 s counts as failed. The brief does not ask for it; without it a hanging database would hold every later call.
- **Audit of the staff switch:** the whole reason stands in `detail.reason`, because the usual input summary cuts it at 200 characters. `detail.previous` names the mode replaced.
- **The missing row** is tested in a transaction that is rolled back, through the function the handler calls, so that no other test file finds the shared row gone.

For TAS8S06r and later: `assistant-switch.test.ts` really changes the shared switch row for moments during a full run. A test that depends on the mode should inject a reader, not call `assistantMode()` on the shared row.

Skipped: none.
