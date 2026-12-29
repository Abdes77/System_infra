# TPREP1S07b · The photos of a checklist

## Outcome

A checklist takes photos into its keeping, shows them for a minute at a time to whoever may read the checklist, and lets a wrong one be set aside. This step comes before the saving (S05), which stores photos.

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
