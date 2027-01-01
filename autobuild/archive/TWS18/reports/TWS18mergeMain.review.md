# TWS18, merge of main: independent review

Reviewed by: Opus 5.6 (claude-opus-5-6), high

Reviewed: 60c814426 (the track 66d77965a with main 25691b4a5) and 1e87863c1 (main 0f415bde3 on top). The reviewer had not
seen the work before and changed no file but this one.

**Verdict: approved. No MUST, no SHOULD, five NOTEs.**

**Frozen contract `docs/contracts/tenancy.md`: the change is approved.** The two sides are joined without a loss, and the new
words of clause 1.7 are true against the catalog. No right changes.

## 1. Tenant isolation and permissions

- **Rights.** Against main the merge adds only the migrations 4578 and 4579; both are the track's, byte for byte. Nothing in
  them names an object of main. Main's migrations are main's, byte for byte. So no role gets or loses a right against either parent,
  except the new ones on the door's own objects.
- **Who may execute.** Read from the catalogs of `erp_dev` and `erp_test`, over every role that is no superuser: `door_count`,
  `door_count_all`, `door_use` and `door_clean` can be executed by `erp_client` and by the owner `erp_migrator`, by nobody else
  (not `public`, `erp_admin` or `erp_dispatch`). `platform.door_marks` has no grant to any role but its owner. No migration
  grants on all functions or all tables of these schemas, so a later file does not give the right back.
- **The functions** are `security definer` with `pg_temp` last, take no tenant id and never answer a key.
- **Test inputs.** `client-role.extras.json` has main's list and four lines more. `isolation-inputs/platform-api.ts` and
  `client-functions.test.ts` lost no line of either side. `whole.ts` is main's, unchanged: `door_marks` has none of the
  three columns it looks for, no exemption was added, and that is right, since the table names no tenant.
- **`answerWithin` against `withinLimit`**, read line by line:

| | Main | Now |
| --- | --- | --- |
| limit | 5 s, the wait for a connection included | the same (`TOUCH_LIMIT_MS`) |
| cancel | rejects first, then cancels the query, or withdraws the wait | the same |
| connection | back only when cancel and query have both settled | the same; `released` tells the caller when |
| late grant after the limit | given back, nothing sent | the same |
| timeout error | `Error`, "the database did not answer within n ms" | `PlatformTimeout` (an `Error`), same message, code `PLATFORM_TIMEOUT` |
| other errors | as the driver gives them | through `toPlatformError`: only a P0001 with a known code changes; `database_touch` raises none |
| pool | the one of 4 connections per URL | the same one, with main's `JSON_TYPES` |
| answer | nothing | nothing (`database_touch` drops the rows) |

  The only caller of `database_touch` is `packages/db/src/touch.ts`. Its own timer of 5 s starts first, so its log line keeps
  the code `TIMEOUT`. The callers of `pingDb` (the health answers) treat every error alike, and `isDbUnavailable` says no to both. `withinLimit` is the track's, unchanged.

## 2. `docs/contracts/tenancy.md`

- A merge of the three versions made again (`git merge-file`, base ff1486ad0) differs from the file in one line, clause 1.7. With
  the new words taken out of it the file has the hash 5c2c6d69..., the one the merge line in `docs/DECISIONS.md` names.
- Split into sentences: main lacks only the old sentence of 1.7. The other sentences of the track that are gone are ones main
  itself had changed since the base.
- The new words are true: by the catalog `erp_admin` lacks nine functions of `platform_api`, the four `door_*` and five
  `ads_manager_*`, and `erp_client` has all nine. "The four `door_*` of §3 among them" says that there are others.
- The record line quotes the words before and after, the clause and the reason exactly, and its hash is that of the file and
  of `tools/contract-frozen.json`. The merge line names the right two parents.
- `node tools/checks/frozen.mjs --reviewed` asked only for this report; every merge line is held by a commit.

## 3. Nothing lost

