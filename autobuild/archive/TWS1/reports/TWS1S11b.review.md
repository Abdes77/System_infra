**Files outside autobuild/ and docs/ were changed: packages/db/src (two files), its tests, and the bundle half of KWS7 under tools/kpi.**
What has to run again: the whole verify, and both gated checks (`--only KWS5 --gate`, `--only KWS7 --part bundle --gate`). I ran neither, as ordered. The counted KWS5 runs are from before my change to the platform's pool. No frozen contract file was changed.

**Note of the orchestrator:** the review read a snapshot of the step beside a whole verify that was then stopped. Its patch was applied before the step's gate, unchanged, so the step's commit contains it. All that had to run again ran on that code: the whole verify (exit 0, 4,747 s, 176,641 passed, `autobuild/handoff/TWS1/verify-S11b.txt`), `--only KWS5 --gate` and `--only KWS7 --part bundle --gate` (the gate). The three places it asks to have worded anew (both SPEC files, part-45.md) name the text catalogs; the chain session agreed to that exception on 1 January 2027.

Verify: exit 0

Reviewed: `git diff fda135a0ef 853108a643`. The patch is `rev11b.patch`, against 853108a643.

## Found and repaired

| # | Weight | Problem | Repair | Proof |
| --- | --- | --- | --- | --- |
| 1 | medium | **The bundle half could say "passed" wrongly.** It compared only `dist/assets`. A script I planted in `apps/client/index.html`, which every visitor loads first, gave 0 bytes more, 0 files differ, passed. | `comparedFiles` in `kws7-texts.mjs`: everything a browser may ask for, 187 files instead of 181. Not the text catalogs, see 2. | Old code with the fault: passed. New code, same fault, keys taken out: `index.html has another text (2687 bytes, 2572 before)`. Without the fault: 0 of 187 differ from the merge base. Two new cases |
| 2 | medium | **The record said more than was measured.** "Every file of the client app as at the merge base" is not so: the English text catalog grew, the client loads it at its start (`initI18n`), and no figure counted it. 130,165 bytes with gzip against 129,715: 450 more, beside the 17 of the keys. | The check now tells this number each time, marked "not judged"; the words of the target name the exception; a line in docs/DECISIONS.md. Whether it may grow is not mine to decide. | Both trees built with the step's own builder |
| 3 | medium | **After a silence of the platform database every page was refused for up to 26 s although it answered again.** Its two connections waited the driver's 30 s to open. | `poolOf` in `platform-api.ts`: in a process with `statementMs` a connection has that long to open, as tenant connections have. Other processes: unchanged. | New case: 26.2 s before, 0.07 s after |
| 4 | low | **A caller whose question was never sent could get a 500 instead of a 503.** When a statement outside a transaction got no answer, the next second's callers were told `CONNECTION_DESTROYED`, which `isDbUnavailable` does not know. I found no such statement in the website server today. | `judge` in `tenant-db.ts` hands on `NO_ANSWER`. | New case: 49 of 60 callers before, 0 after |

## Tried to break, and held

All on scratch databases of my own, through a relay that swallows chosen messages.

- **A commit whose answer is lost:** the caller learns `NO_ANSWER` after 2.1 s, not "try again"; the function ran once and the row is there once. The same when the commit never arrived: no row, the same error. So the error does not say whether it was written, and its text claims neither. A commit answered after 1.9 s is told as done. `commitChange` has no retry of its own, and I found none around it that takes this error.
- **A dead connection at `begin`:** replaced, the function ran once, one row.
- **A tenant moved 60 times between two databases** under six readers, client and admin, with crossing lookups, with the limits and without: no answer of another tenant or of the old database. `TENANT_MOVED` came only during a move.
- **A tenant database that dies and lives six times,** transactions and single statements beside two others: no tenant left on a connection, no slot, line or mark left over, all three write afterwards. A healthy database was refused a few times (`TENANT_BUSY`, 4 to 5 of about 4,000 reads) and waited at most 2 s; the builder's report names this limit.
- **The platform silent while the door counts:** no turn lost.

## Judged by reading

- **Processes without `setDbLimits`:** pools, `begin` and statements go the old way; `answersOf` is empty there. `database-ids.ts` is the one change for them.
- **`database-ids.ts`:** the key holds the platform address with its role, so no answer crosses roles or platform databases. An answer is kept 60 s from the question; before it was 60 s from the answer, so none is older than before. It holds one small entry for each tenant asked, as the map before it did, and nothing removes them. New is only that other callers' answers count too. Reads and writes of the client and admin roles are still refused by `hosting.enter` after a move. No code in the repository moves a tenant today. One remark on this goes to the chain session only.
- **Load:** timed from when a request was due. The 5 % are new: new website, host and version; the company's first, or asked for over three minutes ago, more than the 60 s the database id is kept.
- **Same build twice:** same builder, build id and way to install; the base is kept by commit and by the builder's text.

## Faults I planted (all taken out again)

| Fault | Result |
| --- | --- |
| A script in `apps/client/index.html` | passed by the old check, red now |
| Visitors wait for the last answer and time from sending | red, 1 case |
| New pages take both websites of a company one after the other | red, 1 case |
| The limit of the commit taken out | red, case "in the middle of its transactions" |

## Decision of the chain session

1. **The track's feature keys do not count: agreed.** The keys are read from the diff, so nothing else can hide behind them, and a moved or used key still shows. Objection to the words "every file": see 1 and 2. The decision does not speak of the text catalog; the chain session should add it or object.
2. **The timing stands as missed and the step closes: agreed.** DECISIONS, KPI_LOG, kpi.json (`pass: false`), HUMAN_TODO 12.TWS1-3, the brief and the report all say "missed"; none reads as if KWS7 were met. `sites.core` is in no plan in the migrations. Two things to know: nothing but the text of HUMAN_TODO holds the condition, and the gate prints "KWS7, a trial, nothing recorded: passed" for the bundle half alone.

Still to be worded by whoever may edit them: the KWS7 rows of autobuild/SPEC.md and autobuild/specs/TWS1/SPEC.md say "the same text in every file", and the line in docs/design/part-45.md names only the keys. All three should name the text catalogs.

## Ran

| Command | Result |
| --- | --- |
| `db-limits`, `platform-share`, `database-ids`, `write-path/exports` with the repairs | 36 of 37 passed; the red one was my new platform case, which did not expect `CONNECT_TIMEOUT` (also a 503). Corrected, and green since |
| `connection-failure`, `lifecycle/close-writes`, `sites/health`, `sites-load` | 112 passed |
| My own attack cases, 9 | passed; 5 of them again with the repairs |
| typecheck, lint, check | each exit 0. After typecheck only the line breaks of one test file and docs/DECISIONS.md changed |
| Client builds, one at a time at the lowest priority | 6, by `kws7-build.mjs` directly, not by the KPI command |

Tests ran with a configuration of my own, without the global setup, so that nothing touched `erp_test`. All my databases are dropped.

**Not run:** `packages/db/test/hosting/**` (it uses the shared `erp_multi_*` databases; my move cases stand in for it), any KPI, the whole verify, browser suites.
**Only read:** `kws5.mjs`, `kws7.mjs` (timing), `load-processes`, `load-relay`, `load-control`, `load-database`, `load-seed`, `kws5-door`, `kws7-times`. Not read: `kws7-home`, `kws7-people`, `kws7-records`. The counted readings are the builder's.
