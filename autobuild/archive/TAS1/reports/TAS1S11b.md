STATUS: DONE

# TAS1S11b: the runner meets the real client

Verify: exit 0 in 2,711 s on GitHub, not on this machine: job `verify` of run 52983769096 on head 3f38e8965 (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S10b and TAS1S11b and TAS1S12b together, one run for all.

Precondition: `decide.ts run.ts card.ts permit-forms.ts` are there and `takeCovered` is in `assistant/index.ts` (TAS8 is merged).

## Built

- `packages/runtime/src/assistant/client.ts` (new): `createAssistantRunner({ api, queryClient, tenantId, features, onTurn })`, the port of the runner over the oRPC client; `assistantConversationsKey`; re-exports `speakable`, `createTypedParts`, `TYPED_INSERT_MAX`.
- `packages/runtime/src/index.ts`: `loadAssistantRunner` (dynamic import) and the types `AssistantApi`, `AssistantRunnerOptions`.
- `packages/runtime/test/assistant/client.test.ts` (new, 18 tests): oRPC's `createORPCClient` and `RPCLink` over a `fetch` of the test.
- `packages/runtime/package.json`, `pnpm-lock.yaml`: `@orpc/client` (catalog) as a devDependency, for that test.
- `docs/DECISIONS.md`: two lines. `autobuild/kpi.json`, `docs/KPI_LOG.md`: written by the K5 measurement.

## Done when

1. A client with the test's own transport: `npx vitest run packages/runtime/test/assistant/client.test.ts`: `Test Files 1 passed (1)`, `Tests 18 passed (18)`. A turn that goes on twice; a connection lost after the server took the message (`send`, then `turn`, same id); a confirm that marks the list and record of its type and the conversation list stale, not another type or tenant; `confirmAll` with each hash, stopped by `card_changed`; refusals by code (`feature_off`, `empty`, `user_day`, `AI_UNAVAILABLE`, `VALIDATION` with its issue); `AI_UNAVAILABLE` on `continue` with no cancel, then `goOn` in one case and `cancel` in the other; without `assistant.core` null and no request.
2. The start of the app does not import the runner: the test "the start of the app does not import the runner" walks the static imports from `src/index.ts`. With a static export of `client.ts` added for a moment it failed (`1 failed | 17 passed`); the line was taken back.
   `pnpm kpi:k5 --gate` (`K5_STEP=TAS1S11b`): exit 0, `signup 11.19 s end to end, provisioning 1.82 s; target met`.
   Size (`pnpm --filter ./apps/client build`, the entry and its module preloads, 26 chunks): before 1,000,323 B, after 1,000,323 B (nothing calls the loader yet). With a call of `loadAssistantRunner` added to `apps/client/src/main.tsx` for a moment: 1,000,518 B (+195 B), the runner in its own chunk of 6.82 kB; the call was taken back.
3. Commands, on the final code:
   - `npx vitest run packages/runtime`: `Test Files 144 passed (144)`, `Tests 2923 passed (2923)`. No test ended at its limit.
   - `node tools/verify.mjs --only typecheck`: `verify: ok` (39 s).
   - `node tools/verify.mjs --only lint`: `verify: ok` (31 s).
   - `node tools/verify.mjs --only check`: `verify: ok` (162 s), `selftest ok: 289 fixtures of 49 checks`.
   - No full `pnpm verify` was run (order 1031).

## For TAS7 (and TAS3, TAS2)

- `(await loadAssistantRunner()).createAssistantRunner(...)` gives null without `assistant.core`. Make one per signed-in user and workspace.
- `lastSeq` is the `seq` of the last answer on the screen; without it a "yes" confirms nothing.
- A refusal on `continue` leaves the turn `working`: the screen offers `goOn(turnId)` or `cancel(turnId)`.
- `send`, `goOn`, `cancel`, `confirm` and `dismiss` reject with a `RuntimeDataError`; `confirmAll` answers `{ failed }` as before, without the code.
- A conversation list in the query cache is keyed under `assistantConversationsKey(tenantId)`. It is read again after a save only (the brief's `changed`), so the panel refreshes it itself after a turn that starts a conversation.

Rule 14: nothing generic needed a package: the client is oRPC's, the cache TanStack Query's, both installed. No file copied.

Reuse: `createAssistantRunner` of `runner.ts`, `rereadType`, `ownCache`, `askFor`, `toDataError`, `RuntimeDataError`, `typeKey` (through `rereadType`), `newId`. No second implementation.

Deviations:
- The refresh is `rereadType`, as for the chat's confirm: besides `typeKey(tenantId, typeId)` it marks the type's totals fresh and reads the computed values again (a formula may read another type).
- There was no query key for the conversation list (the chat reads it without the cache), so `assistantConversationsKey` is new, in `client.ts`.
- Codes of `TURN_REFUSALS` are named on the way out of the runner, not in the port, because the runner's rules sort refusals by the API's codes. The list in `client.ts` is typed `Record<TurnRefusal, true>`, so the schemas are not loaded and a new code fails the typecheck.
- A `@orpc/client` devDependency and the lockfile, outside "Owns".
- The calls are made through `askFor`, so none goes out once somebody else is signed in (not asked for by the brief).

Skipped: none. No server or program of this step is left running.