All files changed since ff1486ad0 were compared by script: 227 by the track, 8,764 by main, 67 by both.
- Changed by one side only: equal to that side, but for the three named repairs (`door-marks.test.ts`, `ticket.ts`,
  `docs/RUNBOOK.md`, where main's text is whole and one section is added).
- Changed by both: every added line of both sides is there, except the replaced code of `platform-api.ts`, clause 1.7, a comma
  in `packages/server/package.json`, the hash of the manifest, the sentence of `docs/BUILD_REPORT.md` about the runbook, and
  in `autobuild/kpi.json` the track's older details of K1 and K4 (main's newer readings stand; KWS9 is whole).
- `cron.ts`: the job is added, `fxFetchJob` stays last. `vitest.config.ts`: two of the track's measuring files run alone, nothing
  is excluded. `pins.mjs` and `pnpm-workspace.yaml`: five packages added. The root `package.json` is main's.
- No test, check, limit or exemption was weakened or removed. No conflict marker is left.

## 4. `packages/db/test/door-marks.test.ts`

It still proves what it proved. The case is unchanged but for the holder's connection, which now comes from the hook: 12
calls against 4 connections, each a `PlatformTimeout` of 300 ms, all ended under 2 s, each `released` awaited, no query left
running while the lock is held, 8 calls answered, and nothing counted of what was cancelled. The limit of 5 s is unchanged. The
hook uses a key of its own and waits for a state (four calls held by a lock), not for a time.

## 5. `ticket.ts`, `countDoor`, `WindowRule`

`packages/server/src/sites/door/**` is identical to the track's parent, so both are unchanged. `ticket.ts` differs in one word,
`void fresh();`: `fresh` never rejects, since `ask` catches, so nothing is hidden.

## Findings

- **NOTE 1**, `packages/server/src/sites/door/table.ts:18` and `packages/db/src/touch.ts:28`: the door takes at most 2 of the 4
  platform connections of a process and main's touches at most 2. Each was chosen as if it were alone; together they can hold all
  four while the platform database is slow, for up to 5 s, and a sign-in of that process then waits. No route calls the door yet.
  Smallest repair: whoever mounts the first door route decides on one shared limit or a larger pool.
- **NOTE 2**, `packages/db/src/touch.ts:112` (main's code): the place of a touch is free again when the call is given up, not
  when its connection is back. `PlatformTimeout.released` now makes that possible: wait for it before the place is handed on.
- **NOTE 3**, `docs/contracts/tenancy.md:42`: 1.7 still begins "table privileges on `staff`, `platform` and `auth`" and `erp_admin`
  has none on `platform.door_marks` (4578, line 24). The same holds for main's `platform.fx_rates` and `platform.finder_identity`,
  so it is older than this merge. It says more than is granted, never less. Smallest repair: "except where a migration
  takes them back", with the next change of the clause.
- **NOTE 4**, `packages/db/test/door-marks.test.ts:519`: the case no longer runs on a pool whose connections are not open yet. That
  path of `withinLimit` stays proved by `packages/db/test/ping.test.ts` ("rejects when no connection is ready within the limit").
- **NOTE 5**, `autobuild/archive/TWS18/reports/MERGE.md:7`: it still says "not run yet" and names `lifecycle-sweep.test.ts` as red. The
  full verify has run since, see below. Smallest repair: that line.

## What was run

- The full `pnpm verify` of the coordinator on 1e87863c1, read from its log: exit 0 in 3,228.0 s, 2,658 files passed and 34
  skipped, 114,826 tests passed and 63 skipped. All files of the door and the pictures ran with none skipped;
  `lifecycle-sweep.test.ts` passed, 4 of 4 in 1.4 s.
- After it, one vitest run of `packages/db/test/{door-marks,ping,ping-cancel,registry/touch,contract/client-role}.test.ts` and
  `packages/site/test/ticket.test.ts`: 6 files, 88 tests, all passed.
- The catalog queries of point 1 and `node tools/checks/frozen.mjs --reviewed` before this report was written.
- Not run: browser suites, KPIs.
