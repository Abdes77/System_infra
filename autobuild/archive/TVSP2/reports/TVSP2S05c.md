STATUS: DONE

# TVSP2S05c · The tests that turn main's verify red on time limits, by cause (5 test files repaired)

Times "alone" are vitest's own per-test seconds of a run of the one file (`.tmp/tvsp2/s05c-file-<name>-before.json`, `…-after.json`; summaries `.tmp/tvsp2/s05c-alone-before.log`, `…-after.log`).

Repaired: packages/server/test/feed/memory.test.ts: each of the 1,000 polls asked the sign-in library twice who its one member is (nine platform statements, most of the processor time), and polling past the tenant's default limits wrote about 1,120 `over.*` usage rows onto one platform row -> the ten polls of a round share the library's answer, every round asks again, and the workspace has limits above what the file asks for, 4.79 s -> 1.06 s
Repaired: packages/server/test/request-path/request-path.test.ts: the same nine sign-in statements for each of about 215 procedures, called by one member whose session no refused call changes -> the library's answer is remembered, and asked again after every procedure marked `lockExempt`; the calls stay one after another, 2.28 s -> 0.43 s
Repaired: packages/server/test/ai-eval/builder.test.ts: each read or write of a draft checked the CRM template's whole document again, several times a request, though a published template version never changes -> such a document is checked once per process (`keepParsed`, product source, see below), and the file remembers the sign-in answers of its members, 2.44 s -> 1.10 s
Repaired: packages/server/test/online/0301_record_links.test.ts: `loadSteps()` loaded all ten step files, each with its own copy of the packages, to use one (1.2 s of the case) -> `loadSteps(dir)` on a directory that holds only a link to this step's real file, 1.34 s -> 0.36 s
Repaired: apps/client/test/page-data-settings.test.tsx: real waiting for the router's delays (about 1.5 s in each of the four pending-view cases, 0.8 s in the second-visit case) -> vitest's fake `setTimeout` and `Date` from the navigation on, and `pause` lets the same times pass, 1.61 s -> 0.06 s

Assertions: none reworded, none removed; every title kept (`step-files.mjs`, both modes).

## What each repair keeps, for the reviewer

- `packages/server/test/request-path/remembered-sign-in.ts` (new helper) wraps `getSession` and `listMembers` of a sign-in instance of its own (`createAuth({})`). The first call of a question (same endpoint, headers and query) goes to the real library and database; the same question then gets the same answer until `forget()`. Host, front door, session checks, rate buckets, tenant state, feature and handler still run for every request.
- What this gives up: most of the 1,000 polls, and most of the 402 calls, no longer repeat the library's own session and member reads. In `memory.test.ts` they still happen in each of the 100 rounds, inside the counted window, and `untilMemory` before the loop uses the ordinary app and needs a poll that costs 0 tenant statements. The counters wrap `getTenantDb` and `tenantPool` as before. All 1,000 polls still go through `createApp`, but no longer each with its own session read, which is less than the brief's "each through the whole request path"; I found no other repair in test code that was enough (see the measurements).
- `request-path.test.ts`: every procedure is still called in the contract's order and judged under its name.
- `keepParsed`: `parseConfigDoc` answers the same object it answered before (a document of the current format was always returned as it is). A document that fails is checked and throws each time. Only `layerOf`, which already keeps these documents for the life of the process, names documents. To look for a caller that writes to one, I deep-froze them for one run of 136 files (`.tmp/tvsp2/s05c-freeze.log`): 2,515 of 2,516 tests passed, and the one failure is the new unit test that writes to its document on purpose. That run did not cover the whole suite.
- `0301_record_links.test.ts` no longer proves that all ten step files load together; `packages/db/test/migrate/online.test.ts` "loads the step files of packages/db/online in order" does.
- `page-data-settings.test.tsx`: React's "not wrapped in act" warnings, which main's version prints in the four pending-view cases, now appear in the second-visit case instead (`vi.waitFor` moves the fake clock itself, outside `act`). They fail nothing.
- Item 3's next case (`CONFLICT`) needs nothing of its own: it failed only because the timed-out case was still writing the shared draft. It passed in every run of the whole file here.

