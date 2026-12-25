# Review of TUI17S02b: three registered blocks, two runtime members, two namespaces

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Result: no fault found in the product code. Two gaps in the step's tests, both closed. Only `packages/runtime/test/inbox/provider.test.tsx` was changed.

## Found and changed

1. **A change of the grant alone was not proven** (medium, test). The test "follow a new answer of `me`" changes features and grants together, and the new features alone already renew everything. Three faults passed all tests: `mayCustomize` left out of the dependencies of the `inbox` memo; `inbox` left out of those of the runtime memo; `meetings` left out of those of the runtime memo. A member who is given or loses `customize` would have kept the old sentence or link. Added: "follow a new grant while the features stay as they are", once with `inbox.core` alone and once with `schedule.core` alone (with both, a change of one hides the missing other). All three faults are caught now.
2. **The member's time zone was not proven** (medium, test). The test compares with the zone of the machine, which is UTC here, so `timeZoneOfMember: 'UTC'` for everybody passed. Added: a browser in `America/New_York` gives that zone, and one that names none gives `UTC`. Both faults (always UTC; no fallback) are caught now.

The step changed no frozen contract file.

## Faults planted

22 different ones, each taken out again (`git status` shows the test file above and `autobuild/state.json`, which was already changed when the review began).

- Caught by the step's own tests, 16: `inbox` without the client check; `files` without the client check; `files` without its feature; `ai` always true; `meetings` without the client check; `meetings` on `inbox.core`; `mayCustomize` true for any grant; the `inbox` memo on `api.inbox`; the `meetings` memo on `api.schedule`; the inbox key under `records`; `inboxConversation` without `inbox_conversation`; `inboxLeads` without the missing fields; `meetings` with the texts of `inbox`; a wrong event of `inboxConversation`; `inboxLeads` on feature `core`; settings of `meetings` not strict.
- Missed, now caught, 4: the three of finding 1 and "always UTC" of finding 2.
- Planted only after the new tests, caught, 1: no `UTC` fallback.
- The parser imported in `packages/formula/src/values/dates.ts`: caught by `packages/formula/test/imports.test.ts` ("entry src/dates.ts reaches src/parse/index.ts").

A first version of the grant test had both members in one tenant and did not catch the two faults of the runtime memo; the test now takes one member at a time, and the faults were planted again and caught.

## Followed to the callers and readers

- Builder: the block list and the visual editor offer a block only with its feature; the settings form draws and edits all three. The canvas of the visual editor has no `inbox` or `meetings`, so the blocks say "not available here" there.
- Staff editor and template editor: their preview clients have no `inbox`, `schedule` or `files`; the blocks say "not available".
- Print: a block without `print` is left out, its slot's blocks are printed (`printTree`), and nothing is read for it.
- The assistant's screens (main's new code): `SCREEN_BLOCKS` does not hold the three, and `readingRuntime` names its members one by one, so the writes that S03b adds to `inbox` do not reach a made screen by themselves.
- Builder help: offers the three only to a tenant with their feature; the generated catalogue is up to date.
- Device copy: stores `records`, `me` and `config` only. Feed: `all` and `reset` reach both new keys; a data source's rows stay the only exception.
- Prefetch: loads the chunk with the feature on, reads nothing (`data` is empty).

## The merge

Against main at 3dc414200: both catalogs only gained keys (three block names and the two namespaces), no key is lost, changed or doubled; `NAMESPACES`, `index.ts`, the import rule and the lock file only gained lines, apart from the one word in the rule and the rewrapped head comment of the provider. `pnpm install --frozen-lockfile` accepts the lock file.

## Notes for later steps (nothing changed)

- S04: `timeZoneOfMember` is read when the member is made, not at each render. A device that changes its zone while the app is open keeps the old one until a reload or a new `me` with other features or grant.
- S16 or S18: `subject` is the first slot with a fixed name; the builder shows it by its raw name ("Slot subject").
- `docs/BLOCKS.md` line 19 does not name the three blocks yet; TUI17S21 has that.

