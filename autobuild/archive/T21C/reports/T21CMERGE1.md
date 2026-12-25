STATUS: DONE

Merge of `main` (b97228fce, merge base 869ea4c4d) into `claude/final-build-t21c-a`. Resolved and staged, not committed.

## Part 1: the merge

Conflicts in code:

- `packages/runtime/src/data/RuntimeDataProvider.tsx` (six places): both sides kept. Main's `createDataSourcesAccess` import and prop `dataSources` stand beside the track's error imports, prop `offline` and the type `OfflineView`, in the provider, `MeGate` and its props type.
- `packages/runtime/src/data/index.ts`: main's `DataSourcesApi` and the track's wider export of `errors.ts`.
- `tools/contract-frozen.json`: rebuilt by `pnpm contract:record`.

Data sources in an offline start: `dataSources.rows` runs at once, fails with the network's error like any other read the device does not hold, asks neither the stored entries nor the working sets, and is not repeated by itself; `refetch` or the next mount asks again. It does not re-read by itself when the connection returns (main's choice, each read may cost an outside call). New test in `packages/runtime/test/data/offline-reads.test.tsx`. No cache was built.

Merged by git without a conflict, read by me (both sides had changed the file): `apps/client/src/api.ts` (main's event `service-unavailable`), `packages/runtime/src/AppRuntime.tsx`, `packages/runtime/src/data/feed.ts` (main leaves data source rows out of a tenant-wide re-read; the track's part is untouched), `packages/i18n/locales/en.json` and `ar-XB.json`, `package.json`, `packages/server/test/billing-stage/matrix.test.ts`, `tools/accept/suites.json`, and the shared documents. All correct as merged, except the budget (part 3) and the sentences corrected in part 2.

Documents: both sides kept; in `docs/DECISIONS.md` and `autobuild/FINDINGS.md` main's block comes first, the track's lines after it. A line-by-line comparison with both parents shows only lines changed on purpose. One line of `autobuild/FINDINGS.md` ("chain, TSCH close"), which main holds three times word for word, stands there twice.

- `autobuild/kpi.json`: main's readings for K3 and K5, the track's for K1, K2, K6 and KOF1 to KOF5; all others were equal. K1 is older than the merged code (2516 cases), so it needs a new run.
- `docs/acceptance/suites.json`: all 83 entries of main plus `kpi:offline`.
- `docs/contracts/permissions.md`: main's 5.5 stays, the track's clause is 5.6, wording unchanged. References changed: `binding.ts`, `entries.ts`, `workset-schedule.ts`, `entries.test.ts`, `window.test.ts`, `packages/server/test/offline/replay.test.ts`, `docs/ARCHITECTURE.md`, `autobuild/UI_DEFERRED.md`, `autobuild/FABLE_OWED.md`. `docs/HUMAN_TODO.md` and the track's rows of the THREAT_MODEL named no number. Older lines of `docs/DECISIONS.md` are left as written; a new line says that their §5.5 means §5.6.
- Record lines in `docs/DECISIONS.md`: the merge line, and a record line for the renumbering with the review `autobuild/reports/T21CMERGE1.review.md`. The review must name `docs/contracts/permissions.md` by its full path.

`pnpm install`, `pnpm db:setup`, `pnpm db:migrate` (22 files applied) and `node tools/checks/findings.mjs --report --write` ran without an error. `pnpm api:openapi` changed nothing.

## Part 2: the new answers of the server

| Path | `NETWORK_NOT_ALLOWED` | `TENANT_MOVING`, `SERVICE_UNAVAILABLE` |
| --- | --- | --- |
| start (`device.open`) | copy, working sets, `wrap` wiped; queue and grant kept | everything kept, today's start |
| re-check of an open page | the same, after the binding ended; the next `me` opens a copy again and the queue is sent | everything kept, asked again at the next check |
| after a start without a connection (`openAgain`) | the same | goes on with the copy, asks again every 15 s |
| `me.get` | the same (`followRefusals`) | everything kept |
| replay | a queued change stays `pending`, not counted as tried; `me.get` is asked again after 5 to 132 s; its refusal makes the app ask its own `me.get` at once, which wipes | a queued change stays `pending` with its back-off |

Changes:

- `packages/runtime/src/device/boot.ts`: the entry in `USER_REFUSALS`; `TENANT_MOVING` in `SERVER_CODES`.
- `packages/runtime/src/offline-app/binding.ts`: the mapping in `send`, and the option `onRefused`. `packages/runtime/src/offline` is unchanged.
- `apps/client/src/offline.ts`: gives `onRefused`.
- `apps/client/src/device.ts`: a refused re-check now also waits for the next `me`. Before, a page whose re-check was refused first and whose `me.get` then succeeded sent nothing until it was loaded again. This holds for the older refusal codes too.
- `packages/runtime/src/data/cache.ts`: a read refused with `NETWORK_NOT_ALLOWED` is not answered from the device either.

