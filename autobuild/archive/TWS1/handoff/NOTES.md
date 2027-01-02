# TWS1: notes for whoever goes on

**For other tracks, from 30 December 2026 (S13b passes them on):**
- TWS2, TWS8, TWS10: `siteMode` gets a third value `pages` with S08d (online after the shut, by the staff setting `keep`). Take something new only in `open`, forms not in `pages`; `goesOn` on a `POST` that only ends or gives back.
- TUI08: its staff page of presets is where the setting of S08d gets a screen; its `settings.module.list` for customers leaves `staffOnly` settings out.
- TWS6: a version shown in its picker must be among the 20 newest with a yes, or its pictures are a 404 (S08c).
- TWS7: `docs/ARCHITECTURE.md` and the comment in `packages/site/src/part.ts` still say that any picture width is answered; only 480, 960, 1440 and 1920 are.
- TWS18: `sites/door/review-order41.test.ts` can be red after `door/rules.test.ts` in one worker (`for=constructor` stays in `support.ts`).
- Migrations of TWS1 are platform 4500 to 4502 and tenant 4502 to 4508.

**Two new steps, agreed by the chain session on 25 December 2026, 06:51 UTC; they are in the plan now.** Order: TWS1S08a3 (style, robots.txt, widths), TWS1S08c (pictures only of versions that may be shown, finding TWS1-F1), TWS1S08b. S08b depends on S08a3 and S03b; S10 also on S08c. S08c keeps the picture ids 20 s, not the 60 s of the ruling: 60 s and the network's 60 s would break the 90 s of Q45.107. S08b's prompt: its 503 for a missing `SITES_DOMAIN` is answered before the app, so below `/_s/preview/` it needs `no-store` and `X-Robots-Tag: noindex, nofollow` too. For TWS6: a version under test can fall out of the 20 newest versions with a yes; its pictures would then be a 404.

The hand-over is HANDOVER.md; facts for every builder and reviewer are FACTS.md. This file holds what the coming steps and other tracks must be told, and the lines of the closing.

## Rulings of the chain session, 25 December 2026, 05:00 and 05:14 UTC: one small new step before S08b, with a review

Not in the plan yet: add it (for example `TWS1S08a3`, Opus high, reviewed) with `node autobuild/ab.mjs replan` now that S08a2 is closed. All three are deviations from the spec's letter: a line each in `docs/DECISIONS.md` with the reason.

