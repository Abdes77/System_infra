# TWS5S16: review (the documents, and the acceptance step TWS5S15b)

One wrong statement and a few gaps in the documents, all low, repaired. The acceptance holds: no miss is called met. No code changed, and
no frozen contract file.

## Found and changed

1. **Low, `autobuild/UI_DEFERRED.md`, business profile.** The row asked the screen to "say which fields a save left as they were".
   `knowledge.profile.update` saves as `person`, which replaces every origin, and its answer has no such list, so that screen could not be built.
   Corrected. The row now also says that no procedure lists or takes a picture, so a logo cannot be chosen yet.
2. **Low, `docs/ARCHITECTURE.md`.** "Audit rows and events carry field names and origins" is true of the audit row only: the event
   `knowledge.profile.changed` holds `{ version }`. A sentence beneath says so. It is added and not corrected in place, because the step's gate
   refuses a deleted line there.
3. **Low, `docs/ARCHITECTURE.md`, missing.** While a website is read again, `pages` holds only what this crawl has read so far (TWS5-05-1).
   TWS5S05 left that note for TWS11 and TWS14, and it was in neither the documents nor the report. Added.
4. **Low, `docs/BUILD_REPORT.md`.** The table gives the builder's readings; `kpi.json` and `suites.json` hold a later run of K4 (5,109 requests,
   not 5,108) and the browser suite (2,170.6 s, not 2,241 s). One paragraph explains the difference. That the later run is the gate's I
   infer from its times (01:08 to 01:54 UTC, the commit one second after).
5. **Low, a rule conflict nobody had named.** Builder rule 16 (owner, 23 December 2026) says no new row goes into `UI_DEFERRED.md`; the brief and
   the gate ask for three. The rows stay, with a line in `docs/DECISIONS.md`.

## The acceptance step TWS5S15b

- Compared: its report, `kpi.json`, `suites.json`, the rows of `docs/KPI_LOG.md`, the build report, and `kpi.json` of `origin/main` (at 60cd040ec,
  which it used, and now) and of the merge base 3dc414200. The figures agree apart from item 4.
- `kpi:k1` and `kpi:k2` stand as `fail` with `timedOut` and are called not passed everywhere. The first `kpi:k3`, stopped at 600 s, is told in the
  report, the findings and the build report; its second run is a deviation from "once", and is named as one.
- TWS5-SPEED: 19.4 ms of 20 is met; the earlier misses are in the first paragraph of the build report.
- K5 provisioning (3.23 s, `main` 1.38 s) is worse than `main`, within its 5 s target, one reading. Both documents say so.
- Every test file named for Q45.501 to Q45.508 exists. I did not run them or judge their content again.
- The commit changed readings, rows, its report and the state only. Both verify logs end with `exit 0` (2,533 s and 2,473 s).

## Checked in the documents

- The architecture section against `read.ts`, `readers.ts`, `may-leave.ts`, `profile.ts`, `restore.ts`, `extract-gate.ts`, `look-up.ts`,
  `retrieve.ts`, the end of the crawl job, the storing part of `extract.ts`, the four migrations, and the header and list of `knowledge-door`.
- The runbook row `ai_off` and release items 8 and 9; the decision lines the brief lists; the models named in the build report against `plan.json` and
  `state.json`; the severities of F-4540 to F-4543; the two HOWTO sections, which still fit the code.

## For the chain session (not in the builder's report)

- TWS11 and TWS14: wait until the source is `ready` before using `pages` as the whole list (item 3).
- From TWS5S09, seen in the migrations only and not tested: a tenant restore also puts back `inbox_threads.ai_paused_until`, `inbox_settings.ai` and
  `user_roles`, with no stricter side kept. No finding records it.
- Decide which track builds the three TWS5 screens (item 5).

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The greps of "Done when", the count of deleted lines,
  `owner-docs.mjs` and `findings.mjs --report`: exit 0.
- `node tools/checks/report.mjs`: exit 1 with one line, `kpi:k1:selftest`, as the builder says. `origin/main` has that row; it comes with the merge.
- The full `pnpm verify` was not run again, since no code changed (`TWS5-common.md`), nor any long command of the acceptance (the brief).
