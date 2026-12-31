# TPREP1S07b · The photos of a checklist

## Outcome

A checklist takes photos into its keeping, shows them for a minute at a time to whoever may read the checklist, and lets a wrong one be set aside. This step comes before the saving (S05), which stores photos.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on the drafts of the steps before it: `git apply --3way --exclude='autobuild/*' autobuild/failed/TPREP1S07b-ahead.patch`. It is a draft, not a finished step. Where an earlier step was changed since, the code in the tree wins. Read the draft against this brief, repair it, run everything the brief and the notes name, and judge its decisions: those you keep become `Decision:` lines.

Its notes, as written then ("System_infra", "scratchpad" and "uncommitted" there mean the second work copy):

> TPREP1S07b is written in /home/user/tprep1-next (nothing committed). NOTHING WAS TESTED: no vitest, verify, check, build or database command ran.
> Ran only: `tsc -p packages/server` (0 errors); an ad-hoc tsc over the changed tests (errors only on lines I did not write: world.ts and test helpers importing `.mjs`); Biome --write on the changed `.ts` files (clean); `pnpm i18n:test-language`.
> **New:** `packages/server/src/checklists/photos.ts`, `packages/server/test/checklists/photos.test.ts`.
> **Changed source:** `packages/server/src/{checklists/can.ts, checklists/index.ts, procedures/checklists.ts, assistant/names.ts, assistant/rules/checklists.ts, assistant/rules/types.ts, assistant/locales/en.json}`, `packages/api-contract/src/contract/checklists.ts`, `packages/i18n/locales/{en,ar-XB}.json`, `docs/ARCHITECTURE.md` (the `checklists` row).
> **Changed tests:** `packages/server/test/{checklists/can.test.ts, checklists/support.ts, isolation/world.ts (each tenant's checklist gets a photo), isolation-inputs/checklists.ts, isolation-inputs/types.ts, billing-stage/matrix.test.ts}`, `packages/permissions/test/matrix/part-50{.test,-oracle}.ts`. The K2 floor for record cases went from 108 to 180.
> **Builder must run:** `pnpm test packages/server/test/checklists packages/server/test/files packages/server/test/isolation packages/server/test/assistant packages/server/test/billing-stage packages/permissions/test/matrix/part-50.test.ts packages/api-contract packages/i18n/test/i18n.test.ts`; `node tools/verify.mjs --only typecheck`, then `lint`, then `check`; the full gate; the count baseline.
> **Most likely to need a fix:** both bundle cases (`photos.ts` and all of `index.ts`), the 60-second case (mocks `Date.now` across a database read), the "no file store" case (stubs `APP_ENV=production`), the 100/101 case against the 5 s limit, and the assistant card of `setPhotoAside`. None of the SQL has been executed.
> **Decisions (for `Decision:` lines in the report):**
> - `photoLinks` answers one entry per asked id, in order: `{ url, expiresAt }` or `{ reason }` (`unknown`, `scanning`, `refused`, `no_photos_here`). It repeats no ids, because K1 counts a foreign id in a 200 answer as a leak.
> - Limits: all photos count for the 300, including refused and set-aside ones. For an item's `most`, those two do not count; an item without `photos` takes 20. Codes: `too_many_in_call`, `too_many_photos`, `too_many_for_item`.
> - The same photo id for the same item is one photo, even with a second upload; another item or checklist gives `photo_id_taken`. A photo through a link uses its file id as its id. Only pictures are taken (`file_type`). A future `takenAt` becomes now, an unusable one null.
> - Setting aside works on a complete checklist until the lock. A second time keeps the first reason and writes nothing; the same command after the lock answers as before. It and `addChecklistPhotos` raise the checklist's version; `addPhotos` does not, so S05 raises it once.
> - `addChecklistPhotos` needs `features` on `c`, which design 5's `c` lacks. It locks the checklist and files but no record, because the right comes from the link; the calling module must check that link. TPREP4 must register its file holder under `action_links` (`LINK_FILE_HOLDER`).
> **Brief against documents and code:** design 6.1 gives `.photoLinks` assistant class `r`; I made it `never`, as HOWTO asks for links that work by themselves (like `files.download`). The brief's scan states `scanning/clean/refused` differ from `.get`, which keeps S04's file status; only `photoLinks` says `refused`.
> **Faults of earlier steps:** none found in the parts of S01, S02, S04 and S07 I read; I did not review S08. S07's CONTRACT line in `docs/DECISIONS.md` still has the placeholder sha256. I wrote no line in `docs/DECISIONS.md`.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 5.1 (photos), 6.1 (`.photoLinks`, `.setPhotoAside`), 12; `autobuild/SPEC.md` Q50.107, Q50.108, Q50.123
- `packages/server/src/files/take.ts` (S07); `packages/server/src/checklists/{access,can}.ts`; `signDownload` in `packages/server/src/adapters/object-store.ts`

