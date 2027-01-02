STATUS: DONE

Package tests: exit 0

Run by the orchestrator on the final code (order 1263), autobuild/handoff/TWS1/packages-S10.txt:

```
pnpm test packages/server packages/server-admin packages/api-contract packages/api-contract-admin packages/runtime packages/builder apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools
on ea3f3c5c8beb4030d05dec19189dd0a31da16bc9 and the working tree, 2026-12-31, 19:12 to 20:20 UTC; erp_test built anew before
exit code: 0, seconds: 4053, code unchanged while it ran: yes
 Test Files  2237 passed | 38 skipped (2275)
      Tests  57304 passed | 81 skipped (57385)
```


Two items of "Done when" are not proven by me, as the orchestrator ordered: the whole browser suite (GitHub's three browser jobs count, order 1255) and the package tests of order 1263 (command below; the orchestrator runs them and adds the line). `minPassed` is still 269 for the same reason.

## Done when

1. **`pnpm test:e2e e2e/sites.spec.ts`, three times in a row, nothing else running.** Each exit 0, `1 passed`.

   | Run | The test | Playwright's total | Whole command |
   | --- | --- | --- | --- |
   | 1 | 46.7 s | 1.1 min | 88 s |
   | 2 | 47.7 s | 1.0 min | 82 s |
   | 3 | 47.1 s | 1.0 min | 78 s |

   They ran on the final code; after them only `docs/DECISIONS.md` and this report were written.
2. **The whole `pnpm test:e2e`: not run here.** GitHub's jobs `browser` (1) to (3) on the draft pull request have to show it. Until then there is no number passed. After that run `minPassed` in `tools/accept/suites.json` rises from 269 to 270; I did not change the file.
3. **`pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/db/test/sites-yes.test.ts`:** exit 0, `Test Files 38 passed (38)`, `Tests 674 passed (674)`.
4. **`node tools/checks/e2e-gate.mjs`:** exit 0. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`:** each exit 0.
5. **Servers:** none left running (looked at the process list at the end). PostgreSQL was running before and still is.

Also run:

- `pnpm test tools/dev packages/api-contract/test packages/server/test/tenant-payments packages/server/test/procedures/sites.test.ts`: `Test Files 36 passed (36)`, `Tests 1044 passed (1044)`.
- One larger run before that (77 files, with `isolation/payments.test.ts`, `procedures/site-domains.test.ts` and `custom-domains-safety.test.ts`) had one red: `sites/domains.test.ts` took `SITE_DOMAINS_PER_SITE` from the index, from which I had removed it. Its import now names the file; it is green in item 3. No other test was red in that run.

### Package tests, for the orchestrator

Changed: `packages/server`, `packages/api-contract` (a comment only), `tools`, `e2e`. With those that use them (`git grep -l`):

```
pnpm test packages/server packages/server-admin packages/api-contract packages/api-contract-admin packages/runtime packages/builder apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools
```

`packages/server` as a filter also matches `packages/server-admin`. I have not run this command.

## The browser test

`e2e/sites.spec.ts`, one test on `fjord`: create, a picture uploaded and scanned, version, private link with `noindex`, 404 before the yes, `approve` with `go_live`, the page in English and Swedish with menu, style, script, font and picture, `pause`, `resume`, feature off, no cookie. It is red for anything the browser refuses. The one thing let through is the browser's own question for `/favicon.ico`.

The reviewer's three questions were tried when the test was made ahead, **not again on today's code**: `script-src 'none'`, a `notFound` that answers 200, and a gate that shows a version without a yes. Each was red. After those tries the file had small edits that did not touch the assertions concerned.

## The combined diff: repaired

| Point | Repair | Case |
| --- | --- | --- |
| 1 an error never translated | `siteImages.add` answers `CONFLICT` `site_image_gone` when another call took the same picture away twice in a row; the contract's comment names it | `procedures/sites.test.ts` "taken away by another call ...". With the repair taken out: `[500, INTERNAL_SERVER_ERROR]` in place of 409 |
| 2 `isActiveSiteAddress` twice | the one of `sites/host.ts` is gone, with the comment in `seams.ts` that explained the difference | see below |
| 3 a local address computed twice | `previewUrl` uses `siteOrigin` | the two cases of `preview.test.ts`, unchanged |
| 4 `SiteSectionRef` | gone; loaders get `SiteSection` of `@erp/site` | typecheck |
| 5 "a yes that holds" three times | one text in `sites/holds.ts` for store and gate; the fast one in `pages.ts` is now `YES_HOLDS_IN_MAX` | `sites/holds.test.ts` (new), 9 cases that put both to the same rows. With `>=` for `>` in one: "withdrawn at the same moment" red |
| 6 the feature key as text | `sites/jobs.ts` uses `SITES_FEATURE` | none can show it |
| 7 exports nobody uses | out of the index: `SITES_FEATURE`, `ticketRoute`, `SITE_DOMAINS_PER_SITE`, `SiteAppDeps`. No longer exported: `ticketRoute`, `ownAddress` | typecheck, tests |
| 8 a name that says something else | `presentationOnly` is `onlyLookedAt`, its comment says in which mode; the code `site_presentation_only` stays | `order.test.ts`, unchanged |
| 11 comments | the long line in `custom-domains.ts`, the head of `sites/index.ts` | none |

From S08b's "For later": `siteEnv` names each second tenant database it takes out (by name, never the value), with 4 cases in `tools/dev/site-env.test.ts`, one through `foreignSecrets`; `register.test.ts` gives `apps/workspace` its two made-up hosts; the head of `register.ts` is true again.

**The moved cases of point 2, none dropped.** They are asked of `isActiveSiteAddress` of `tenant-payments/seams.ts`:

- From `sites/host.test.ts` to `tenant-payments/site-address.test.ts`: both kinds of name, upper case with a dot and a port, the name of a second site, each for another company too; another company's site; the company's own portal and workspace names and `t.host`; a free name nobody has under `SITES_DOMAIN`. Pending, unknown, empty and closed were there already, as is every kind of "off".
- `isolation/sites.test.ts` asks the same two questions of the payments' function.

**Assertions that are gone:** in `app.test.ts` and `app.type-cases.ts` the two that held `SiteSectionRef` equal to `SiteSection`. There is only one type now, so nothing is left to compare. The ten `@ts-expect-error` cases are still counted.

## Not repaired, for the report

- **9.** No page names an icon, so every first visit asks for `/favicon.ico` and gets a 404. The page is `packages/site` (TWS7).
- **10.** The UUID pattern stands in four files of `sites/`. `images.ts` takes lower case only, the others both, so one constant would change what is accepted. Left.
- **12 to 15** are under "For the chain session:".
- **S09's review, "For later":** no small thing in this step's files. No limit on `previewLink`, `feedback`, `rename`, `pause` and `resume` is a decision, not a repair; one hourly count for both purposes of a yes is what the brief of S09 says; the look at suspicious websites before the limit stays for TWS12.

## Deviations:

- The whole browser suite and the package tests were not run here (orchestrator's order).
- `e2e/db.ts` is not under "Owns": `removeSite` takes the website out again, because no procedure deletes one. The picture's bytes stay in `.tmp/objects`.
- `files.attachments` is switched on beside the two features of the websites: without it the upload of the picture answers 404. All three overrides are taken away afterwards, also after a failure.
- `e2e/README.md`, `packages/server/src/custom-domains.ts` (a comment) and `packages/api-contract/src/contract/sites.ts` (a comment) are changed too.
- Part of the step was made ahead by another agent; I read its code and ran it, and changed nothing in it.

Used: `apiSignIn`, `api`, `unique`, `setFeatureOverride`, `emptyPicture` of `e2e/`; `EXAMPLE_SITES` (the consultancy); `siteOrigin`, `processSiteGate`, `foreignSecrets`, `foreignDbUrls`, the fixtures of `packages/server/test/sites/support.ts`. No package was added, no file copied, no search for outside code: all of it is this product's own (rule 14).

Skipped: none. No screen belongs to this step (order 79).

## Plan changes needed:

- **S11a:** none.
- **S11b:** none found; its brief was read in part (to "Done when").
- **S12, item 8:** it names `isActiveSiteAddress` beside `isOwnSite`. Only the one of `packages/server/src/tenant-payments/seams.ts` is left, and that is what has to be tried with odd names. A "yes that holds" is in `sites/holds.ts` and `YES_HOLDS_IN_MAX` of `sites/pages.ts`.
- **S13a:** `minPassed` is 270 only once GitHub's run has shown it and the file was changed. The last recorded 2,331 s and this test's 47 s make 2,378 of 2,400 s, before main's newer tests are counted: "missed on time" is likely.
- **S13b:** where a document lists the refusals of `siteImages.add`, `site_image_gone` belongs in it. In the text about a loader the section is `SiteSection` of `@erp/site`.

S12, S13a and S13b were searched for the names this step changed, not read whole.

## For the chain session:

- **The browser suite's time.** The last recorded run: 2,331 s of 2,400 s for 266 tests. This test adds about 47 s, and up to 30 s more when the API already keeps the features of `fjord`. That leaves at most 22 s, before the time of main's three newer tests, which was not measured here. Nothing was raised, lowered or shortened.
- **Names other tracks may have written against:** `SiteSectionRef` is gone (TWS4 and whoever writes a loader: `SiteSection` of `@erp/site`); `isActiveSiteAddress` is no longer in `@erp/server/sites`; `ticketRoute` is no longer exported.
- **Test count:** `tools/test/count-baseline.json` has five names that no longer exist: four of `sites/host.test.ts` below "isOwnSite and isActiveSiteAddress" (two now below "isOwnSite", two moved as above) and "types: a loader gets the section ..." of `app.test.ts`. The next baseline takes them out.
- **`SiteRef` is written twice**, in `sites/host.ts` and in `sites/door/ticket.ts` (TWS18). The door may not be changed here: TWS18 takes ours, or a type case holds them equal.
- **No `site_*` reason has a text in a catalog**, `site_image_gone` included. No screen shows them yet: owed with the screens. `site_presentation_only` is TWS8's.
- **No route sets `goesOn` yet.** `GET /_s/ticket` still gives a ticket in the mode `pages`, where every sending is then 403: harmless, TWS8 should draw no form there.
- **Carried over from S08c, S08d and S09:** private links have no limit of their own; the look at suspicious websites comes before the limit (before TWS12 sets a real check); `sites.edit` and `sites.domains` answer without `sites.core`; `staffOnly` is not in `docs/HOWTO.md` nor in the settings part of `docs/ARCHITECTURE.md`; `preparePayment` may need a second connection of the tenant.
- **Independent review:** point 2 and the text of the yes in the gate (`serve.ts`) touch what is shown and where a payer is sent. The gate's condition is the same as before, now taken from `holds.ts`.
