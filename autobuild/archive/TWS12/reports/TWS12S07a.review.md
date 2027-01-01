STATUS: PASS

Joined: reviewed on the second machine, claude/final-build-tws12-b cdcee9003d736e2390f0085fda1410842628ee37, session https://claude.ai/code/session_01LiNex2KWn21AjFsBhrmuy6; taken in on 78e6e8878a21d0399583ed84b89795342d73e9ab

# TWS12S07a · independent review of "Report this site": the public way in

Reviewed `git diff 4d94fcfd..HEAD` (HEAD 212b55cb) without having seen the work. Four findings, three
repaired in code with a case each, one in a test; nothing that blocks is left.

## Findings and repairs

1. **MUST, repaired: a flood told a new or paused website from none.** The two routes named
   `limit: 60 a minute`, which `aroundSite` counts before the handler asks which site answers. From the
   61st request of a minute a new or paused site answered `429` with `Retry-After`, a stopped or unknown
   host the plain 404: the answer told that a site that is not online exists at the name. Seen in a run
   (`GET 30: expected [429, '429', …] to deeply equal [404, '404', …]`).
   Repair (`packages/server/src/sites/report.ts`): the routes name no `limit`; `reportRoutes` holds one
   counter for each route, with the same key and numbers, and the handlers count only after the site
   answered. Case: `report.test.ts`, "a flood of requests does not tell a site that is not online from
   none" (62 rounds of GET, GET with a version and POST at a paused site are byte for byte and header for
   header the answer of an unknown host; a live site still gets 429 at the 61st GET and the 61st POST).
2. **MUST, repaired: a body that never ends told the same.** `sendReport` asked the door first, which
   waits up to ten seconds for the body, and the site afterwards. A sending with a hanging body was
   answered at once by an unknown or stopped host and after the whole wait by a new or paused one; it
   also let anybody hold a request and make the door count for a site that answers nothing. Seen in a
   run (1,516 ms with `bodyMs` 1,500 where the unknown host answers in a few).
   Repair (`report.ts`): the site is asked before the door as well as after it (the second asking
   stays, for the door may have waited and the site may have been stopped meanwhile). A database that
   is away at the first asking goes on as before, so the 503 page still keeps the words. Case: "a body
   that never ends is not waited for where no site answers" (404 in under a second without a version
   with a link; with one the door waits its time and refuses with 400).
3. **LOW, repaired: the version in the form's address was not encoded.** `reportAddress` wrote
   `&version=` as it was asked. On the page shown while the site cannot be read (503), where nothing has
   checked it, a made-up `version` could add fields and a fragment to the address the form is sent to.
   It was attribute text only, never markup, and always an address of the same page.
   Repair (`report-page.tsx`): encoded like the language. Case: "a version that is none adds no field to
   the address a page sends to".
4. **LOW, test repaired: the case of the eleventh report failed when the file ran a few times in an
   hour.** It used the fixed address `203.0.113.9`, which the door counts over all sites for an hour;
   the third run of the file within the hour was red at the loop of ten. The case now takes a fresh
   address each run (`newIp()`, as every other case does); its assertions are unchanged.

Each repair has its line at the end of `docs/DECISIONS.md` (`- TWS12S07a: (review) …`), one added line in
`docs/ARCHITECTURE.md` section 10 and one added row in `docs/THREAT_MODEL.md`.

## What stays open, and why

- `new_sender` is asked before the row is stored: when storing fails after the counter answered, the
  next try of that address is stored as known. It can only lower the count, nobody can cause it for
  another address, and the counter and the table lie in the same database, so the gap is small. The
  builder's report names it; S07b, which builds the alarm on it, should know it.
- A version that waits for staff and still has an open private link answers `/_s/report?version=`,
  though the link itself opens nothing (`openPreview` asks `not WAITS_FOR_STAFF`, `subjectOf` does
  not). The page shows the version's name and colours to somebody who already had the link. Left as it
  is: such a version is exactly what somebody may want to report, and the brief's condition names the
  link alone.
- Who has twenty addresses can use up the 200 stored reports of a website for an hour, and honest
  reports get "too many" meanwhile. That is the brief's own cap; `docs/THREAT_MODEL.md` says so. Whether
  staff should be told when a site reaches it is a question for S07b.
- A report from a public page names the live version at the time of opening the form, not the version
  of the page the visitor saw before (the link carries none). Named by the builder; no harm found.

## Attacks tried that found nothing