## Under load

Before (unchanged code, `.tmp/tvsp2/s05c-ul-before.log`):
under-load: packages/server/test/feed/memory.test.ts "1000 polls with nothing new cost 0 tenant statements": 3/3 passed, max 15909 ms, median 14665 ms
under-load: packages/server/test/request-path/request-path.test.ts "a locked tenant answers 402 on every procedure except those marked lockExempt": 1/3 passed, max 5023 ms, median 5016 ms
under-load: packages/server/test/ai-eval/builder.test.ts "plays every step of every script, so no case passes on a part of what it shows": 0/3 passed, max 5048 ms, median 5017 ms
under-load: packages/server/test/procedures/builder.test.ts "answers 404 without the feature builder and 403 without the grant customize": 5/5 passed, max 1379 ms, median 1293 ms
under-load: packages/server/test/online/0301_record_links.test.ts "runs as the step file `pnpm db:online` loads, from the published configuration": 5/5 passed, max 3928 ms, median 2929 ms
under-load: apps/client/test/page-data-settings.test.tsx "shows the device page's loading text as pending view only after the router's pending delay": 5/5 passed, max 4687 ms, median 4520 ms

First attempts, not enough (`.tmp/tvsp2/s05c-ul-1.log`): 402 case with three calls at a time 3/4, max 5013 ms; polls with only the limits raised 2/4, max 18006 ms; builder with only `keepParsed` 4/4, max 4550 ms.

After (`.tmp/tvsp2/s05c-ul-2.log`, `.tmp/tvsp2/s05c-ul-3.log`):
under-load: packages/server/test/feed/memory.test.ts "1000 polls with nothing new cost 0 tenant statements": 5/5 passed, max 7083 ms, median 3522 ms
under-load: packages/server/test/request-path/request-path.test.ts "a locked tenant answers 402 on every procedure except those marked lockExempt": 5/5 passed, max 2507 ms, median 1518 ms
under-load: packages/server/test/ai-eval/builder.test.ts "plays every step of every script, so no case passes on a part of what it shows": 20/20 passed, max 3610 ms, median 2936 ms
under-load: packages/server/test/online/0301_record_links.test.ts "runs as the step file `pnpm db:online` loads, from the published configuration": 5/5 passed, max 2189 ms, median 1146 ms
under-load: packages/server/test/online/0301_record_links.test.ts "gives every tenant exactly the link rows of its values, nothing of one in the other": 5/5 passed, max 2493 ms, median 1706 ms
under-load: apps/client/test/page-data-settings.test.tsx "shows the device page's loading text as pending view only after the router's pending delay": 5/5 passed, max 3075 ms, median 2571 ms
under-load: apps/client/test/page-data-settings.test.tsx "keeps the previous page visible until the next page's data has loaded": 5/5 passed, max 2898 ms, median 2502 ms

