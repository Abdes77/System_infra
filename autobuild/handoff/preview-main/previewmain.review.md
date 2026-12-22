# Review: preview repair for main (22 December 2026)

**Approved for main.** The escalation is closed for `x-config-preview` `1` and `live` and for previews as roles. I found no way for a draft to give a right, a type, a field or a value. No product behaviour had to change; I added a test, restored a control and corrected comments.

Changed frozen files, both reviewed and approved:

- `docs/contracts/configuration.md` (§8.3 and the §5, §8.3 entry of Deviations): says what the code does.
- `packages/server/test/contract/preview-rights.test.ts` (new): honest. With the three source files put back to the commit before, 14 of 14 cases fail; with the repair, 14 pass.

I changed neither file, so the CONTRACT lines and the manifest stand.

## Found and changed

1. **Low, missing test.** Nothing proved through the API that a draft change of a *published* field or type has no effect; the builder's report says so. Added `packages/server/test/permissions/preview-draft-schema.test.ts` (3 cases, all fail without the repair). The draft changes a default, number pattern, formula over the hidden amount, type, options, `required`, the `hidden` tag and a record rule, or removes the previewer's own role. 42 reads answer the same with `1`, `live` and no header; creates with `live` store and refuse the same.
2. **Low, lost control.** Case 6 of `packages/server/test/workflows/permissions.test.ts` no longer showed that a preview was in effect. It now has a page of the draft, given with both header values and not without the header.
3. **Trivial, untrue or unwrapped comments** in `apps/client/src/api.ts`, `packages/builder/src/preview/Preview.tsx` and `packages/server/src/print/outputs.ts`. `docs/THREAT_MODEL.md` names the new test; two lines at the end of `docs/DECISIONS.md`.

## Checked

**1. The class.** A temporary test (removed) had a member with `customize`, the limited role and a second role, almost all features on, and a draft that widened both roles, added a role and changed the deal type in every way named above except a table column. About 120 reads were compared with the answer without the header: records (list with filter and sort, get, totals, labels, computed, history, search, CSV export, uniqueness), comments, files, formulas, print, workflows (list, runs), people, members, organisation, schedule settings, notifications, change feed, device, offline.
- Own preview: the only differences were meant ones. Print templates are the draft's pages, `offline.policy` answers `preview`, `device.open` answers `memory`.
- Six role sets under both header values (admin, own role, second role, viewer, a draft-only role, that role with admin): no hidden value, no 5xx, nothing answered that is refused without the header.
- Writes with `live` (create, update, remove, CSV import, comments, role assignment, uniqueness recheck) equal those without the header. With `1` every record write is refused.
- A draft print page naming the hidden amount and draft-only fields shows neither.
- Read in the code, not exercised by my test: `ai.ask`, the inbox, approvals, schedule slots and bookings, finished exports. They use the request's published store or bindings, or refuse a preview. The portal does not read the headers.
- A table column was not tried. The store's whole schema is the published one.

**2. `config.resolved`.** `recordTypes` and `grants` equal the published ones in the own preview. Views naming a hidden or draft-only field are left out. Drafts need a builder grant, as before. In a preview as roles, two different conditions on a person's units over a field hidden from one side can leave an action marked `opaque` that the store refuses; `opaque` means the server decides (§5.8), so this is within the contract.

**3. Without the header, and caches.** The path makes the same calls as before, and the cache and access tests pass. A preview does not use the cache of resolved configurations, the totals memory or the memory of the change feed; made files are refused in a preview; the preview in the browser has its own query client and no device copy.

**4. Changed tests.** Each new expectation follows from §8.3. None is loosened; each still proves its title.

**5. Preview for people.** A temporary browser test (removed) drew a draft page with list, chart, figure, board and form on a draft-only type, and the same on companies with a draft-only field. The page is drawn whole, without a script error: blocks say "not available", a draft-only column is left out. A list filtered or sorted by a draft-only field says "The records could not be loaded."

## Left as it was

- **Low, older than this change:** `comments.create` works in a read-only preview and in a preview as roles, on records the person may read. It gives no extra right, but the preview bar says nothing can be saved. For a later step.

## Commands (`PGPORT=5433`)

| Command | Result |
|---|---|
| vitest: permissions, contract, workflows permissions, `packages/config/test`, `packages/builder/test`, after my last edit | 91 files, 1,816 tests passed |
| vitest: workflows, procedures, isolation, request path, feed, device, offline, branding files that use a preview | 41 files, 481 tests passed |
| `pnpm typecheck`, `pnpm lint` (both before the last comment re-wrap in `api.ts`; biome passes on that file since), `pnpm check` | exit 0 |
| `pnpm test:e2e e2e/builder-preview.spec.ts e2e/builder-schema.spec.ts` | 4 passed |

`pnpm verify` was not run, as told.

**A mistake of mine:** I ran `pnpm check` twice without `PGPORT=5433`. Its `deploy-build` check then used the server on port 5432, which I was told not to touch: each run created an empty scratch database `erp_deploy_build_<pid>_<hex>` there and dropped it, and first drops scratch databases of that name whose process is gone. It touches no other database. The check failed for that reason and passes with the prefix.