- Another site's or tenant's report: tenant and site come from the host, the ticket is signed for
  them, version and page are looked up in the site, the function refuses a pair without a name. A
  ticket or place of another site, a draft at the public form, a live version's ticket under
  `version=` of a draft: the plain 404 (read and run).
- Whether a site or a version exists, by status, bytes and headers: every refusal is the plain 404 of
  an unknown address; the answer of the door comes only after the site answered.
- The token of a private link: it is in no link, form, row or log of the runs; the way back is left
  out behind a private link; a `Referer` is read for its path alone and only to find a page key.
- The body: the copy is read only for a form of the same host, within the door's limits of bytes and
  time, and cancelled otherwise; 100 kB and a hanging body hold no more than the door itself holds.
- Words of another website on our page, markup, direction overrides, control characters, the hash of
  the style in the policy, a made-up language or reason, JSON answers with and without `x-door`.
- Repeats and lost answers: one command is one row, pressed twice, pressed too quickly, after a lost
  answer of the table, and for eight calls at once.
- The function: `security definer` with `pg_catalog, platform, pg_temp`, every name qualified, execute
  for `erp_client` and `erp_admin` only, no privilege of `erp_client` on the table.
- Every state at 360 px in Arabic and English, looked at in screenshots of a run: nothing cut off or
  overlapping, right to left throughout, host and e-mail address left to right. The Swedish and Arabic
  texts read naturally and say the same as the English ones.

## Frozen contract files changed by the step

- `docs/contracts/tenancy.md`: one added row in section 3, the function `site_report_put`. Its words
  match migration 4565 and the tests (true when new, false and nothing written for a stored command,
  `SITE_NOT_FOUND`, nothing given back to `erp_client`). No other clause moved. Its sha256
  `b987f86cb194f481a7e4f4ab56d0216906b0902eab6abd1840d6ce212e3e9bf5` is the one in
  `tools/contract-frozen.json` and in the CONTRACT line of `docs/DECISIONS.md`. The review did not
  change the file, so nothing was recorded anew.

No file is copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Files changed by the review

- `packages/server/src/sites/report.ts`, `packages/server/src/sites/report-page.tsx`
- `packages/server/test/sites/report.test.ts` (three new cases, one fresh address)
- `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/DECISIONS.md` (added lines only)

## Commands run

- `pnpm test packages/server/test/sites/report.test.ts` before any change: 37 passed. With the two new
  cases and the old code: both red, as quoted above. After the repairs: 40 passed.
- `bash autobuild/handoff/TWS12/side.sh` over `packages/db/test/` `site-reports.test.ts` `security`
  `contract`, `packages/server/test/isolation/` `client-functions` `platform-api` `definer-temp-types`
  `jobs` `sites`, `packages/server/test/sites`, `procedures/sites.test.ts`, `email/union.test.ts`,
  `packages/site/test`, `packages/server-admin/test/` `restore/outside.test.ts` `export-delete` `sites`
  `fleet` `coverage.test.ts` `gate/gate.test.ts` `overrides/no-record-data.test.ts` `tenant-access`
  `staff-roles/matrix.test.ts` `lifecycle/alert-rules.test.ts`, `packages/api-contract-admin/test`:
  `Test Files 147 passed (147)`, `Tests 6385 passed (6385)`, typecheck exit 0, check exit 0, lint exit 1
  for the layout of one statement of mine. After `biome format` of that file:
  `pnpm test` of `report.test.ts`, `order.test.ts`, `door/rules.test.ts`: 3 files, 77 passed.
- `pnpm test tools/kpi/test/site-report-page.test.ts`, alone: 3 passed (and once more as a temporary
  copy that took the screenshots; the copy is removed).
- `pnpm test:e2e e2e/sites.spec.ts`: 1 passed.
- On the final code: `node tools/verify.mjs --only lint` exit 0, `--only typecheck` exit 0, `--only check`
  exit 0.

## Only read

`packages/db/test/site-reports.test.ts`, the isolation inputs and `world.ts`, `door/drivers.ts`,
`order.test.ts`, `preview-pages.test.ts`, `e2e/sites.spec.ts`, `packages/server-admin` (delete, restore),
the door (`index.ts`, `request.ts`, `rules.ts`, `sender.ts`, `table.ts`, `counters.ts` head), `serve.ts`,
`preview.ts`, `pages.ts` (`makePage`, `mayBeShown`), the three catalogs, the builder's report.
