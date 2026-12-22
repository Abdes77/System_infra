# Review of TSCHS14

Diff reviewed: 63fef50c..c7cf0f07 (documents only; no code, tests, tools or frozen files changed; nothing other tracks wrote was rewritten).

## Problems found

1. Minor (accuracy), `docs/RUNBOOK.md`, "Scheduling: Calendly not delivering", item 2: it listed a stored `error_code` as `409`. The sync job (`packages/server/src/schedule/calendly-sync.ts`) stores the call's code, which is `http_<status>` (`packages/server/src/connectors/call.ts`), so the code is `http_409`. The list also left out the codes `secrets_unavailable` and `invalid_answer`. Fix: I added one line under item 2 that gives the exact codes stored. I added a line and did not edit the existing one, so the Done-when check `git diff --numstat HEAD` still shows 0 deleted lines.

## Checked against the code, found correct

- ARCHITECTURE "Scheduling (track TSCH)":
  - The exports of `@erp/scheduling`, and the `@erp/formula/dates` reuse in `time.ts`.
  - The slot id functions `slotIdOf` and `parseSlotId`.
  - The field ids of `schedule_booking` (`...372101` to `...372111`) and its status and source options.
  - The shared `binding/by-keys.ts`.
  - The migrations 3720, 3721, 3723 and 3724 (tenant) and 3722 (platform), with their restore kinds in `packages/db/src/tenant-tables.ts` (settings and holds `restore`, calendly `keep`).
  - `writeHold`: the steps lock, overlap and day count, and the refusal codes.
  - `bookSlot` and `cancelBooking`: the order of writes and the release of a hold when the record write is refused.
  - `scheduleRecords` and its errors.
  - The Calendly operations, the connect order, the route, the 1 MiB limit, the same `401` for every refusal, the 180 s window and the `204` answer.
  - The jobs: 600 s and daily, queue `automation`, their features, and the sweep rules, which match `sweep.ts`.
  - All nine procedures (feature, grant, effect, input and output), which match `packages/api-contract/src/contract/schedule.ts`.
- HOWTO "Book from code":
  - The `BookSlotInput` and `CancelBookingInput` fields.
  - The refusal codes and paths.
  - The `pnpm test:live schedule-calendly` row.
- HUMAN_TODO 12.TSCHS06-1: the line is complete, and its new sub-line repeats TSCHS06's note that the API was not checked against Calendly's documentation.
- BUILD_REPORT:
  - The KPI readings, which match `autobuild/reports/TSCHS13.md` (verify 756.5 s, e2e 184 passed, K1 to K7, KS1 and KS2).
  - The reuse list, which matches the `TSCH… reuse existing` lines of DECISIONS.
  - The reviewed steps 03a, 03b, 04a, 07a, 07b, 09 and 12, whose review reports name the Fable second look as owed.
- DECISIONS: one line added at the end, with the eight-value union.
- THIRD_PARTY.md: every file whose header says "Ported from" has a row (rows 89 to 102: scheduling src, its tests and defaults, holds, slots, book, calendly-events, calendly-fixtures), and no row has an empty cell. `packages/server/test/schedule/support.ts` is not ported (it re-exports the inbox support). Nothing was copied from n8n or the SPEC section 4 projects.
- No duplicate implementation was introduced (documents only).
- No frozen contract file changed.

## Commands run

All exit 0:
- `node tools/checks/report.mjs --extras`
- `node tools/checks/owner-docs.mjs`
- `node tools/checks/findings.mjs --report`
- `pnpm check:licences`
- the four Done-when greps
- `git diff --numstat HEAD` on the five documents, which shows 0 deleted lines
- `pnpm verify` ("verify: ok in 693.0 s")
