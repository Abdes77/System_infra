STATUS: DONE

Verify: exit 0 in 5019 s

Run by the orchestrator on the final code (autobuild/handoff/TWS1/verify-S09-build3.txt: 174,631 passed, 92 skipped, 0 failed; code unchanged while it ran). The first full run was red on two files (section "After the first full verify").

## Done when

1. **Procedures, domains and the store.** `pnpm test packages/server/test/procedures/sites.test.ts packages/server/test/procedures/site-domains.test.ts packages/server/test/sites`: exit 0, `Test Files 37 passed (37)`, `Tests 646 passed (646)`. Where each part is proven:
   - each procedure, its codes, its feature off, its grant, ids that are no lower-case UUID: `sites.test.ts` "the feature, the grant and the input" and "what is refused, and with which code"; `site-domains.test.ts`;
   - `sites.create` without `SITES_DOMAIN`: 500 with no variable name in the answer, the name in the log, no site made;
   - the yes by an admin; refused to support staff, both role previews, viewer, sales, limited, an API key of the admin role (`/api/v1` 404, `/api/rpc` 401), a portal user (404 on the portal, 401 on the workspace), a workflow step as a person and as a role, a job. A walk over `packages` and `apps` pins that only `procedures/sites.ts` calls `approveVersion`;
   - `back` and `resume` refused to support staff and both previews;
   - repeated yes and withdrawal write nothing, two and eight at once, both limits of 30: `sites.test.ts` and `../sites/yes.test.ts`;
   - full quota, a version of another site for a private link, the whole way with audit rows and events that hold ids only;
   - `siteImages.add` with real uploads and the stand-in scan `eicar`.
2. **Stages, isolation, contract.** `pnpm test packages/server/test/billing-stage packages/server/test/isolation/procedures packages/api-contract/test`: exit 0, 21 files, 1764 tests. The four reads are in the pinned list; the case "of the websites only looking at one and what ends something goes on in every stage" pins `restricted` and `shut` for all 18 procedures.
   Because world.ts changed, the whole folder was run too, alone: `pnpm test packages/server/test/isolation`: exit 0, 92 files, 5093 tests.