In the full run beside the suite (TVSP2S05b's verify -> this one): polls 8.04 -> 2.63 s, 402 case 2.72 -> 0.68 s, builder scripts 3.32 -> 1.08 s, record links step file 1.55 -> 0.39 s, device pending view 1.60 -> 0.07 s.

The page-data case is still 3.1 s at worst when it runs by itself in a fresh process: what is left is the first load of the app's modules, which the first case of the file pays. In the whole file it takes 0.06 s.

Not repaired: packages/server/test/procedures/builder.test.ts: slowest case 1.38 s at worst in five runs under load (0.42 s alone), under 3.0 s
Not repaired: packages/server/test/isolation/print.test.ts: "T10A case 8" is main's repair (1ec1f01b) and took 0.47 s alone; the file's slowest case took 0.93 s in TVSP2S05b's verify and 0.85 s in the full run below
Not repaired: packages/server/test/connectors/leak.test.ts: TVSP2S05e's; slowest case 0.96 s in the full run below
Item 6: nothing more. TVSP2S05b's `Failed:` lines give no test to this step, and its `Limits:` names only `sql-isolation.test.ts` (TVSP2S05d) within 20 % of a limit.

## Full run

Verify: exit 0 in 1088.6 s | log .tmp/tvsp2/s05c-verify-1.log | report .tmp/tvsp2/s05c-verify-1.json

The first and only full run: 1,498 files passed and 26 skipped of 1,524; 57,579 tests passed, 48 skipped, none failed. TVSP2S05b's was 1,309.7 s, but cold (every typecheck task forced); here typecheck came from turbo's cache, so the two times do not compare directly. `count.mjs --compare`: no test lost, 4 added (`packages/config/test/format/keep-parsed.test.ts`).

Changed product files: packages/config/src/format/document.ts, packages/config/src/server/tenant-store.ts
Changed sensitive files: packages/config/src/format/document.ts, packages/config/src/server/tenant-store.ts, packages/server/test/request-path/request-path.test.ts, packages/server/test/request-path/remembered-sign-in.ts

For the chain session: (1) The cause under both request tests is in guarded source: `authenticate` of `packages/server/src/middleware/session.ts` asks the library for the session and then for the membership, and the second question reads session and user again: nine platform statements per request (2 `auth_session_by_token`, 4 `auth_user_get`, 2 `auth_member_list`, 1 `auth_member_by_user`). 1,000 polls take 4.8 s with it and 1.1 s when ten share the answers, so every signed-in request, and every poll of an open tab, pays several milliseconds. A repair there needs its own step and review. (2) `loadSteps` of `packages/db/src/online.ts` (guarded) costs 1.2 s per call. `0300_record_versions`, `1415_money_default_entity`, `search`, `part-14` and `config-conversion` under `packages/server/test` and `tools/config/test/online.test.ts` call it too; none is near its limit. (3) `tools/autobuild/coord.test.ts` and `sql-isolation.test.ts` passed in this full run. (4) No CI change is proposed.

## Done when

- `report-lines.mjs`, `step-files.mjs` and `verify-line.mjs`: see "Checks" below.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Each of the first three tests with `--runs 5` or more: 5/5, 5/5 and 20/20, above. The 20 runs of the first two are left to the gate.
- `docs/DECISIONS.md` ends with five `- TVSP2S05c:` lines.
- `sensitive-k.mjs --step TVSP2S05c`: `sensitive-k ok`; K1 0 leaks (2,510 cases, 96 of 96 tables, 225 of 225 procedures, 49 of 49 jobs), K2 100 % (13,003 of 13,003).
- `guards.mjs`, `loosening.mjs`, `scripts.mjs`: exit 0.

## Checks

- `report TVSP2S05c ok: 10 files changed by the step, 2 product, 4 sensitive`
- `verify-line TVSP2S05c ok: Verify: exit 0 in 1088.6 s | log .tmp/tvsp2/s05c-verify-1.log | report .tmp/tvsp2/s05c-verify-1.json`
- `step-files ok: 9 files, 114 tests (0 skipped) in 28.7 s, ordinary mode`
- `step-files ok: 9 files, 114 tests (0 skipped) in 30.1 s, split mode`
- `clean-db: erp_test rebuilt in 2.9 s; tenants 0, 24.7 MB` (ran last)

Deviations:
- The sign-in answers are remembered in three files. The brief allows it for the 402 case ("work repeated per call that no call changes"); for the polls it is my choice, for the reason above.
- The cause of the builder case was repaired in product source outside the protected list, with a unit test.
- Item 2's calls stay one after another: three at a time was measured and was not enough.

Skipped: none.

Rule 14 search: not applicable (no generic piece written; vitest's own fake timers used).

UI deferred: none.
