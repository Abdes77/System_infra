# TAS1S11b: review

Two problems found and fixed. No frozen contract file was changed by the step or by this review.

## Found and fixed

1. **Medium: the comment told TAS7 too little about a turn left `working`** (`client.ts`, `index.ts`). It named only a refusal on a later step. The server also keeps the turn when the first `send` answers `AI_UNAVAILABLE` (`turn-procedures.test.ts`, "a provider that is down"), and a turn also stays `working` when the connection stays lost, the cancel included. A screen built by the old comment would have offered nothing there. The comment now names all three, and says that a `confirm` whose answer was lost may be sent again. New tests: `AI_UNAVAILABLE` on `send`, then `goOn`; a connection that stays lost, then `goOn`. The code did this right already.
2. **Low: a confirm refused with `CONFLICT` left the old row on the screen** (`client.ts`). The chat's confirm puts the server's current row into the cache (`applyConflict`, tested in `ask.test.tsx`); the runner's dropped it. It now uses the same `replaceRow`, for this tenant only; the error is still thrown as it came. New test, with another tenant's list that stays as it was.

Also new, for behaviour that was right but not tested here: a confirm whose answer was lost goes out once, and pressed again it carries the same hash and refreshes; a message that never arrived is sent again with the same id and content.

## Checked, no change needed

- **`cardHash`**: goes along as given. Without one the field is left out and the server answers `card_changed`; an old one gets the same. The caller sees `VALIDATION` with that issue, and nothing is read again.
- **Sent twice**: the message goes out again only after `turn` answered `NOT_FOUND`, with the same id. A confirm is never repeated by itself; the server answers a repeated one the same and saves once.
- **Refresh**: `typeKey` of the saved type and tenant, and the conversation list. `rereadType` also reads the computed values of every type again, as after every write of the runtime: a formula may read another type. Nothing once somebody else is signed in.
- **Codes**: all nine of `TURN_REFUSALS` (the type keeps the list whole); the others stay. The runner still sees the API's own codes, so its sorting holds.
- **Without `assistant.core`**: null before anything is made; no request.
- **Start of the app**: `index.ts` has a dynamic import and types only; the test walks the static imports. `optimistic.ts`, new in `client.ts`, is already part of the start. The sizes and K5 are the builder's; I did not build or measure again.
- **`@orpc/client`**: needed for tests on the real client. The other tests that need it reach into `apps/client/node_modules`; declaring it is cleaner. Version from the catalog, already pinned and used by both apps, development only, in `docs/DECISIONS.md`; the lockfile fits (`pnpm install --frozen-lockfile --lockfile-only`), `licences` and `pins` pass.
- No second implementation, no file copied, no text or screen. `runner.ts` and `typedParts.ts` are untouched.

## Left as it is, for TAS7

- `confirmAll` answers `{ failed }` without the code (rule of `runner.ts`), also when only the answer was lost. The screen should read the conversation again, or press that one alone, to learn why.
- A connection that stays lost arrives as `UNKNOWN`, as everywhere in the runtime.
- The `queryClient` has to be the one of `RuntimeDataProvider`, not the app's own of `apps/client/src/api.ts`; with that one a save would refresh nothing on the page.

## Commands, on the final code

- `npx vitest run packages/runtime/test/assistant/client.test.ts`: 23 passed.
- `npx vitest run packages/runtime/test/assistant packages/runtime/test/data`: 34 files, 708 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- No full `pnpm verify` (order 1031); the builder's `Verify:` line stays open.