3. **Assistant.** `node tools/checks/assistant-actions.mjs`: exit 0, `364 procedures have a row`. `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: exit 0, 33 files, 1532 tests.
4. **Exports.** `pnpm contract:export` wrote `contracts/2026-12-31-20261231T140802Z-1c6168d*.json` (4 files); `pnpm api:openapi` wrote `packages/api-contract/openapi/v1.json`, unchanged, as nothing here is `publicApi`. `pnpm check` accepts both.
5. **K2.** `pnpm kpi:k2 --gate`, alone: exit 0, `K2: 100% (26275 of 26275 matrix cases pass, 0 fail`.
6. **Typecheck, lint, check.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
7. Further suites that read the contract or the quotas (limits, files, portal containment, personal matrix, hardening, server-admin coverage and others): exit 0, 37 files, 632 tests.

## After the first full verify

It ended red with two failures of 174,715 tests.

1. `packages/server/test/procedures/email.test.ts`, the pinned list of every `pause` and `resume` in the tenant contract. `sites.pause` and `sites.resume` are new on purpose, so the list has exactly these two more, the comment and the title say why, and the feature of both is pinned as `sites.core`, as for `webhooks.resume`. Any other one is still red. The other tests that list the contract's groups or procedures (`isolation/print`, `isolation/webhooks`, `webhooks/leak`, `server-admin` `fleet/alerts-resolve`) look at their own group only.
2. `packages/server/test/sites/images.test.ts`: `safePicture` answered `picture_broken` for a good PNG. **Not repeated and its cause not known**; nothing was changed for it, so it can come again. What was tried, and a fault proven beside it, is under "For the chain session:" and in `autobuild/FINDINGS.md`, TWS1-F3.

Run after the repair:

- `pnpm exec vitest run packages/server/test/procedures/email.test.ts packages/server/test/sites/images.test.ts packages/server/test/procedures/sites.test.ts packages/server/test/procedures/site-domains.test.ts packages/api-contract/test`: exit 0, `Test Files 15 passed (15)`, `Tests 328 passed (328)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## After the independent reading

Points 1, 2, 3, 4, 6, 7, 8 and 10 are repaired; 5, 9 and 11 are not built (notes under "For the chain session:"). The new tests were run first on the code as it was: `vitest run packages/server/test/procedures/sites.test.ts packages/server/test/sites/yes.test.ts`, `13 failed | 50 passed`. The points "to be proven" (1, 6, 7) were all true.

| Point | Repair | Test, and what it said without the repair |
| --- | --- | --- |
| 1 main address | `addressesOf` takes the features from `siteAllowance` of `sites/serve.ts`, the function of the site app itself | "the state of the bill ...", compared with the gate's `mainHost`: the free address in place of the own one. With `t.runtime.held` alone the trial part is red |
| 2 private link | `onlyThePerson` first in `previewLink` | "support staff in a session ...": `[support, 200]` in place of `403 FORBIDDEN` |
| 3 repeated picture | a picture the site has is answered before the quota and any write; one that another call added meanwhile rolls the change back | "takes a scanned upload ...": more audit rows and events; "two at once of one picture": `[3, 3]` in place of `[2, 2]`; "no room left ...": without the early answer 402 in place of 200 |
| 4 pause, resume | `NothingToDo`, as for the yes | "a pause of a paused site ..." in `yes.test.ts`: 43 audit rows in place of 3; in `sites.test.ts`: a row more |
| 6 places | counted from the rows alone, under the site's lock; no memory of the process | "... whose change fails at its end take no place": 30 failed changes, then `rate_limited` with no row there |
| 7 answer after the commit | addresses are read before the change; `create` takes its own from `createSite` | "no change is made whose answer fails": `[sites.approve, 409]`, because the calls before it had changed the site and answered 500; "a new website ...": 500 though the site was made |
| 8 no free address | version, then address, then link (`assertPreviewable`) | "a site without a free address ...": 500, and link, audit row and event were left |
| 10 tests | "before anything is read" and its spy are gone, only the 400 is claimed; two active own names, the one asked for first verified last; the 31st withdrawal refused at the API; two at once for the 30th place, of each kind | the code was right, so each was shown by taking it out and putting it back: no sort by `verifiedAt`: `www` in place of `shop`; no count for withdrawals: 200 in place of 422; no lock on the site's row: both of two pass |

What stays:

- 3: with storage used up to the last byte `siteImages.add` is 402 also for a picture the site has: the request path asks `meta.quota`, which the brief wants, before the handler.
- 7: after the commit the site itself is still read once from the tenant's database, the one that has just taken the change. If it stops answering in that moment, the answer is a 500 for a change that stands.

Run on the final code, each exit 0:

- `sites`, `site-domains` and `email` of `test/procedures`, with `test/sites`: 38 files, 677 tests.
- `test/isolation/sites.test.ts` and the three `test/isolation/procedures*`: 4 files, 1392 tests.
- `test/billing-stage`, `packages/api-contract/test`: 18 files, 388 tests.
- `test/assistant`: 32 files, 1520 tests.
- `pnpm kpi:k2 --gate`, alone: `K2: 100% (26275 of 26275 matrix cases pass, 0 fail`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

## For the `Deploy:` line and docs/HUMAN_TODO.md (S13b writes both)

`siteImages.add` decodes pictures in the **client app**, whose function then needs 1 GB of memory, as TWS18 measured. This step does not set it.

## Screens owed

No screen was built. The blocks that exist read record types or data sources; none reads a website, and `button` has only a label and a style. So each line names the nearest block and the setting it lacks.

- **The proposal, with yes and feedback**: `sites.get`, `sites.versions`, `sites.previewLink`, `sites.approve`, `sites.feedback`, `sites.back`, `sites.withdraw`. Nearest: `detail` for the site and `list` for its versions, each with a source other than a record type; `form` for the feedback; `button` with an action setting. The yes must send the `sha256` and `rev` the person was shown.
- **The address**: `sites.get`, `siteDomains.list`, `siteDomains.request`, `siteDomains.verify`, `siteDomains.remove`. Nearest: `list` with that source and row actions, and `form` with one text field.
- **Pause**: `sites.get`, `sites.pause`, `sites.resume`. Nearest: `button` with an action setting and a question before it, beside `detail`.

## Deviations:

- Existing tests changed, because the brief changes what they pinned:
  - `sites/store.test.ts` "a site's life": the second yes to the live version and the second withdrawal now write nothing, so later revisions and counts are lower. That "back" survives a second yes to the same version is now in `yes.test.ts`, through a pause.
    A second pause and a second resume write nothing either (point 4 of the reading), so its list has one `site.pause` and one `site.resume` and two events fewer.
  - `sites/yes.test.ts` "counts what is written and nothing else": the clock of the process is no longer moved, as only the rows count now (point 6).
  - `procedures/email.test.ts`, not under "Owns": its exact list of every `pause` and `resume` of the tenant contract has `sites.pause` and `sites.resume` more, with their feature pinned.
  - `sites/yes.test.ts` "what happens while the check looks counts": a withdrawal without a yes would write nothing now, so a yes for a test is given first.
  - `sites/shown-pictures.test.ts` "beyond the twenty": a standing yes said again is no newer yes; the case now says that, then withdraws and agrees again.
- `makePreview` takes `{ siteId, versionId }`; its test callers follow.
- `packages/server/src/sites/index.ts` exports the new reads, and `test/assistant/parity.test.ts` knows a form for the new id `siteVersionSha`. Both are outside "Owns" and needed as wiring.
- The isolation world has no free address for its site, since `client-functions.test.ts` pins the names of B; the entry of `sites.previewLink` gives A's site one before its valid call. `sites.approve` is tried there with the purpose `test`.
- `takeHourlySlot`, which the brief names for the limits, is not used: its memory keeps a place that a rolled back change took. The count under the site's lock is exact by itself, also across processes.
- `packages/server/src/sites/serve.ts` exports `siteAllowance` and `sites/images.ts` has the new read `sitePictureOf`; both files are outside "Owns" and needed for points 1 and 3. `packages/config/src/features.ts`: the texts of `sites.edit` and `sites.domains` say "needs sites.core", as those of other keys do (point 9).

## Skipped:

None. The step needs no account or key.

## Used:

- Uploads, scan and object store of `files.*`; `storeOrConflict`; `safePicture`, `putSitePicture`, `addSiteImage`, `dropStoredPicture`; `checkQuota`; `siteAllowance`; `previewAsked`; `mapped`.
- `custom-domains.ts` with the surface `siteDomainsOn`, and `domainRequestError` of `domains.*`. No second copy of any of them.
- No new package, nothing copied. No search was made: the step is platform-specific code only.

## For the chain session:

- **TWS1-F3, `packages/server/src/images/safe.ts` (track TWS18), a good picture refused as broken.**
  - Seen: once, in the full verify; the file was over after 226 ms, where this picture alone takes about 150 to 250 ms, so it was neither the 10 seconds nor the queue. The log has nothing else on it, because `safe.ts` drops every cause.
  - Tried without success, about 8 minutes: 1,482 of the same picture in 12 processes with 9 GB written over beside them; `images/limits`, `images/wasm` and this file in one worker; `test/images`, `test/sites` and neighbours in three workers beside a busy CPU and 6 GB; the 27 files that ended last before it in the red run (without `tools/test/shards.test.ts`) and it, the same way.
  - Proven: a thread that cannot start is answered `picture_broken`. In a process with `ulimit -n 256`: make a good PNG (made), open `/dev/null` until `EMFILE`, make the same PNG: `picture_broken` after 2 ms, the thread's error being `ERR_WORKER_INIT_FAILED`, `EMFILE`; close them: made again. Not shown: that the red run was this.
  - Read in the code, not run: the same answer comes when `new Worker` throws, when a thread ends without an answer or runs out of memory, and when the `import` or `init` of a codec fails inside `picture-worker.mjs`, whose one `catch` does not tell it from a bad file.
  - Repair suggested: answer `ERR_WORKER_INIT_FAILED` and a throwing `new Worker` with `picture_busy` (worth another try); let `picture-worker.mjs` answer a failure before the file is touched with a word of its own, which becomes `picture_unavailable`; log the stage and the error's `code`, never its message, which may quote the file. Then the next red run names its cause. A test can put a class that emits such an error in the place of `Worker`, as `limits.test.ts` does.
- `siteImages.add` works on an upload, and `files.uploadStart` needs `files.attachments`. A plan that sells `sites.edit` without it cannot add pictures.
- Of a site with more than 20 agreed versions, a yes for a test said again no longer brings the pictures of the oldest back; withdraw and agree again. A track that shows old versions in tests must know it.
- `sites.saveVersion` has a hidden card, so the assistant cannot save, when the document holds an uploaded picture: a picture has no name. The track of the assistant's site editing needs a name for pictures first.
- `sites.rename` raises `rev`, so a yes from a screen opened before it gets `site_changed`.
- `sites.approve` for `go_live` answers `site_check_missing` until TWS12 sets a check (`SITES_RISK_CHECK=stand-in` outside production).
- **For TWS12, before it sets a real check (point 5 of the reading; read in the code, not run):** the look at suspicious websites is not covered by the limit. `approveVersion` asks it (`lookAgain`) before the 30 of an hour are counted, and also for a yes to the live version that then writes nothing. With a slow or paid check one admin session can have it asked without end. Give the looks a count of their own, or keep the outcome by version and check for some minutes. Test: a counting check, 31st yes: not asked.
- **`sites.edit` and `sites.domains` without `sites.core` (point 9; read, not run):** the request path asks one key, so `saveVersion`, `siteImages.add` and `siteDomains.*` still answer when `sites.core` is taken away; nothing goes online by it. The texts of the two keys now say that they need it. Whoever sells plans gives or takes them together; to enforce it, ask `sites.core` in `siteAnswer`.
- **For the track that reads feedback (point 11; read, not run):** in a support session `feedback` and `withdraw` store the member in `site_approvals.user_id`; only the audit row names the staff member. Who takes feedback as the customer's own opinion must look at the audit row, or refuse `feedback` in a support session first.
- `docs/DECISIONS.md` has fifteen lines of this step: the brief's four (the first and fourth with a sentence more), five on what the brief left open and six after the independent reading.
