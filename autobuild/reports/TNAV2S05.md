STATUS: DONE

Attempt 2. The earlier failure was only the document check (DECISIONS.md had no line added against HEAD naming K6). Code diff is the one allowed test edit; the outputs of the earlier commands in `.tmp/tnav2-*.log` were reused, since no code changed after them.

## Done when

- `pnpm verify`: exit 0 (`.tmp/tnav2-verify.log`: `verify: ok`, `exit 0`; 791 test files passed, 30773 tests passed).
- `K6_STEP=TNAV2S05 pnpm kpi:k6` ran (twice across attempts; kpi.json holds the latest): `autobuild/kpi.json` K6 `shellKb` 298.44 (at most 298.79), `pass: true`, navigation p95 39.3 ms.
  - Shell at most 298.79 kB: met (298.44; main 297.79).
  - Navigation p95 at most 150 ms: met (39.3 ms).
  - Navigation p95 at most 85.5 ms (1.5 times main's 57 ms): met (39.3 ms; written down, not gated).
- `pnpm test:pwa`: exit 0, `9 passed (22.4s)`.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 52 frozen files match the manifest and are reviewed`. `node tools/checks/e2e-gate.mjs --reviewed`: exit 0, `e2e-gate ok: 0 recorded exceptions are reviewed`.
- The eleven test files of item 1: `Test Files 11 passed (11)`, `Tests 71 passed (71)`.
- `node tools/checks/report.mjs`: `report: ok`. `node tools/checks/findings.mjs --report`: `findings ok`. Both exit 0.
- Documents (0 removed lines: `git diff --numstat HEAD -- docs` shows 18/0, 54/0, 2/0, 3/0): the plan's document check command ran and exited 0 (ARCHITECTURE bullet "Page data before the page shows (track TNAV2)"; two `- TNAV2S05:` DECISIONS lines added this attempt naming K6 and `/` and `/p/`; the `QNAV2 page data` row in KPI_LOG; `## Final build, track TNAV2` as the last `##` of BUILD_REPORT naming every required path).
- The K6 gate run and the full browser suite were not run (the gate runs them).

## Client pages (all: `gcTime: 0`, loader after unchanged `beforeLoad`, own loading text as pending component)

- `/builder`: `builder:loading`; loader loads the builder chunk and a fresh draft.
- `/settings/organisation`: `shell:organisation.loading`; chunk and organisation units.
- `/settings/members`: `shell:members.loading`; chunk and member list.
- `/settings/staff-access`: `shell:staffAccess.loading`; staff access list.
- `/settings/groups`: `shell:userGroups.loading`; chunk and groups.
- `/settings/domain`: `shell:domain.loading`; chunk and domains.
- `/settings/email`: `email:loading`; chunk and first tab's email domains.
- `/settings/connections`: `connectors:loading`; chunk, connections, connection types.
- `/settings/device`: `device:loading`; device settings.
- `/billing`: `billing:page.loading`; billing status.
- `/` and `/p/`: left under QNAV2.2 (reasons in DECISIONS and BUILD_REPORT).

## Outside this track

`packages/db/test/platform/fx-rates.test.ts`, test "a second put of a stored day returns 0 and leaves the row, fetched_at included": its two `ownRows()` filters are scoped to `r.day === day && ['QAH','QAI'].includes(r.currency)`. It failed `pnpm verify` on a Saturday because the "10 days earlier" test's `QAL` row lands on `w[5]`. Nothing loosened; it still proves the second put leaves those rows unchanged. Calendar-dependent, not this track's; for the chain session.

Deviations: DECISIONS.md already held three `TNAV2S05` lines in HEAD (from the track session), but the plan check reads added lines against HEAD, so two new lines were appended (current K6 reading and the `/`, `/p/` note) rather than rewriting the existing ones.

Skipped: none. No UI_DEFERRED line (no screen left out).
