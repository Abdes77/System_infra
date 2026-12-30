STATUS: DONE

TPREP1S04 "Starting and reading". The draft `autobuild/failed/TPREP1S04-ahead.patch` was applied (`git apply --3way --exclude='autobuild/*'`), read against the brief and run for the first time. Its server code needed no repair; I changed only tests (see "What I changed in the draft").

Verify: exit 0 in 5149 s

Test tenants: before 1962, after 337

Red run: test-7, run 1, exit 1, tree f9d2a4aa8d1f6651: packages/server/test/share/wired.test.ts > the copy from end to end > is kept nowhere: no file, no row and no event holds the PDF

- **The red run.** The test ran into its limit of 5,000 ms (5,007 ms); the other tests of that part passed. Neither the test nor its limit was changed. Alone (`pnpm test packages/server/test/share/wired.test.ts`) all 31 pass and this one takes 4,306 ms, so it has little room on this machine. It searches every table with a `tenant_id` in the schemas `tenant` and `jobs`, one query after another, and does so twice (`tablesWith`). The test after it makes and mails a share in the same way without that search and takes 373 ms. Cause, **inferred, not proven**: the two searches take nearly all of the time, and the load of a full part pushes it over the limit. This step adds no table. By the coordinator, S01's first run hit the same limit. Part 7 run again on the same code: exit 0 in 572 s. It will probably come back until its owner gives it room.
- **Typecheck in this verify** took 1 s because all 61 tasks came from the turbo cache of an earlier run on the same inputs.
- **Runs before the full verify that were not green:** a `both` over the whole folder `packages/server/test/isolation` was cut off by my own time limit of 595 s and gave no result; I ran the narrower set below instead. While I wrote tests, one new case of `can.test.ts` timed out through a fault of the test itself (it changed a record without `for update`, which the store always takes first); corrected.

## Done when