## Size

`shellKb` 332.34, measured here; at most 335.53. `parserInShell` false.

## Not checked

- The full `pnpm verify` was not run again: only a test file changed; the builder's run is exit 0 in 2023 s.
- 331.53 kB for main alone was taken as given, not measured.
- `pnpm test:e2e`, `pnpm test:a11y`, K1 and K2; no page holds the blocks yet.
- The builder's figure of 4.7 kB for the dates entry in the shell.
- The three blocks in a real browser.

## Ran

| Command | Result |
|---|---|
| `pnpm vitest run --project browser` on the step's tests, before the change | 7 files, 166 tests passed |
| `pnpm vitest run --project browser packages/runtime/test/inbox packages/blocks/test/inbox packages/blocks/test/standard.test.ts` with each planted fault (the parser's with `packages/formula/test/imports.test.ts`) | as above |
| `pnpm vitest run --project browser packages/runtime/test/inbox`, after the change | 24 passed |
| `pnpm vitest run --project browser packages/blocks/test packages/i18n packages/runtime/test packages/formula/test/imports.test.ts packages/builder/test packages/print/test` | 206 files, 3405 tests passed, 91 s |
| `ERP_CONTRACT=1 pnpm vitest run --project browser packages/blocks/test/contract` | 4 files, 28 tests passed |
| `pnpm vitest run tools/ai/test/block-catalogue.test.ts` | 4 passed |
| `pnpm vitest run packages/server/test/assistant/screens.test.ts` | 317 passed |
| `pnpm vitest run packages/server/test/ai/builder-help.test.ts` | 28 passed |
| `node tools/checks/imports.mjs` | ok, 5029 files |
| `node tools/checks/run.mjs` (`pnpm check`) | ok, 200 fixtures of 38 checks |
| `pnpm typecheck` in `packages/runtime` | exit 0 |
| `biome check packages/runtime/test/inbox` | clean after its own formatting |
| `pnpm bundle:report` | exit 0 |
| `pnpm install --frozen-lockfile --offline --ignore-scripts` | exit 0 |
| a script comparing both catalogs with main's | only added keys |

## Read

- The brief, the builder's report, the diff 3c842ae30..1f6cc2b55, and the conflict part of merge c61fee73c
- `packages/runtime/src/data/`: `RuntimeDataProvider.tsx`, `keys.ts`, `inbox.ts`, `meetings.ts`; parts of `feed.ts`, `print.ts`, `data-sources.ts`; `device/persist.ts` by search
- `packages/runtime/src/`: parts of `render/AnswerScreen.tsx`, `print/tree.ts`, `nav/prefetch.ts`; `packages/runtime/test/mount-block.tsx`, part of `test/data/helpers.tsx`
- `packages/blocks/src/`: the three new blocks, `inbox.ts`, `meetings.ts`, `inbox/keyed-type.ts`, `standard.ts`, `blocks/detail/definition.ts`; parts of `Boundary.tsx`, `form/settings.ts`, `form/model.ts`, `figure/settings.ts`; parts of `test/standard.test.ts`, `screen-settings.test.ts`, `hidden-settings.test.ts`
- `packages/builder/src/`: `puck/env.tsx`; parts of `puck/config.tsx`, `page-editor/{PageEditor,AddBlock,BlockTreeView}.tsx`, `forms/schema.ts`, `preview/Preview.tsx`
- `packages/server/src/`: parts of `ai/builder-help.ts`, `assistant/screen-tools.ts`, `assistant/screen-refs.ts`; `packages/api-contract/src/schemas/screen.ts` (part)
- Parts of `packages/print/src/walk.ts`, `apps/admin/src/views/tenants/config-source.ts`, `.dependency-cruiser.cjs`, `packages/formula/{package.json,src/dates.ts,test/imports.test.ts}`, `docs/BLOCKS.md`, `docs/HOWTO.md`