`retryAfterSeconds` is not read for the two new codes. Only the reads of `apps/client/src/api.ts` honour it, for `RATE_LIMITED` and `TENANT_BUSY`; adding the two there would hold a start for one to two minutes before the page that says what is wrong. The offline retries have their own back-off. If the brief meant that these reads should wait as well, it is one line in `retryRead`.

Tests, run once with the five source files put back to their state before the change: 18 of 271 failed, and all pass with the change. Not every case could fail before:

- `NETWORK_NOT_ALLOWED` failed before on every path.
- `TENANT_MOVING` failed before only where the error carries the code without its status (start, replay); with status 503 every path already kept everything.
- `SERVICE_UNAVAILABLE` was already right on every path. Its new tests hold that in place and never failed.

Documents: the THREAT_MODEL's residual risk on `NETWORK_NOT_ALLOWED` and the row "Offline: a shared browser" are corrected, with the new sentence that an enrolled device without a connection shows its copy anywhere until its window ends. `docs/ARCHITECTURE.md`, offline section, has a table of server answers (the section had only prose). One line in `docs/DECISIONS.md`.

## Part 3: the acceptance budget

Merged limits were core 12,705 s of 12,600 and all 16,315 s of 16,200. Measured one at a time, wall time, all exit 0:

| Suite | Run 1 | Run 2 | Limit before | Limit now |
| --- | --- | --- | --- | --- |
| `findings:schema` | 0.04 s | 0.03 s | 60 s | 30 s |
| `findings:closed:S089` | 0.03 s | 0.03 s | 60 s | 30 s |
| `findings:closed:S090` | 0.03 s | 0.03 s | 60 s | 30 s |
| `workflow-format` | 6.9 s | 6.4 s | 60 s | 30 s |
| `connectors:leak` | 22.1 s | 11.6 s | 80 s | unchanged |
| `billing-stage:matrix` | 18.8 s | 18.1 s | 60 s | unchanged |
| `access-scopes` | 13.2 s | 14.3 s | 60 s | unchanged |

Now core 12,585 s and all 16,195 s. Caps, `minPassed` and `kpi:k1` untouched, no suite dropped. `node tools/accept/run.mjs --check --extras` still fails: `docs/acceptance/suites.json` has no entry for several suites (among them `data-sources:safety`, `signin:*`, `test:replica`, `registry`, `hosting`, `standby`), as on main.

## Part 4: main's checks and the track

No check asked for a change. `pnpm check` passes with all of main's rules, and the whole folder `packages/server/test/isolation` (with main's `hosting` and `cross-cutting` suites over every procedure, and the inputs of `offline.check`), `packages/server/test/network` and `packages/server/test/billing-stage` pass.

Client shell: 330.63 kB gzip (limit 350), against main's reading of 319.71 kB in `kpi.json` (319.84 kB in the last line of main's KPI log): about 10.9 kB more. The track's own reading before the merge was 329.25 kB.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/runtime apps/client packages/server/test/offline packages/server/test/device packages/server/test/isolation/offline.test.ts packages/api-contract tools` | exit 0, 259 files, 3899 tests |
| `pnpm test packages/server/test/isolation packages/server/test/network packages/server/test/request-path/tenant-moving.test.ts packages/server/test/request-path/service-unavailable.test.ts packages/server/test/billing-stage packages/i18n` | exit 0, 68 files, 3120 tests |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (side by side; again after the last edits, which were documents) | exit 0 each |
| `node tools/checks/frozen.mjs` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed`, in a throw-away clone in which the staged tree was a merge commit | fails on the missing review file only |

In the working tree itself `--reviewed` also reports 17 merge lines ("no merge commit holds"), 16 of them main's, until the merge is committed.

Not run, as told: the full `pnpm verify`, browser suites, KPI runs.

## Open

- **T21C-F2 (medium, new with this merge; read in the code, not run).** T12D on main lets a field carry a tag, and permissions 5.3 and 5.6 say such a field is never stored on a device. The copy and the working sets leave it out, but the offline queue seals what a user typed into it and, on a conflict, the server's whole row. T21CS13a had left the choice open for this moment. Not repaired: it changes either the engine or a frozen clause. No user can reach it today (`offline.use` is off and in no plan, no screen enrols a device). Written in `autobuild/FINDINGS.md`, `docs/DECISIONS.md` and the enrolment row of `autobuild/UI_DEFERRED.md`.
- `docs/design/part-46.md` and `autobuild/specs/TAS8/SPEC.md` plan the assistant's clause as permissions 5.6, now taken. Those files may not be edited by a step.
- `FEED_REFUSED_CODES` (`packages/runtime/src/data/feed.ts`, main) does not name `NETWORK_NOT_ALLOWED`: with the change feed on, an open page with nothing to send hears that refusal when it is shown again or at the next `me.get`, at most 5 minutes later.
- `offline.check` writes `last_check_at` once a day, so in the read-only window of a move that one check answers `TENANT_MOVING`; the device keeps everything and asks again (the class of finding F6 for TS6D).

Deviations: none beyond what is said above. Skipped: nothing. No server was started; PostgreSQL was already running and still is.