- **The step's tests.** `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/server/test/checklists packages/server/test/isolation/{procedures,procedures-2,procedures-valid,cross-cutting,not-compared}.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract packages/i18n/test/i18n.test.ts'` (paths written out): tests exit 0 in 190 s; typecheck, lint and check exit 0. In the full verify: `start.test.ts` 20, `read.test.ts` 5, `can.test.ts` 42, `part-50.test.ts` 326 cases passed.
- **A record one may not read.** `read.test.ts`, "answers `.on`, `.get` and `.start` as an invented id and that of another company": 20 calls over the API, one identical 404 body for all.
- **A checklist on two records, one readable.** "is read whole by who may read one; the other is counted and named nowhere": the other record's id, type and title are nowhere in the answers of `.get` and `.on`.
- **The same id twice at once.** `start.test.ts`, "makes one checklist when two ask at once, with one command or two" and "waits for a start under way: `repeated` for the same, `not_found` for another". The second one waits until the later call is really blocked by the first.
- **An older and an archived version by `versionId`; a draft version.** "refuses an archived one by id and by origin, and starts its exact versions"; "is `not_found` for a template that is not there, a draft and an unknown origin" (the point from the review of S02).
- **An origin nobody used yet.** "writes an origin nobody used once for eight starts at once": one template, one version, eight checklists on it.
- **The named filler and a holder.** `can.test.ts`: the filler may fill in and nothing else, and nothing without read; a holder's `mayFill` is not even asked for who may not read.
- **`not_offered`.** By id and by origin for another type and for an archived template; by id for another class.
- **`can` against the procedures.** "is what the procedures do": five roles, two record types, three states, over the API, 30 cases. `fill` is compared with `holdChecklist(…, 'fill')`, because `.save` comes with S05.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** exit 0, also as parts of the full verify.

**The tests fail without the code.** I put six faults in, one at a time, and took each out again; each turned at least one test red: no `on conflict` for the id of a checklist; none for the origin of a template; no second question for the right after the lock on the record; no lock on the checklist; draft versions let through; no look for an existing id first.

## What I changed in the draft

- `blockedBy(tx)` moved from `origins.test.ts` to `support.ts`; the draft's own loop, which slept, is gone.
- New cases: a start under way (above); a removal of the record under way, with and without a second record that gives the right; a second change that waits for the checklist's row; an API key starts, repeats and is refused by its rights.

## Decisions

Decision: the look for an existing id comes before the template, so a repeat still answers `repeated` after the template was archived or got a newer version. A repeated command whose checklist was removed is `not_found`.
Decision: `ChecklistView` also has `hiddenSubjects` and `doc`, the pinned document, for the rules of the fill screen. `by` and `who` are names of members, never ids; null for a link or a former member.
Decision: `.on` answers `can` for each checklist, and `can.start` and `blocked` for the record. In a head, who and when are those of the completion, or of the start while it is a draft. The list has no paging and no limit.
Decision: in `can` only `fill` and `start` have rules; the other members are false until their steps add them. `blocked` is `support` for every support session.
Decision: `registerChecklistHolder` answers a function that removes the holder (common page), not `void` (design 5.1).
Decision: a start raises the event `checklist.started` with `{ id }`; design 5.1 does not list it.

Deviations:

- **The company's language.** I found no setting that holds one, so the title is the template's `en` name, which every template has.
- **"An API key starts and saves".** The functions take a key's actor and a test proves it for starting. Over the API a key reaches only procedures marked `publicApi`; I marked none, since that is a public promise and changes the published document of the public API.
- **`can.start` and the billing stage.** `blocked` has no word for it, so in a read-only workspace `can.start` may be true while the call answers `TENANT_READ_ONLY`.
- **Assistant.** A start by `versionId` gets no confirmation card, because names are looked up by template id or origin key. By template or origin it does.
- **Changed outside "Owns"**, for wiring: the contract, both language files, `docs/ARCHITECTURE.md` section 10, the assistant's `card.ts`, `locales/en.json` and `rules/checklists.ts`, `billing-stage/matrix.test.ts`, `isolation/world.ts`, `isolation-inputs/types.ts`, `origins.test.ts`. No frozen contract file.
- **Count baseline: not a plain `--write`.** `count.mjs --compare` first named 1,050 titles. 995 moved between `procedures.test.ts` and `procedures-2.test.ts`, which share out the procedures, and ran there. 12 of `cross-cutting.test.ts` hold a range of procedures in their title. The other **43, in 16 files,** are not in this run; this step changed none of these files, and the hand-over says such titles of `main` are named and not repaired. So I wrote the baseline from this run and put back the former entries of those 16 files: `--compare` still fails and names exactly these 43. A plain `--write` would have dropped them silently. **The hand-over speaks of 22 titles in 6 files; I count 43 in 16.** The 21 of the two `page-data` files look like cases that are now split by page; I did not trace the rest, nor run `main`'s own code.

Rule 14: nothing searched; the step is platform code only. No package was added.

Skipped: none. The independent review of this access rule is still owed ("Owed on Fable").

## The 43 titles of `main` that are not in this run

- apps/admin/src/views/shell.test.tsx > the sidebar of the admin app > offers Plans and Design to a role that holds tenants.read (the permission of plans.list and design.platformGet)
- apps/admin/src/views/shell.test.tsx > the sidebar of the admin app > does not offer Plans or Design to a role without tenants.read
- apps/admin/test/overview-refusals.test.tsx > the refusals of the Overview tab in en > deletion refused without a storage
- apps/admin/test/overview-refusals.test.tsx > the refusals of the Overview tab in en > deletion refused for another reason
- apps/admin/test/overview-refusals.test.tsx > the refusals of the Overview tab in ar-XB > deletion refused without a storage
- apps/admin/test/overview-refusals.test.tsx > the refusals of the Overview tab in ar-XB > deletion refused for another reason
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > keeps the previous page visible until the next page's data has loaded: staff-roles
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > keeps the previous page visible until the next page's data has loaded: staff-users
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > keeps the previous page visible until the next page's data has loaded: tenant
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > keeps the previous page visible until the next page's data has loaded: tenant-plan
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > keeps the previous page visible until the next page's data has loaded: tenant-billing
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > keeps the previous page visible until the next page's data has loaded: template
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > draws each page with its data on first paint, never empty
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > fetches no page data for a user who is sent to the sign-in page
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > shows the page's own error state when its data cannot be loaded
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > asks the API once for each query of a navigation
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > waits again for the data on a second visit
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > asks again when a tab is reopened after an error
- apps/admin/test/page-data.test.tsx > admin pages load their data before they show > sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > keeps the previous page visible until the next page's chunk and data have loaded
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > draws each settings page with its data on first paint, without a loading text
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > fetches no page data for a user the page refuses, and still shows NotFound
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > fetches no page data for a signed-out user, on the app host or for a locked workspace
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > shows the page's own error state when its data cannot be loaded
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > asks the API once for each query of a navigation
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > waits again for the data on a second visit
- apps/client/test/page-data-chunks.test.tsx > the settings pages that are their own chunks load chunk and data in their loaders > sends a cold start to the sign-in page when the page's data call answers UNAUTHENTICATED
- packages/api-contract-admin/test/contract.test.ts > staff contract > has the groups staff, staffRoles, staffUsers, tenants, templates, upgrades, tenantConfig, overrides, support, signin, audit, usage, limits, recordStorage, recordTypeMoves, totalsRollups, reporting, credits, jobs, connectorTypes, emailOps, tenantRestore, plans, billingPolicies, trials, fleet, alerts, isolation, design, assistantSwitch, lifecycle, rollouts, changeSets, experiments, finder, advertisingManagers and payments
- packages/blocks/test/board/definition.test.ts > board block definition > migrates a stored version 1 node by validating it
- packages/blocks/test/fields/org-unit.test.tsx > orgUnit in the field widgets > FieldValue shows the id, left to right, without a name lookup
- packages/blocks/test/fields/org-unit.test.tsx > orgUnit in the field widgets > FieldInput is a plain text input that stores the lower-case id
- packages/config/test/fair-use.test.ts > fairUseOf > names the nineteen keys of the design with their defaults
- packages/runtime/test/views.test.ts > expandView > turns a totals view into its records.totals query, without thenBy
- packages/server-admin/test/coverage.test.ts > support is held to its permissions > the procedures outside its permissions are the write side
- packages/server-admin/test/fleet/permissions.test.ts > fleet: the gate > names fleet.read on the four reads and alerts.manage on the two writes
- packages/server-admin/test/fleet/permissions.test.ts > fleet: the gate > a role with fleet.read only reads and is refused the two writes with 403 and no audit row
- packages/server/test/assistant/screens.test.ts > screen references > refuses a page variable and leaves the ids of tabs to the server
- packages/server/test/assistant/screens.test.ts > screen world > settings-rules.json: the catalogue agrees with every case but the five cross-checks
- packages/server/test/billing/webhooks.test.ts > an event whose work failed or is still running > a payment asks Stripe nothing while no clock runs, and clears nothing when more is open than was read
- packages/server/test/billing/webhooks.test.ts > an event whose work failed or is still running > an invoice that names no subscription changes no clock
- packages/server/test/isolation/portal.test.ts > B's rows of the portal tables never reach A > tenant portal: every member procedure of portalSettings and portalUsers as A, in registry order, answers nothing of B's portal rows
- packages/server/test/portal/quota.test.ts > limits.status and the ceilings of the portal > lists portal.users with the count and portal.links as not measured, each with its limit
- packages/server/test/signup/signup-code.test.ts > the network-address hash of signup_mark_trial > is the HMAC under AUTH_SECRET of the first forwarded address, never the address

## After the step: the 43 titles traced (30 December 2026, on the merge of main 44b7b2e62c)

None of the 43 silently does not run. Main renamed, split or replaced every one of them, no title is in main's own newer count baseline any more, and the successors named here are in it (it is written from whole runs):

- `page-data.test.tsx` (13) and `page-data-chunks.test.tsx` (8): one test over all pages became one test for each page; the same titles, followed by the page's name.
- `overview-refusals.test.tsx` (4): "deletion refused with CONFLICT { reason: … }", one for each reason.
- `shell.test.tsx` (2): the two titles now also name Billing policies and Trials.
- `contract.test.ts` of the staff contract, `fair-use.test.ts` (twenty-two keys), `coverage.test.ts` (and the automations), `fleet/permissions.test.ts` (2, three writes), `assistant/screens.test.ts` (six cross-checks), `portal/quota.test.ts`, `signup-code.test.ts` (the address our proxy wrote), `views.test.ts` (both groupings), `webhooks.test.ts` (2): the title changed with what is tested.
- `board/definition.test.ts`: replaced by "QU05.40: is version 2 and opens what version 1 stored, unchanged". `fields/org-unit.test.tsx` (2): replaced by "FieldValue says that units are switched off …" and "FieldInput is read-only …". `assistant/screens.test.ts`, page variable and tabs: now two tests.
- `isolation/portal.test.ts`: the member procedures are now one test for each portal table ("B's rows of tenant.portal_… are invisible to A through every portal procedure and the member reads").

## The owed whole verify, on the merge of main (60159e49f4, 30 December 2026)

- All 11 parts exit 0 on that one commit (3,812 test files, each once), with nothing beside it and no code changed in between; it includes the tests the review of S04 added. Not in one go: `Red run: test-4, run 1, exit 1`, then run 2 of that part exit 0.
- The red: `packages/market/test/hostile.test.ts > ten times the size > of members of no name costs a wanted at most 20 times`, "51.5 and 1038.0 microseconds: expected 20.143 to be less than or equal to 20". It is a time measurement of main's package `market`, which this track does not touch; neither test nor limit was changed. It can come back.
- Count baseline: compared first. Titles were lost by name and none in fact: 976 moved between `procedures.test.ts` and `procedures-2.test.ts` (their union loses none), 12 of `cross-cutting.test.ts` hold a range of procedures in the title, five titles name a changed count or list. Then written anew from this run; `--compare` is clean, the 43 old titles are out.
