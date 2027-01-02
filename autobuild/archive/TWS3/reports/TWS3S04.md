STATUS: DONE

Every process now knows who the visitor of a website's request is, or why there is none (`packages/server/src/sites/consent/visitors.ts`), whether the law wants a visitor asked here (`consent/here.ts`), and what of a visit still holds under the lock of the visitor's row. Nobody has a visitor yet: S05 makes them. One name differs from the brief: the setting's key is `visits.own_domains_direct` (Deviations 1).

## Done when

1. **The step's tests.** `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/settings-module packages/server/test/assistant/setting-card.test.ts packages/server/test/procedures/settings-module.test.ts packages/server-admin/test/settings-presets`: exit 0, `Test Files 50 passed (50)`, `Tests 866 passed (866)`. The named cases:
   - a token of site 1 at site 2 of the same tenant, and at another tenant's site with the very same id, asked fresh and from memory: reader.test.ts "a visitor counts only at the site that made him or her"; isolation/sites.test.ts, the last describe;
   - a row deleted while it is remembered, and the 60 s to the millisecond: reader.test.ts "what is remembered";
   - the database away, also while a row is remembered: reader.test.ts "a database that is away". The reading is made to fail by a wrapper of `getTenantDb`; no PostgreSQL was stopped;
   - each basis with a free country, one that asks, none, a proxy header, and the signal; a visitor who was not asked on an own domain with the setting off and on: reader.test.ts "the signal and the place";
   - the setting off, on, unreadable at each of its three readings, and each proxy header on both kinds of host: here.test.ts;
   - the lock, both ways round: under-lock.test.ts.
2. **Broken on purpose**, and put back each time. In `visitors.ts`: no `for share`; no site in the question; the kept key without the tenant; without the site; `standingOf` from memory; the 60 s counted from the answer; `gone` not forgetting the kept row; the place not asked for `not_asked`. In `here.ts`: the setting ignored; a host that only ends like `SITES_DOMAIN`. Each of the ten turned at least one case red.
3. **The same seams in the four processes, with `visitor` in each**: register.test.ts, part of the run above. It starts each process, compares the keys, and wants no `answer:` and no `folded:` in any.
4. `pnpm settings:docs` ran; docs/SETTINGS.md has one line more. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.

Also run: `pnpm test packages/i18n packages/settings-registry apps/site tools/test packages/server/test/request-path packages/server/test/jobs`: 41 files, 671 tests passed.

Not run: `pnpm verify` as a whole and the list under "After the review", which the brief leaves to the orchestrator; the browser suites. This step has no screen of its own: the setting appears on the staff page `/setting-presets`, which draws it from its declaration. That page was not opened.

## `sealed` and its callers

`sealed` is called by `visitorNow` alone, and in product code `visitorNow` is called by `recordSiteOutcome` alone, which no product code calls yet. What changed: a trace with a visitor and `unknown` keeps its whole landing address. A trace without a visitor is cut as before, and `denied` as before. `visitorOf` is called in `pages.ts`, and only when a version picker is set (TWS6), so today no page view asks for a visitor.

## Used:

- `ttlCache` with its `max`, `keyedList`, `cutLanding`, `doorKeys` and `mac`, `countryOf`, `asksIn`, `sitesDomain`, `VISITOR_COOKIE` of `@erp/site`.
- Reading the cookie: `parse` of `hono/utils/cookie`, installed already.
- Reading the setting: the function of the gate for `unpaid.website`, made general (Deviations 2), not a second copy.
- In tests: `putPreset`, `assignPreset`, `insertRaw` of test/settings-module/rows.ts, and the helpers of test/sites.
- Nothing was searched outside: no other generic piece turned up.

## Deviations:

1. **The key is `visits.own_domains_direct`**, not `visits.ownDomainsDirect`: `defineSetting` refuses capital letters in a key. In code it is `ownDomainsDirect`, its texts are `admin:siteVisits.ownDomainsDirect` and `…Help`.
2. **`serve.ts` is outside "Owns"**: `readUnpaidWebsite(tenantId, planKey)` became the exported `readStaffChoice(setting, tenantId, planKey)`. What it does for `unpaid.website` is the same; unpaid.test.ts passes unchanged.
3. **`standingOf` asks the database every time**; only `readVisitor` uses the 60 s memory. "Gone at once" cannot be had otherwise. A found row refreshes the memory, a missing one ends it.
4. A signal beside a cookie whose row is gone is `gone`, not `none`: there is no basis to weigh, and the cookie has to end.
5. Two more test files: test/sites/consent/support.ts (helpers) and under-lock.test.ts, because `commitChange` takes no wrapped database and reader.test.ts wraps it.
6. `tokenHash` is exported from `visitors.ts`: S05 must store exactly what the reader looks for.
7. The landing address of a visitor without advertising is cut on reading too, whatever the row holds.

## Skipped:

None new. Whether the hosting network overwrites a country header a visitor sends stays `docs/HUMAN_TODO.md` 12.TWS3-2.

## For the chain session:

- **`docs/HUMAN_TODO.md` 12.TWS3-2, `autobuild/SPEC.md` Q45.314 and `autobuild/PLAN_REVIEW.md` P10 write `visits.ownDomainsDirect`**; the key is `visits.own_domains_direct`. The line of HUMAN_TODO is the one a person will follow; I did not change it, because no brief names it.
- S05: store `tokenHash(token)` of `consent/visitors.ts`. `visitorToken` throws without `SITES_SIGNING_KEY`; there is no ticket then either.
- S05 and S09: `given.ts` and `folded.ts` have the list and its keys (`answerKeys`, `foldedKeys`), not yet a function that runs it: that comes with its first caller. S09's brief names `folded.ts` only under "Read".
- S07 and S16: each beacon costs one short read by `standingOf` before `insertBeacon`, by the unique index of the token.
- `autobuild/state.json` was changed before this step began and was not touched.
