# TUI17S02a · Three small tools: fields by key, a mounted block for tests, a cache listener

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This step builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; the commands under "Done when" are the proof for this step. The next full run is in S02b.

## Outcome

Three things every later step uses exist and are tested on their own: the one place that finds a type or field
by its key, a test helper that mounts one block with the real data layer, and a listener that fires when the runtime's caches are emptied.

## Read

- `packages/config/src/contract.ts` lines 636 to 670 (`ResolvedAccess`, `ResolvedField`, `ResolvedRecordType`)
- `packages/runtime/src/data/cache.ts` lines 104 to 155; `packages/runtime/src/data/index.ts`
- `packages/runtime/test/data/helpers.tsx` (`fakeApi`, `meOf`, `mountRuntime`); `packages/runtime/test/data/clear.test.tsx`
- `packages/blocks/src/hooks.ts` lines 551 to 600 (`PageScope`); `packages/blocks/src/Boundary.tsx`; `packages/runtime/src/data/RuntimeDataProvider.tsx` lines 175 to 230 (`RuntimeExtension`)

## Owns

- `packages/blocks/src/inbox/keyed-type.ts` (new) and its line in `packages/blocks/src/index.ts`; `packages/blocks/test/inbox/keyed-type.test.ts` (new)
- `packages/runtime/src/data/cache.ts` and `index.ts` (the listener); `packages/runtime/test/data/cache-cleared.test.tsx` (new)
- `packages/runtime/test/mount-block.tsx`, `packages/runtime/test/mount-block.test.tsx` (new)

## Do not change

- `packages/blocks/test/contract/**`, `packages/ui/**`, `packages/config/src/**`, every existing block, `clearClient`.

## Interfaces

- `keyedType(recordTypes, typeKey, required: readonly string[], optional: readonly string[])` gives
  `{ type, typeId, field(key): string | undefined, missing: string[] }`, or `null` when the type is not there. Fields are found by their **key**
  in the page's `recordTypes`; one the member may not see is absent, never an error. This is the only place that turns a key into an id.
  Exported from `packages/blocks/src/index.ts` (the runtime uses it too), with the lists of required keys (spec D7):
  lead `name`, `last_message_at`; `inbox_message` `body`, `conversation`, `direction`, `sent_at`; `inbox_conversation` `lead`, `channel`, `status`;
  `schedule_booking` `title`, `starts_at`, `ends_at`, `status`.
- `onRuntimeCacheCleared(listener): () => void`, fired by `clearRuntimeCache()` only, **not** by `clearClient` (that also runs on a new `permissionsVersion`, and typed text must survive a refresh).
- `mountBlock({ type, settings, slots?, api, features, access?, vars?, on? })` draws one block through `BlockBoundary` in `RuntimeDataProvider`, with a page scope whose record types
  are read from `templates/crm/objects/*.json` (all fields visible; `access` hides types and fields and sets rights, conditions included, as `ResolvedAccess`), and gives
  host, client, the emitted events, `setVars()` and `unmount()`. It waits for the lazy chunk. Its own test mounts the existing block `text`.

## Done when

- `pnpm test packages/blocks/test/inbox/keyed-type.test.ts packages/runtime/test/data packages/runtime/test/mount-block.test.tsx` passes: a missing type, a hidden field, a missing required key; the listener fires on `clearRuntimeCache`, not on a new `permissionsVersion`, and not after it was taken back
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

## Out of scope

- The blocks, `BlockRuntime`, the catalog (S02b).
