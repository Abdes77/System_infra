# TPREP1S12 · The browser's side of checklists: reading, and saving by itself

## Outcome

Blocks and other modules' screens get checklists through one hook of `@erp/blocks`. What a person types is kept, sent by itself, repeated when the line breaks, and called "saved" only after the server said so. No screen yet.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` Q50.114 (last sentence), Q50.105; `docs/design/part-50.md` 6.2 (last paragraph), 8.1 (last two points), 8.2 screen 1
- the pattern: `packages/blocks/src/meetings.ts` with `packages/runtime/src/data/meetings.ts` and `data/meetings/{access,keys}.ts` (the late layer), `packages/runtime/test/meetings/`; `packages/runtime/src/data/own.ts` (`askFor`) and `cache.ts` (`ownCache`)
- how `RuntimeDataProvider.tsx` adds `meetings` (`grep -n meetings`); `BlockRuntime` in `packages/blocks/src/hooks.ts`

## Owns

- `packages/blocks/src/checklists.ts` (new) with its line in `index.ts` and one optional member in `BlockRuntime`; `packages/runtime/src/data/checklists.ts` and `data/checklists/{access,keys,save-queue}.ts` (new) with the lines in `RuntimeDataProvider.tsx`
- tests: `packages/runtime/test/checklists/{access.test.tsx,save-queue.test.ts,types.test.ts}`

## Do not change

- `packages/*/test/contract/**` is protected: an optional member needs no change there; if one does, report `STATUS: BLOCKED` with the test and the clause. The other members of the data layer; the offline queue (TPREP6).

## Interfaces

- `useChecklists()`: `ChecklistsAccess | undefined` (undefined without the feature or the client's `checklists`), with `useOn(subject)`, `useOne(id)`, `useHistory(id, itemKey)`, `useTemplates(typeId)`, `usePhotoLinks(id, photoIds)`, `start`, `choose`, `reopen`, `setPhotoAside`, `removeDraft`, `erase`, `report`, and `useFill(id)`. Types written out in `packages/blocks`; `types.test.ts` ties them to the contract.
- `useFill(id)`: `{ view, answer(itemKey, answer), addPhoto(itemKey, file), complete(), state: 'saved' | 'saving' | 'retrying' | 'refused', refusal, unsent }`.
- **`save-queue.ts` is pure** (an injected clock and `send`): it sends 2 seconds after the last change and at once when a section is left, when completing, and when the page is hidden; one call at a time; what changes meanwhile waits for the next; `base` is the version last seen **per item**. A lost answer: the same `commandId` again, with waits that grow to 30 seconds. An answer with `repeated: true` is compared: where the person's answer is neither the stored one nor the rival, it goes out as a new command. A refusal (`locked`, `complete`, `not_found`) stops the queue and keeps what was typed (`unsent`), to be copied.
- Photos: `uploadFile` of S08 first, then the id with the next save; one that failed stays with its reason and *Try again*.
- Another person signs in in this browser: nothing more is sent and what waits is dropped from memory (`ownCache`, `askFor`). Nothing is written to the device.
- The first load grows by at most 0.5 kB; everything else is in the late layer.

## Done when

- `pnpm test packages/runtime/test/checklists packages/runtime/test/meetings packages/blocks/test/contract packages/runtime/test/data` passes
- a generated history of changes, broken lines, late and double answers against a stand-in of the server's seven rules: nothing typed is missing from state, rival or history, and "saved" never stands while something is unsent
- two tabs of one person and two people: no loop of repeats; the number of requests is bounded and counted
- another person signs in while a save is on its way: no request after it, and nothing of the first person is shown
- without the feature the member is absent and no request is made
- the first load before and after in the report (`pnpm bundle:report`)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Any screen (S12b, S13), keeping answers on the device (TPREP6).

## Added on 31 December 2026

- From S06's report: the type of `.get` has `reopenings`; `choose` takes the version of the answer, `reopen` that of the checklist. There is no free migration number left in this track.

## Corrections after the second merge of main (76bcacd23a)

Read in the code on 31 December 2026. Where a line here differs from what stands above, this section wins.

- Part 60 now offers one member `BlockRuntime.modules` for all modules and asks for no further member per module (`docs/design/part-60.md:39`, D11). **The member `checklists` stays as briefed**: nothing fills `modules` yet, and saving item by item with a queue is neither a view nor an operation. Write this as a `Decision:` line. Do not touch `packages/blocks/src/modules.ts`.
- `packages/blocks/test/contract/hooks.test.tsx` changed in main and pins `modules` only; an optional member needs no change there.
- Every period of its own (a photo still being checked, a report that is `making`) goes through `pollEvery(client, ms)` (`packages/runtime/src/data/cache.ts`): a client made with `poll: false`, the public link of the portal, must ask nothing on a clock (`packages/runtime/test/poll-option.test.tsx`).
- `checklists` in `RuntimeApi` must be **optional**: `apps/portal/src/runtime-api.ts` is typed as `RuntimeApi` without a cast, and `apps/portal/test/runtime-api.test.ts` pins its groups to `files, formulas, me, records`. Add nothing in the portal; without the client's `checklists` the member is absent.
- Newest pattern for the late layer: `recordFilesLayer` in `packages/runtime/src/data/RuntimeDataProvider.tsx` (`later(() => import('./files.ts'))`, then `hook` and `call` with `cache.mine`).
- Done when, add: `apps/portal/test/runtime-api.test.ts packages/runtime/test/poll-option.test.tsx packages/runtime/test/modules/cost.test.tsx` pass; `pnpm bundle:report --app portal` exits 0 (now 320.59 of 330 kB with the runtime), its reading before and after in the report.