1. **An old style address answers with today's file for 60 s**, as the script already does, so that a page the network still keeps never shows without style after a release. Test as ruled: a release that changes the style, then the old address: 200 with today's bytes inside the window, 404 after it. To settle when building: the script's rule as built is a cache time of 60 s on the answer for any other hash, not a window that ends in a 404; look at `routes.ts`, and if the two cannot both hold, say so to the chain session.
2. **robots.txt allows `/_s/style/`, `/_s/script/`, `/_s/i/` and `/_s/preview/`** (ruling of 05:14, in place of the one of 05:00), the rest of `/_s/` stays disallowed. Reasons: search engines must see a page as people do; and an engine that may not fetch a published private link can still list its address, with the token, and never sees `noindex`. Condition: EVERY answer below `/_s/preview/` (200, 404, an expired token, any error) carries the HTTP header `X-Robots-Tag: noindex, nofollow` besides the page's own meta tag, and `no-store` as S08a2's review made it. Tests: the header on each of those answers; the four allowed, every other `/_s/` path refused; nothing private served under the first three (the test names what lives there).
3. **Picture widths are answered only for a fixed list** (about ten, those the page's own `srcset` uses); any other width is a 404 that never touches the object store, so a stranger cannot force 1,920 reads for each picture. The list goes into DECISIONS. `SITE_IMAGE_WIDTHS` of `@erp/site` has 480, 960, 1440 and 1920 today. It replaces "the nearest width" of the briefs S06 and S08a2: their tests for other widths change with it, for this reason, recorded.

## Put into the prompts of the coming steps (besides the brief)

- **S08b**: the function needs a folder `site/` beside its bundle with the script and two fonts; `SITE_ASSET_FILES` (S08a2) names them. `setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 })` before anything touches a database. The 503 for a missing `SITES_DOMAIN` is the entry's. Two `Host` headers, or none, were not tried on a real server. The door can hold both platform connections for 1.5 s. `SITES_RISK_CHECK=stand-in` only in the local stack.
- **S09**: a yes only by a member of the tenant with `customize`: `approveVersion` sees only `staffId` and `userId`, so a workflow or portal actor would pass; `goBack` and `resumeSite` ask nobody. Site ids in lower case, an id that is no UUID refused by the contract. `SiteDomainMissingError` is a fault of the settings. Check the quota `storage.bytes` before adding a picture; `putSitePicture` with no transaction open, change with `addSiteImage`, `dropStoredPicture` after a failure or `repeated`; after a drop start again at `putSitePicture`. No rows in UI_DEFERRED.md.
- **From the merge of main 2e056ed73** (details in `autobuild/reports/TWS1-merge-2.md`): S08b: `health.ts` also refuses main's new advertising and finder secrets. S10: main has 13 more browser tests, so "310 s free" and "191 to 192" no longer hold: measure. S11a, S11b: connections opened by scripts in `tools/kpi` need `JSON_TYPES`.
- **S12**: 3811 to 3814 are not in main 2e056ed73, none of the four. It tries `restore_swap` again if 3811 to 3814 are in the branch. Looks at the stand-in of the risk check, which is accepted outside Vercel when `APP_ENV` is missing or mistyped (stricter form: `packages/script-sandbox/src/env.ts`). Writes the row in FABLE_OWED.md.
- **S13b**: its check `report.mjs --extras` is red on main itself (0255113b2 and 2e056ed73, the same 8 lines). Do not count KWS9 (e). The two lists below.

## `Deploy:` line, as far as known (S13b completes it)

- (Met on 31 December 2026: 3811 to 3815 are in main 2efc83bb8f; say so in the line.) `sites.core` stays off for everyone until tenant migrations 3811, 3812, 3813 and 3814 are in main together (board order 259).
- `APP_ENV=production` on the worker; `SITES_RISK_CHECK` empty everywhere.
- The client app needs 1 GB of memory before `sites.edit` is switched on (`siteImages.add` decodes pictures there).
- `SITES_DOMAIN` must be a domain apart from the app's, the workspaces' and the portals'; `SITES_SIGNING_KEY`, `HOSTING_SITE_PROJECT_ID` as in `.env.example`.
- Migrations: platform 4500, 4501; tenant 4502 to 4508 (TWS18: platform 4578).

## Lines for docs/HUMAN_TODO.md (S13b writes them)

- The settings above; the hosting project `apps/site` (items 12.TWS1-1 and 12.TWS1-2 are there already).
- The hosting provider's access log holds the address of a private link with its token.

## For other tracks

- **TWS4**: `profile.current` is not registered yet; until then pages with `contact` or `hours` are never kept. `keep.test.ts` and `isolation/sites.test.ts` register a stand-in under that key; a second registration is a `TypeError`, so they need another way then.
- **TWS4, TWS11**: the order for adding a picture, see S09.
- **TWS6**: a loader gets the picked `versionId` with the live version's `approvalId` and `sha256` (harmless today). A yes with purpose `test` is not looked at again for risk. A picked version is shown only with a valid yes and no open flag; a picker that throws makes the page a 5xx; `keep: true` for another version than the live one puts it into the network for everybody.
- **TWS12**: `setRiskCheck` goes into `register.ts`, with a time limit of its own. No function yet clears a flag or ends a stop (both need `getTenantDb(id, 'admin')`). A private link can be made of a version no check has seen.
- **TWS2, TWS7, TWS10**: the mode is in `data['site.mode']` of every section, because `SiteBase` has no place for it.
- **TWS10, TWS17**: `PART_SOURCES` holds fixed addresses; a workspace host in `form-action` does not fit it. `eraseSitePerson` returns nothing.
- **T12I, TWS3, TWS8**: `autobuild/reports/TWS1S05.md` and `.review.md`.
- **TWS18**: the same one word in `door/browser/ticket.ts:116`; its HOWTO example uses the rule `contact`, which has no line.
- **TWS11**: `packages/server-admin/src/lifecycle/export.ts` is changed by both tracks.

**30 December, 17:00 UTC, from the third reading of health.ts (autobuild/reports/TWS1S08b.reading-3.md):** items 4, 5 and 6 (clock, four more refused names, a test of the two times) go into S12's prompt, with an independent look, as health.ts is tenant isolation. Item 1 is the keeper's (role-safety.ts), told to the chain session. **S13b:** the list of the closing isolation review names health.ts.
