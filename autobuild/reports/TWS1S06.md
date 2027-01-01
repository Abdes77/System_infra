STATUS: DONE

TWS1S06 "Pictures of a site". The work is in the working tree; nothing is committed.

Verify: exit 0 in 4036 s

(`.tmp/verify-TWS1S06.out`: `verify: ok in 4035.7 s`, `VERIFY EXIT 0`; 2296 test files passed, 34 skipped; 92020 tests passed, 63 skipped. One full run, no red test. No code changed after it.)

Before it: `drop database erp_test`, `pnpm db:setup`, `pnpm db:migrate`, `apps/client/test/page-data-settings.test.tsx` alone (12 passed), `vacuum analyze`, and that test again (12 passed). Test tenants before and after the prune: none either way. The dropped database had no `platform.tenants` table yet (the suite creates it), so `prune-test-tenants.mjs --all` had nothing to delete and exited 1 with `relation "platform.tenants" does not exist`.

## Done when

1. `pnpm test packages/server/test/sites/images.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/files` answered `Test Files 12 passed (12)`, `Tests 120 passed (120)`, and all are in the full run.
   - `sites/images.test.ts` covers: JPEG, PNG and WebP made by `safePicture`, read back byte for byte; the nearest width for 1, 480, 481, 961 and 1,920, and for a picture 300 wide; 0, -1, 1.5, 1,921, 1e9, `NaN`, `Infinity` and ids that are no picture; the same picture twice and eight times at once (one row, four objects left of 32); a failed change and a failed write leave no file; still served without its `file_objects` rows; no store.
2. Isolation, same run: a picture of tenant B, and of another site of A, is `null` at A's site. A cannot add to B's site (`23503`), take B's picture (`gone`) or drop its files.
3. The `SiteRef` of `host.ts` and of `@erp/server/sites/door` are proven equal by `expectTypeOf(...).toEqualTypeOf` in `images.test.ts`, checked by `tsc`.
4. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each answered `verify: ok`. `docs/DECISIONS.md` has the line of the brief and two more.

## What was built

- `packages/server/src/sites/images.ts` (new), exported by `sites/index.ts`.
- `packages/server/package.json`: `@erp/site` (`workspace:*`).
- Tests: `packages/server/test/sites/images.test.ts` (new), appended cases in `packages/server/test/isolation/sites.test.ts`.

## Used

- `safePicture` and its `SafePicture` type, `pictureWidths` (tests), `SITE_IMAGE_WIDTHS` for the widest width, `objectStore()`, `commitChange` and `getTenantDb`, the tables of 4507 and 0305, the test helpers `useLocalStore`, `makeSite`, `inChange` and the picture makers of `test/images/files.ts`.
- The order "bytes first, then the row, the bytes removed when the change fails" of `files/system-file.ts`.
- No new third-party package and no copied code; this is platform code, so no search (rule 14).

## Deviations

- `dropStoredPicture` is called after a failed change **and** after an add that answered `repeated`. Two adds of one picture at once each write files, and no network call may be made inside the change. It keeps every file a `site_images` row names, never rejects, and does nothing when `existing` is set.
- `StoredPicture.sizes` entries (`StoredFile`) also carry `sha256`, which each `file_objects` row needs. It is stored in `site_images.sizes` too; the comment of migration 4507 names only `width`, `fileId` and `bytes`.
- `SitePictureError` has a second code, `gone`: `existing` names no picture of this site.
- `pnpm install --offline` failed (`ERR_PNPM_NO_OFFLINE_META`, `@babel/types`). I added the three lines of the workspace link to `pnpm-lock.yaml` by hand; `pnpm install --frozen-lockfile --offline` then accepted it.
- HOWTO "Store a file of a new kind", step 5 (entry in `isolation-inputs/files.ts`): there is no procedure that takes an id yet. The isolation cases are in `isolation/sites.test.ts`; S09 adds the procedure's entry.
- `autobuild/state.json` was already modified when the step began; I did not touch it.

## Known limits

- A process that stops between the files and the row leaves objects that no row names: never served, not counted as storage, removed with the tenant.

## Skipped

None. No live check belongs to this step (the object store is the local stand-in).

## Screens owed

This step builds none. Still owed where `siteImages.add` arrives (S09 or later): adding a picture to a site and choosing among a site's pictures.

## For the chain session

- TWS4, TWS11 and S09, to add a picture: `putSitePicture` with no transaction open, then `commitChange` with `addSiteImage` (the change must return at least one event), then `dropStoredPicture` if it failed or answered `repeated`. The spec's `addSiteImage(tx, siteId, picture, source)` takes what `putSitePicture` stored.
- S08a2 (the route): `siteImage` does not ask the gate, so call it only for an open site. `etag` comes quoted (`"<sha256>-<width>"`). A missing store throws `SitePictureError('store_missing')`, not `null`.
- Nothing to report against TWS7 or TWS18.
