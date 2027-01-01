STATUS: DONE

# TAS1S11a: the browser side, the runner and the typed parts

Verify: exit 0 in 2477 s

Log `.tmp/tas1/verify-TAS1S11a.log`: `Tests 115693 passed | 64 skipped (115757)`, `VERIFY-END exit 0 in 2477 s`. No file was edited after it started.
`node tools/verify.mjs --only typecheck|lint|check` each ok before it.

## Built

- `packages/runtime/src/assistant/runner.ts`: `createAssistantRunner`, `speakable`.
- `packages/runtime/src/assistant/typedParts.ts`: `createTypedParts`, `TYPED_INSERT_MAX`.
- `packages/api-contract/src/index.ts`: one line, the types `AssistantSend` and `AssistantTurn` are exported (wiring).
- `docs/DECISIONS.md`: three lines at the end of the TAS1 section.

## Done when

Command: `npx vitest run packages/runtime/test/assistant`: `Test Files 3 passed (3)`, `Tests 142 passed (142)` (the third file is `files.test.ts`).

1. Scripted port (`runner.test.ts`): done at once; six times `working` then `cancel`; a held turn waits and is not counted; 60 s of waits; lost connection before the server took the message (same id sent again) and after (`turn`, no second send); cancel while `send`, `continue`, `turn` and each of the three waits are under way; `confirmAll` refused in the middle; `changed` once with the right types; `speakable` with a 400-character statement; `heardSeq` null, equal, older; no `spoken` in a message typed whole.
2. More than 40 cases of typed parts (`typed-parts.test.ts`): each input type, 30 and 31 characters, emoji, combining mark, Arabic and Hebrew, undo of a deleted paste, cut, paste in the middle, Japanese and Swedish compositions, select all and type, a field that starts with text, 500 compositions giving one range, 200 and 201 parts.
3. 1,000 random sequences of 30 edits each: no unit that was not typed is inside a part (a seeded generator over a model of who put in each unit; it also asserts that enough units are marked).
4. `pnpm verify`: see the line above.

## For TAS1S11b and TAS7

- A port error is a refusal when it has an API `code` the runner knows; anything else counts as a lost connection. The port passes the errors of the client through, with `code` and `data`.
- `send` calls `onTurn` with a `working` turn before the first call, so the screen has the `turnId`.
- The field gives `start` as the selection start before the change (during a composition, the start of the composed text), and for a paste or a drop the text of `dataTransfer` as `data`. Send the `text` of `snapshot`. `typed: []` is left out of the request.
- Spoken text is first told as a change (`input`), then marked with `spoken(from, to)`.

Rule 14: nothing generic needed a package: input events are the browser's own, the runner is our own protocol; the query refresh is behind the port (react-query, installed, is wired in S11b). No file copied, no dependency added.

Reuse: the shapes of `@erp/api-contract` (`schemas/assistant.ts`, `ErrorCode`); the narrow-port pattern of `files.ts`. The server's `typedParts` in `assistant/permit.ts` is the other side (it reads ranges, this makes them), not a duplicate.

Deviations:
- Undo and redo unmark the whole field, also when they only take text away (the brief speaks of those that bring text back): the event names no place, and a restored pasted word can look like the start of what was typed over it.
- A paste or drop without `data` unmarks everything from `start` on, not the pasted stretch only: what was selected is not known.
- A composition keeps the unmarked state of what it leaves unchanged, so a keyboard that composes a pasted word again does not turn it into typed text.
- `heardSeq` is the highest `seq` heard in the message's own conversation, not over all conversations.
- Beyond the brief: `RATE_LIMITED`, `TENANT_BUSY`, `TENANT_MOVING` and `SERVICE_UNAVAILABLE` wait like `retryAfterMs`; lost connections are limited to 6, one second apart, inside the 60 s; `cancel` of a message the server never stored answers a `cancelled` turn.
- The 30-character limit counts UTF-16 units (the stricter reading).
- Safari's `insertFromComposition` does not count, as the brief's rule says: there, composed text makes the server ask.

Skipped: none.
