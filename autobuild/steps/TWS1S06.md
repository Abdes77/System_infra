# TWS1S06 · Pictures of a site

## Outcome

A picture that `safePicture` made belongs to one site, is stored once and served in the nearest width there is; a picture of one site can never be asked for at another.

## Needs from TWS7 and TWS18

Both are in this branch: TWS7 is complete and came with `main`, TWS18 was merged at 18d94bb5c. One look before you write: `git grep -n "export const safePicture" packages/server/src/images/safe.ts && git grep -n "SITE_IMAGE_WIDTHS" packages/site/src/pictures.ts`. Finds one of them nothing: report `STATUS: BLOCKED` with the missing file and do not merge yourself.

| Name | From | Step | State |
| --- | --- | --- | --- |
| `safePicture`, `SafePicture`, `PictureError` | `@erp/server/images` (the file is src/images/safe.ts; there is no index.ts) | TWS18S03 | done, in the branch |
| `SiteRef` (its type, for the proof below) | `@erp/server/sites/door` | TWS18S01 | done, in the branch |
| `SITE_IMAGE_WIDTHS` (480, 960, 1440, 1920) | `@erp/site`, **not yet a dependency of packages/server** | TWS7S04 | done, in the branch |

## Read

- autobuild/SPEC.md, Q45.110; packages/server/src/images/safe.ts lines 1 to 45; packages/site/src/pictures.ts; the comment at `image` in packages/site/src/part.ts
- packages/server/src/adapters/object-store.ts lines 90 to 125; packages/server/src/files/system-file.ts from line 100 (bytes first, then the row, the bytes removed when the change fails); docs/HOWTO.md "Store a file of a new kind"; packages/db/migrations/tenant/0305_file_objects.sql, 4507_site_images.sql
- packages/server/src/sites/serve.ts and index.ts; packages/server/test/isolation/sites.test.ts

## Owns

- packages/server/src/sites/images.ts (new), index.ts (exports); packages/server/package.json and pnpm-lock.yaml: the workspace dependency `@erp/site` (`workspace:*`, then `pnpm install --offline`), which is not there yet; .dependency-cruiser.cjs allows it already
- packages/server/test/sites/images.test.ts (new), packages/server/test/isolation/sites.test.ts (append); docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

```ts
export const SITE_IMAGE_KIND = 'site_image';                              // the kind in tenant.file_objects
export interface StoredPicture { sha256: string; width: number; height: number; sizes: readonly { width: number; fileId: string; bytes: number }[]; existing: string | null }
export interface SiteImageSource { source: string; url: string | null }  // a short code: upload, website, knowledge
export function putSitePicture(db: TenantDb, siteId: string, picture: SafePicture): Promise<StoredPicture>;     // no transaction open
export function addSiteImage(tx: TenantWriteTx, siteId: string, picture: StoredPicture, source: SiteImageSource): Promise<{ id: string; repeated: boolean }>;
export function dropStoredPicture(tenantId: string, picture: StoredPicture): Promise<void>;                     // after a change that failed
export function siteImageIds(run: SqlRunner, siteId: string): Promise<ReadonlySet<string>>;                     // for checkSite
export function siteImage(site: SiteRef, id: string, width: number): Promise<{ bytes: Uint8Array; width: number; etag: string } | null>;
```

1. **Two calls, because the network may not be asked inside a transaction** (a tenant's transaction ends after 5 s): `putSitePicture` writes each file to `objectStore()` under a `newId()`, at most four at once, or answers `existing` when this site already has the hash. `addSiteImage` then writes the `site_images` row and one `file_objects` row for each file (kind `site_image`, type `image/webp`, status `clean`, its hash and size), so that storage counts, the staff export and the deletion of a tenant cover them. The same hash again gives the first id.
2. **Serving reads `site_images` and the object only**, never `file_objects`: a tenant restore rewinds that table and keeps this one, and pictures of a live site must not vanish with it.
3. `siteImage` looks the id up by tenant **and** site; a width from 1 to 1,920 gives the smallest file at least as wide, else the widest; anything else, another site's id or a missing object is `null`. The `etag` is made of the picture's hash and the file's width.
4. Without an object store: `SitePictureError('store_missing')`. No link of the store is ever given out.

## Done when

- `pnpm test packages/server/test/sites/images.test.ts` passes: a JPEG, a PNG and a WebP made by `safePicture`, stored, read back byte for byte; the nearest width for 1, 480, 481, 1,920 and for a picture 300 wide; 0, 1,921, 1.5 and `NaN`; the same picture twice, and eight times at once: one row and no file left over; a change that fails leaves no file; the picture still there when its `file_objects` rows are gone; no store.
- `pnpm test packages/server/test/isolation/sites.test.ts packages/server/test/files` passes: a picture of tenant B, and of another site of A, is `null` at A's site.
- The type of a `SiteRef` of host.ts and of `@erp/server/sites/door` are proven the same by a type test in images.test.ts.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the line below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- the spec's `addSiteImage(tx, siteId, picture, source)` takes what `putSitePicture` stored, so that no file is sent to the object store inside a transaction. TWS4 and TWS11 call both; say it under `For the chain session:`.

## For the reviewer

You did not see the work and try to break it. Ask for pictures that are not this site's, for widths that cost memory, and stop the process between the file and the row: what is left, and does it hurt anybody? When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S06.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S06.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S06.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S06: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

The route and its headers (S08a2), the procedure `siteImages.add` (S09), removing pictures.
