# TWS1: notes for whoever goes on

The hand-over is HANDOVER.md; facts for every builder and reviewer are FACTS.md. This file holds what the coming steps and other tracks must be told, and the lines of the closing.

## Put into the prompts of the coming steps (besides the brief)

- **S08a1 review**: it also reads the merge of main 2e056ed73 (8fc571972 and the repairs after it; `autobuild/reports/TWS1-merge-2.md`), above all `packages/db/src/platform-api.ts` and `tenant-db.ts`, and runs one full `pnpm verify` even when it changes nothing: nobody has run one on the merged tree.
- **S08a2**: "S08a2" in `autobuild/reports/TWS1S08a1.md`, "For the chain session". `siteImage` does not ask the gate, its `etag` is quoted, a missing store throws `SitePictureError('store_missing')`. `DOOR_RULES` is empty: the ticket answers 400. Tokens of private links never in a log, an error report or a `Referer`.
- **S08b**: `setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2000 })` before anything touches a database. The 503 for a missing `SITES_DOMAIN` is the entry's. Two `Host` headers, or none, were not tried on a real server. The door can hold both platform connections for 1.5 s. `SITES_RISK_CHECK=stand-in` only in the local stack.
- **S09**: a yes only by a member of the tenant with `customize`: `approveVersion` sees only `staffId` and `userId`, so a workflow or portal actor would pass; `goBack` and `resumeSite` ask nobody. Site ids in lower case, an id that is no UUID refused by the contract. `SiteDomainMissingError` is a fault of the settings. Check the quota `storage.bytes` before adding a picture; `putSitePicture` with no transaction open, change with `addSiteImage`, `dropStoredPicture` after a failure or `repeated`; after a drop start again at `putSitePicture`. No rows in UI_DEFERRED.md.
- **From the merge of main 2e056ed73** (details in `autobuild/reports/TWS1-merge-2.md`): S08b: `health.ts` also refuses main's new advertising and finder secrets. S10: main has 13 more browser tests, so "310 s free" and "191 to 192" no longer hold: measure. S11a, S11b: connections opened by scripts in `tools/kpi` need `JSON_TYPES`.
- **S12**: 3811 to 3814 are not in main 2e056ed73, none of the four. It tries `restore_swap` again if 3811 to 3814 are in the branch. Looks at the stand-in of the risk check, which is accepted outside Vercel when `APP_ENV` is missing or mistyped (stricter form: `packages/script-sandbox/src/env.ts`). Writes the row in FABLE_OWED.md.
- **S13b**: its check `report.mjs --extras` is red on main itself (0255113b2 and 2e056ed73, the same 8 lines). Do not count KWS9 (e). The two lists below.

## `Deploy:` line, as far as known (S13b completes it)

- `sites.core` stays off for everyone until tenant migrations 3811, 3812, 3813 and 3814 are in main together (board order 259).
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
- **TWS6**: a yes with purpose `test` is not looked at again for risk. A picked version is shown only with a valid yes and no open flag; a picker that throws makes the page a 5xx; `keep: true` for another version than the live one puts it into the network for everybody.
- **TWS12**: `setRiskCheck` goes into `register.ts`, with a time limit of its own. No function yet clears a flag or ends a stop (both need `getTenantDb(id, 'admin')`). A private link can be made of a version no check has seen.
- **TWS2, TWS7, TWS10**: the mode is in `data['site.mode']` of every section, because `SiteBase` has no place for it.
- **TWS10, TWS17**: `PART_SOURCES` holds fixed addresses; a workspace host in `form-action` does not fit it. `eraseSitePerson` returns nothing.
- **T12I, TWS3, TWS8**: `autobuild/reports/TWS1S05.md` and `.review.md`.
- **TWS18**: the same one word in `door/browser/ticket.ts:116`; its HOWTO example uses the rule `contact`, which has no line.
- **TWS11**: `packages/server-admin/src/lifecycle/export.ts` is changed by both tracks.
