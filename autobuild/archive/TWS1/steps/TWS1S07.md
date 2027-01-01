# TWS1S07 · The store: versions, the yes, pause, back, stop, and private previews

## Outcome

One module changes a site's state. What is saved has passed the check of `@erp/site` and can never change; only a person's yes to exactly that content puts it online, and only after a look at suspicious content. A version can be shown privately for seven days.

## Needs from TWS7 and TWS18

Both are in the branch. This step uses `checkSite`, `canonicalSite` and the type `SiteDoc` of `@erp/site`, and `EXAMPLE_SITES` of **`@erp/site/examples`**: entries `{ key, doc, imageIds }`, whose picture ids are made-up words (`craftsman-anna`). `site_images` holds UUIDs, so a test that saves an example stores pictures and puts their ids into a copy of the document. Of TWS18: nothing.

## Read

- autobuild/SPEC.md, Q45.102 (last sentence), Q45.103, Q45.104, Q45.109, "Decisions taken by default"
- packages/db/migrations/tenant/4502 to 4505 and 4508 (the triggers and their error words); packages/server/src/sites/domains.ts, images.ts, register.ts, serve.ts
- packages/site/src/check/index.ts, canonical.ts; packages/server/src/portal/session.ts (`newPortalToken`, `isPortalToken`, `portalTokenHash`); `commitChange` and `ValidationError` in packages/db; packages/config/src/limits.ts
- docs/HOWTO.md: "Add a limit key", "Add a job", "Add a schedule"; packages/server/test/isolation-jobs/README.md

## Owns

- packages/server/src/sites/store.ts, preview.ts, stand-in.ts, jobs.ts, register.ts, index.ts (the last three exist); packages/server/src/jobs/index.ts only if needed: it calls `registerSites()` and `registerSitesJobs()` already
- packages/config/src/site-limits.ts (new) and its export; apps/admin/src/views/tenants/plan.tsx: the default of the new key in the existing list, no new screen
- packages/server/test/sites/store.test.ts, yes.test.ts, preview.test.ts, clean-job.test.ts (new); packages/server/test/isolation/sites.test.ts, isolation-jobs/sites.ts (append); .env.example: `SITES_RISK_CHECK`; docs/DECISIONS.md (end)

## Do not change

packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs (track TWS7); packages/server/src/sites/door/**, packages/server/src/images/** (track TWS18): no change, no copy, no stand-in. A name that is missing there is reported under `For the chain session:` with what it stops, never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/knowledge, packages/server/src/middleware/stage.ts, anything under tools/checks that is not named under "Owns"

## Interfaces

Each function takes `(db: TenantDb, actor: Actor, input)` and is one `commitChange`; audit rows and events hold ids and codes only. Refusals are `SiteStoreError` with one of the codes named here.

1. **`createSite({ name, wanted }, limits)`**: `sites.max` (default 3, a limit key with `siteLimitsOf`), counted under a lock for the tenant; `site_limit`. The platform and the tenant database cannot be changed in one transaction: take `newId()`, claim the free address, write the site; when that fails, release the address (`claimSiteSubdomain`, `releaseSiteSubdomain` of domains.ts; the claim writes no audit row, this change does). `SiteDomainMissingError` of the claim (`SITES_DOMAIN` missing or unfit) is a fault of the settings and not of the person: it goes through unchanged, never as a `SiteStoreError`. What a stopped process leaves behind is removed by the job of item 8.
2. **`saveVersion({ siteId, doc, origin, basedOn })`**: `checkSite(doc, { features, entitlements: [], imageIds: await siteImageIds(…) })`; its problems are given back as they are. Stored and hashed is the `doc` that `checkSite` returned: `sha256` hex of `canonicalSite(doc)` in UTF-8. The number is counted under a lock on the site. Event `site.version.saved { siteId, versionId }`. Then the look of item 5.
3. **`approveVersion({ siteId, versionId, sha256, purpose, expectedRev })`**, in the order: the actor is a person of the tenant (`staffId !== null` or `userId === null`: `site_not_a_person`; here and not in the procedure alone, so that no job, key or support session gets past it); site there; not `stopped` (`site_stopped`); `expectedRev` (`site_changed`); the hash equals the version's (`site_other_content`); flagged and not cleared (`site_waits_for_staff`); with `go_live` no risk check registered (`site_check_missing`). One change: the `yes` row, and with `go_live` pointer, `previous_approval_id` (the old live one if it may still be used, else null), status `live`, `rev + 1`. With `test` no pointer moves.
4. **`withdrawApproval({ siteId, versionId })`**: not for the live version (`site_version_live`; the trigger says `SITE_VERSION_LIVE`); the previous one is emptied in the same change. **`giveFeedback({ siteId, versionId, text })`**: event `site.feedback.given { siteId, approvalId }`. **`pauseSite`, `resumeSite`** (`site_no_version` without a live approval), **`goBack({ siteId, expectedRev })`** (the previous one goes live; the old live one becomes the previous one only if it may still be used, not withdrawn and with no flag that is not cleared, else `previous_approval_id` is null: the trigger would refuse the whole change; `site_no_previous`), **`renameSite`**, **`stopSite({ siteId, code })`** for staff through `getTenantDb(id, 'admin')`. Every change of state or flags: event `site.state.changed { siteId }`. Trigger errors that still come through (two at once) become the same codes, never a 500: every one has SQLSTATE 42501, so read the **message** (`SITE_NO_YES`, `SITE_STOPPED`, `SITE_FLAGGED`, `SITE_ROW_FIXED`, `SITE_STAFF_ONLY`, `SITE_VERSION_LIVE`); a 42501 with another message is a missing right and stays an error.
5. **The look.** `setRiskCheck(check: (doc: SiteDoc, site: { tenantId: string; siteId: string }) => Promise<readonly string[]> | readonly string[])`. `saveVersion` asks it and writes a `site_flags` row (`saved`) for what it finds. `approveVersion` with `go_live` asks it again, because a version may have been saved before the check was there; codes found then are stored in a change of their own and the yes is refused; a version staff have cleared after its last flag is not asked about again. A check that throws refuses with `site_check_missing`. `flagVersion(tx, versionId, codes, 'nightly')` for the job of TWS12.
6. **The stand-in** `passEveryLook()` in stand-in.ts lets everything pass (not in testing.ts: packages/server/test/workflows/integrate.test.ts fails when a product file imports one). `registerSites()` sets it when `SITES_RISK_CHECK=stand-in`; where `refusalApplies()` (production) it does not, writes one log line and goes on: go-live then stays refused. `siteSeamKeys()` gets the key `look` beside those it has (`consent:`, `erase:`, `loader:`, `picker`, `visitor`).
7. **preview.ts**: `makePreview(db, actor, versionId): Promise<{ token, expiresAt }>` (`newPortalToken()`, only the hash stored, 7 days; `site_waits_for_staff` for a flagged version), `openPreview(site: OpenSite, token): Promise<{ versionId, doc } | null>`: hash looked up inside the host's tenant, the version belongs to the host's site, not expired, not flagged now. `previewUrl(site, token)` = `https://<free address>/_s/preview/<token>`.
8. **Job `sites.clean`**, defined in `registerSitesJobs()` of jobs.ts beside `sites.forget` (its first line ends the function when that one is known), daily by `defineSchedule`, feature `sites.core`, in slices of 200: versions older than 180 days without an approval **and without a flag**, not the newest of their site; expired previews and those of deleted versions; an address of a site that does not exist and is older than an hour.

## Done when

- `pnpm test packages/server/test/sites/store.test.ts` passes: every function, code and event; `createSite` without `SITES_DOMAIN` throws `SiteDomainMissingError` and leaves no row; the three example sites saved, read back from the database and hashed again to the same hash; the fourth site, ten at once; a problem of `checkSite` passed on; numbers without a gap or a double when eight save at once.
- `pnpm test packages/server/test/sites/yes.test.ts` passes: no check registered; a version saved before the check and found bad at the yes; flagged, cleared, flagged again; a changed `rev`; another hash; an actor with a `staffId`, and one without a `userId`; back with a flagged live version, which leaves no previous one; yes against withdraw, pause, stop and back, 50 rounds each: what is online has a valid yes for its content every time.
- `pnpm test packages/server/test/sites/preview.test.ts packages/server/test/sites/clean-job.test.ts packages/server/test/sites/register.test.ts` passes: an expired, altered, foreign (other site, other tenant) token and one whose version was flagged later open nothing; the job killed between slices and run twice; the stand-in refused in production.
- `pnpm test packages/server/test/isolation/sites.test.ts packages/server/test/isolation/jobs.test.ts packages/config/test/limits.test.ts packages/server/test/workflows/integrate.test.ts packages/server/test/jobs/registry.test.ts` passes (limits.test.ts pins `CONFIG_LIMIT_KEYS`: `sites.max` is a list of its own in site-limits.ts, as `EMAIL_LIMIT_DEFAULTS` is one in packages/server/src/email/limits.ts) with B's ids in every function.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass; docs/DECISIONS.md has the lines below; the report has `Verify: exit 0`.

## Lines for docs/DECISIONS.md

- the look is taken again at the yes, else a version saved before TWS12 would never have been looked at.
- a flagged version is not deleted after 180 days: it is the evidence of a stop.
- entitlements are empty: the owner's own parts come with TWS15.

## For the reviewer

You did not see the work and try to break it. Get a version online that nobody agreed to, or that no check has seen, by order, by timing, by two sites, by a document that reads differently after the database (numbers, Unicode, members named `__proto__`). Then a preview of something flagged, expired or foreign. When you change nothing outside autobuild/ and docs/, run no full verify; when you do, run it as below and put the new `Verify:` line in your review report as well.

## Proving it

- `pg_ctlcluster 16 main start` before any database command. Fixtures are made-up people and companies under `.example.test`. A test that makes a staff member ends with `afterAll(removeSupportStaff)` (packages/server/test/support/staff-member.ts).
- One full `pnpm verify` to its end when all code is final. It lasts about 65 minutes and nothing runs beside it (no test, build, server or browser). Before it: drop the database `erp_test`, `pnpm db:setup`, `pnpm db:migrate`, and `pnpm test apps/client/test/page-data-settings.test.tsx` until it is green (a cold cache turns it red). Then in the background: `mkdir -p .tmp; nohup setsid sh -c 'pnpm verify; echo "VERIFY EXIT $?"' > .tmp/verify-TWS1S07.out 2>&1 &`, then repeat `timeout 580 sh -c 'until grep -q "^VERIFY EXIT" .tmp/verify-TWS1S07.out; do sleep 10; done'; tail -n 40 .tmp/verify-TWS1S07.out`. The report carries the line `Verify: exit 0 in <n> s`, at the start of a line and only when it is true; the gate asks for it. Code changed afterwards: run it again.
- Red now and then in a loaded full run and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', inbox/ai/kpi.test.ts KINB9, schedule.test.ts 'TSCH attack 10', tools/db/prune-test-tenants.test.ts. Run such a file alone, name it in the report, run the full verify again. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS1S07: `. The report says under `Used:` which existing code or installed package each thing rests on, and under `For the chain session:` whatever other tracks must know.

## Out of scope

Procedures and who may call them (S09), serving (S08a1), the real look at suspicious sites (TWS12).
