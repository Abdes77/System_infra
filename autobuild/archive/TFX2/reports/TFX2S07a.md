STATUS: DONE

- Idle: idle: ok (no test, browser, KPI or proof process, no .tmp/tfx2-load.lock); load average 0.02 0.63 1.88; nothing had to be stopped
- K3 run: 2026-12-10T14:20:48.302Z accept-k3: pnpm kpi:k3 exit 0, K3: list p95 57 ms, grouped total 1573.2 ms (2000000 records, page 50; with the read condition; page 1 p95 57 ms; page 21 p95 50 ms; count and money sum by status 1573.2 ms; count by month 1354.9 ms); target missed (target missed; start reading at the plan commit: list p95 30.9 ms, grouped total 813.2 ms; index before the run: k3-ready: ready (3003 of 3003 index fields ready, fields status, amount, day); after: k3-ready: ready (3003 of 3003 index fields ready, fields status, amount, day))
- K3 verdict cell: docs/BUILD_REPORT.md line 55, from pass to missed (T01B's K3 row of the KPI table; only the Verdict cell, the Reading cell stays T01B's)
- TFX2 product files: packages/db/src/queue.ts, packages/db/test/queue-tables.test.ts, packages/db/test/queue.test.ts, packages/formula/src/eval/interpret.ts, packages/formula/src/eval/limits.ts, packages/formula/src/types.ts, packages/formula/test/clock.test.ts, packages/formula/test/corpus-run.ts, packages/jobs/src/worker.ts, packages/jobs/test/worker-cleanup.test.ts, packages/server-admin/test/overrides/no-record-data.test.ts, packages/server/src/adapters/email-provider.ts, packages/server/src/adapters/email.ts, packages/server/src/testing.ts, packages/server/test/adapters/fake-inbox.test.ts, packages/server/test/adapters/sign-in-inbox.test.ts, tools/db/global-setup.mjs, tools/db/global-setup.test.ts, tools/kpi/k3-ready.mjs, tools/kpi/test/k3-ready.test.ts
- K3 path changed by TFX2: no, none touches the record list or grouping, the record index, tools/kpi/k3.mjs, tools/perf or a migration (k3-ready.mjs only reads readiness)
- Repair track: K3 grouped total missed on a ready index on this machine: this reading (1573.2 ms), TFX2S07's 1184.5 and 1508.9 ms, 813.2 ms at the plan commit; autobuild/FINDINGS.md asks for a repair track when K3 misses on a ready index

## Done when

- `pnpm verify`: exit 0 ("verify: ok", 566 s), run after the K3 run.
- `k3-once`: exit 0 (one k3-accept run since the replan, after idle: ok, its reading in autobuild/kpi.json and the TFX2 section).
- `k3-cell`: exit 0 (Verdict cell of line 55 changed from "pass" to "missed", as autobuild/kpi.json).
- `owned TFX2S07a && k3-report`: exit 0 (7 files within paths).
- TFX2 section names TFX2S06, TFX2S07a, QFX2.4, tools/kpi/k3-ready.mjs and is still the last `## ` heading; docs/HOWTO.md and docs/ARCHITECTURE.md have the lines of the patch (k3-ready.mjs, TFX2).
- docs/DECISIONS.md: one `- TFX2S07:` line (already there), one added `- TFX2S07a:` line.
- `node tools/checks/report.mjs`, `--extras`, `node tools/checks/findings.mjs --report`: exit 0.

Deviations: none. The log had two earlier k3-accept lines (13:56, 13:59) from TFX2S07, before the replan commit (14:19), so the measurement was run once here.

Skipped: none.

## For the chain session

K3 was measured once on a ready index after idle: ok: list p95 57 ms (met), grouped total 1573.2 ms (missed; target 1,000 ms), against 30.9 / 813.2 ms at the plan commit; TFX2S07 read 1184.5 and 1508.9 ms the same day. TFX2 changed nothing on the K3 path, so the miss is not from this track's code; FINDINGS.md asks for a repair track when K3 misses on a ready index. The Verdict cell of T01B's K3 row (docs/BUILD_REPORT.md line 55) now says missed; its Reading cell (list p95 26.9 ms, grouped total 722.2 ms) is stale, and the chain session decides whether to refresh it.
