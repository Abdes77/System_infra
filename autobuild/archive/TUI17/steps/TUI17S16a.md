# TUI17S16a · Main's new lint rule: one line of the lazily loaded data layer

> Added on 24 December after the merge of main ad16bedf9, because S16 may not touch `packages/runtime/src`.

## Outcome

`pnpm lint` passes again on the merged tree. Nothing a person sees changes.

## Read

- `biome.json` (`noFloatingPromises`); `packages/runtime/src/data/live/later.ts` (whole)

## Owns

- `packages/runtime/src/data/live/later.ts`

## Build

`Object.assign(loading, …)` in `start()` returns the promise it marks, which the rule reads as a promise nobody
waits for. Set the two members one by one instead. The marking itself stays: `use()` reads `status` and `value`
and then suspends nobody. No suppression comment, no change of the rule.

## Done when

- `pnpm test packages/runtime/test/inbox packages/runtime/test/meetings` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- No other file under `packages`, `apps`, `templates`, `e2e` or `tools` is changed

## Out of scope

- Everything else.