## Owns

- `packages/server/src/checklists/photos.ts` (new); procedures `.photoLinks`, `.setPhotoAside`; the member `setPhotoAside` of `can.ts`
- tests: `packages/server/test/checklists/photos.test.ts`; the K1, K2 and assistant lines of both procedures

## Do not change

- `files/take.ts`, `jobs/file-jobs.ts` (a fault found there is repaired with a test and named in the report), the claim, the contracts.

## Interfaces

- `addChecklistPhotos(c, { id, itemKey, files, linkId })` and the inner `addPhotos` S05 uses: locks in the order of the common page, take the files, write the rows; the same photo id twice is one photo; at most 300 per checklist, 100 per call, the item's `most`; a locked checklist `locked`, a complete one `complete`.
- A photo is shown only when its file is `clean`; its state comes along (`scan`: `scanning`, `clean`, `refused`). For `incomplete` a refused photo counts as none (S01).
- `checklists.photoLinks({ id, photoIds })`: at most 60, readable subject, photos of this checklist, `clean`, `signDownload` for 60 seconds; one that may not be shown is left out with its reason as a code.
- `checklists.setPhotoAside({ commandId, id, photoId, reason })`: change right, until the lock, then `locked`. It stays and is marked.
- `photosPossible(ctx)`: the feature `files.attachments` and `objectStore()`; without them adding a photo is refused with `no_photos_here` and nothing throws at start.

## Done when

- `pnpm test packages/server/test/checklists packages/server/test/files packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant` passes
- the 301st photo, the 101st of a call and one more than the item's `most` are refused, also when two calls come at once
- set aside before and after the lock; twice; a photo of another checklist, of another company and one still being checked is not signed
- without a file store, and without the feature, checklists work and photos are refused with `no_photos_here`
- the bundle of `addChecklistPhotos` holds nothing of `auth/`, `billing/`, `procedures/`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Upload in the browser (S08), small pictures (S11a), photos through a link (TPREP4).

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- The draft applies cleanly on the merged tree (`git apply --cached --check`, exit 0). On origin/main alone it does not, as expected: apply it after the merge.
- Its product code holds no word of `neutral-words`; "car" and "boat" stand in tests only, which are not read.
- Draft note "S07's CONTRACT line still has the placeholder sha256": out of date. The line in `docs/DECISIONS.md` and `tools/contract-frozen.json` both have 4a23c939..., which is the hash of the merged `docs/contracts/records.md`.
- **Count baseline.** S07b is the first step to compare after the merge, and main renamed tests without writing the baseline anew. `count.mjs --compare` will report these as lost although this track lost nothing (names of the baseline that main no longer has):
  - `packages/blocks/test/chat/chat.test.tsx`: "asks and answers as before when the runner has every member and answers hold proposals" (now "asks with converse, and never with ask, when the runner has every member")
  - `packages/server/test/ai/actions.test.ts`: "without the value of a field that is hidden, read-only or gone since" (now "an open one without any value, a decided one without that of a field ...")
  - `packages/inbox-widget-client/test/attacks.test.ts`: four "attack-flood: an hour of failing <target> asks no more ..." (each now four cases, "..., the session alive|dead, <since>, asks no more ...")
  - `tools/test/e2e-shards.test.ts`: `refuses "1/99 undefined"` (now `1/<number of spec files + 1>`, 1/102 on main)
  Give them with `--moves <json>` (`tests: [{ file, from, to }]`; main:tools/test/count.mjs, `readMoves`) and name them in the report as main's; anything else that is missing is a real loss. Read from the sources, not from a run: the list of a real run decides.
