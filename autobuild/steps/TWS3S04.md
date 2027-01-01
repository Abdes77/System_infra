# TWS3S04 · Who the visitor is

## Outcome

The product knows the visitor of a request to a website, or why there is none, and writes down of a visit only what still holds. Nobody has a visitor yet: the answers of S05 make them.

## Read

- autobuild/SPEC.md: "Contracts of this track" (`laws.ts` to `visitors.ts`, Locks, Lists), Q45.303, Q45.307, Q45.313, Q45.314 with the paragraph on proxies
- packages/server/src/sites/ visitor.ts, register.ts, testing.ts, host.ts (`sitesDomain`), settings.ts, keyed.ts, serve.ts from `readUnpaidWebsite` on (how a staff-only setting is read for a website without its database), outcomes.ts (`recordSiteOutcome`), index.ts
- packages/server/src/sites/door/keys.ts and packages/server/test/sites/door/review-order41.test.ts near line 75 (it counts how many keys a sending derives)
- packages/server/test/sites/ visitor.test.ts, register.test.ts, unpaid.test.ts, seams-support.ts; the tests of module settings: packages/server/test/assistant/setting-card.test.ts line 158, packages/server/test/procedures/settings-module.test.ts, packages/server-admin/test/settings-presets/setting-presets.test.ts
- docs/HOWTO.md, "Declare a module setting"; the report of TWS3S01

## Owns

- packages/server/src/sites/consent/ visitors.ts, here.ts (new)
- packages/server/src/sites/visitor.ts (`sealed` alone), register.ts (`setVisitorReader`, `setVisitorNow`; the keys of the lists `onConsent` and `onVisitsFolded` in `siteSeamKeys`, whose files are made here as empty lists: consent/given.ts, visits/folded.ts), settings.ts (one setting) with its texts in packages/i18n/locales/en.json (`admin:siteVisits`), docs/SETTINGS.md (`pnpm settings:docs`), door/keys.ts (one member), index.ts
- packages/server/test/sites/consent/ reader.test.ts, here.test.ts (new); register.test.ts (its exact lists), visitor.test.ts (item 3), the three tests of module settings where they pin the module `sites`; packages/server/test/isolation/sites.test.ts (added cases); docs/DECISIONS.md (end)

## Interfaces

1. **`standingOf`** as in "Contracts". The cookie's form (43 characters base64url) before anything is asked; SHA-256; the row by tenant, site and hash; a found one kept 60 s under tenant, site and hash, at most 10,000, a missing one never. `gone` is read from the database at once: before it is said, a remembered row is not believed. A database that is away rejects with its own error. A refusal signal: `none`, unless the row's basis is `yes_over_signal`; a remembered row carries its basis. The landing address of a visitor is that of the newest visit that has one, else the row's.
2. **`asksHere(request, site)`** is the only place that puts laws, country and setting together. An own domain is a host that does not lie below `sitesDomain()`; the setting `sites`/`visits.ownDomainsDirect` (`f.boolean`, off, `scopes: ['preset']`, `staffOnly: true`) is read from platform data only and kept 20 s, and only when it can change the answer. If it cannot be read: asks.
3. **`visitorUnderLock`** locks the row `for share` and answers the stricter of trace and row: gone → nothing and `denied`; no advertising → landing cut, `denied`; advertising on a yes (`yes`, `yes_over_signal`) → as given; advertising on `not_asked` → landing as given, `unknown`. `sealed` therefore keeps the whole landing of a trace that has a visitor and is `granted` **or `unknown`**, and cuts every other; its comment says why. `fakeVisitors` stays as it is.
4. **`visitorToken(site, command)`**: HMAC-SHA256 over tenant, site and command under a key of its own, `visitor()` in `DoorKeys`, a function like `address`, so that a sending derives no key more than before.
5. `siteSeamKeys()` also gives `answer:<key>` and `folded:<key>`. None is there yet, and `register.test.ts` says so for every process.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/settings-module packages/server/test/assistant/setting-card.test.ts packages/server/test/procedures/settings-module.test.ts packages/server-admin/test/settings-presets` passes. Among the cases: a token of site 1 at site 2 of the same tenant, and at a site of another tenant with the very same site id; a row deleted while it is remembered (`gone` at once in `standingOf`, 60 s in `readVisitor` at most); the database away; a visitor who was not asked, seen from each kind of place; the signal beside each basis; an own domain with the setting off, on, unreadable; each proxy header.
- The four processes have the same seams, with `visitor` in each.
- `pnpm settings:docs` ran; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- "not asked here" is told as `unknown` to whoever writes an outcome, never as `granted`; such a visitor's landing address stays whole, because nobody refused.
- whether a company's own domains reach us directly is a staff setting, off: a wrong "yes" there would leave people in the EU unasked.

## For the reviewer

You did not see the work and try to break it. Make one site's or company's visitor count at another. Be unasked from Sweden by any header, host or setting. Follow `sealed` to every caller and say what changed for each. Does an error of the database ever look like "gone"?

## Out of scope

The routes and the answers (S05), beacons (S07).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S04: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S03 TWS3S04 TWS3S05`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/i18n packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
