STATUS: DONE

Every reading of the track is taken on the code of commit 6061e697a. Two suites ran over their own time and only over their time: `kpi:k1` and, by order 327, `kpi:k2`. Both are "not met" on time, their whole runs meet their targets, and neither is reported as passed. Nothing was repaired and no limit, test or list was changed.

For the chain session:
- `kpi:k1`: stopped at 240.1 s in `accept:run`; whole run `pnpm kpi:k1 --gate` 341 s (limit 240 s).
- `kpi:k2`: stopped at 100.1 s twice in `accept:run` (the second time run alone); whole run `pnpm kpi:k2 --gate` 109 s (limit 100 s).
- The container was slow: `pnpm verify` took 3,587 s (docs/BUILD_REPORT.md records about 1,800 to 1,900 s for earlier runs).
- K4's latency in that container: p50 8,424 ms and p95 10,671 ms, queue empty after 49 s. Earlier rows: p50 109 to 3,736 ms and p95 3,708 to 7,770 ms (TAS3S02, smaller record set), and p50 2,876 ms, p95 6,779 ms, queue empty after 29 s (S083, 24 December, the same online step row counts). No request failed (0 of 5,415), no job was lost or run twice, and the K4 target is met. That the slow container alone caused the higher latency is likely but not proven.

Verify: exit 0 in 3587 s
(`.tmp/tas3/verify-TAS3S09.log` ends `VERIFY-END exit 0 in 3587 s`; 2,397 test files and 97,327 tests passed, 35 files and 77 tests skipped.)

test:e2e: passed, 197 of 197 in 1980 s; own journey 18.1 s passed (`accept:run --only test:e2e`; `node autobuild/steps/tas3-checks.mjs browser`: 1 test passed, 18.1 s of 60 allowed)
KAS13: own share p95 46 ms, n=200, with the stand-in; target at most 200 ms, target met (`ERP_KAS13=1 pnpm test packages/server/test/voice/latency.test.ts`)
KAS13 live: not live (`pnpm test:live speech` exit 0: `speech live: skipped, not set: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION`)
KTAS3-1: 0 markers found; `nothing-kept.test.ts` (7 tests) and `harden-traces.test.ts` (4 tests) passed in the full verify; target met
KTAS3-2: first load: main b069e2035 319804, now 319929, 125 more (allowed 500); target met (`tas3-checks.mjs shell 500` exit 0)
K1: 0 leaks, target met; 341 s of 240: not met (3849 cases, 0 failed; tables 131 of 131, procedures 310 of 310, jobs 70 of 70; `.tmp/tas3/k1-TAS3S09.log`)
K2: 100 % (23830 of 23830), target met; its time 109 s of 100: not met (the suite stopped at 100.1 s twice inside `accept:run`; whole run `pnpm kpi:k2 --gate`, `.tmp/tas3/k2full-TAS3S09.log`)
K3: not measured (`node tools/kpi/k3-ready.mjs` exit 2: cannot check, database `erp_perf` does not exist; the track touches no list and no total). The K3 value in `autobuild/kpi.json` is an older reading, not taken by this step.
K4: 0 failed of 5415; 1624 job events, 0 lost, 0 run twice; old session worked; target met (latency above)
K5: sign-up 6.74 s, provisioning 1.38 s; target met. `pnpm kpi:k5` measures the time from sign-up to a usable workspace; the size of the first load is KTAS3-2.
K6: navigation p95 72.3 ms, shell 319.93 kB gzip; target met (its command writes the KPI_LOG row under step id S081)
K7: 100 %, 70 of 70 fixture cases; target met (in `autobuild/kpi.json`; its command adds no KPI_LOG row)

Proof of each requirement (under `packages/` unless said; all passed in the full verify, except the live test):
- Q46.70 adapter: `server/test/adapters/speech.test.ts`
- Q46.71 stand-in: `server/test/adapters/speech.test.ts`
- Q46.72 `voice.transcribe`: `server/test/voice/transcribe.test.ts` (and `sound.test.ts`)
- Q46.73 `voice.speak` and SSML: `server/test/voice/speak.test.ts` (and `ssml-hostile.test.ts`)
- Q46.74 who may call: `server/test/voice/transcribe.test.ts` and `speak.test.ts`
- Q46.75 limits and usage: `server/test/voice/counter.test.ts` (and `harden-bill.test.ts`)
- Q46.76 nothing kept: `server/test/voice/nothing-kept.test.ts`
- Q46.77 keeping recordings: `server/test/voice/recordings.test.ts` (and `settings.test.ts`, `recordings-sweep.test.ts`, `e2e/a11y/voice.spec.ts`)
- Q46.78 the browser side: `runtime/test/assistant/recorder.test.ts` and `server/test/security/F-07-headers.test.ts`
- Q46.79 isolation: `server/test/voice/recordings-isolation.test.ts` (and K1 above)
- Q46.80 live: `server/test/live/speech.live.test.ts` (skipped without a key; the word counting is proven by `server/test/voice/word-errors.test.ts`)

Done when (as changed by item 5 of "Continue from the first attempt"):
- Both logs: `verify-TAS3S09` ends `VERIFY-END exit 0 in 3587 s`. `accept-TAS3S09` ends `VERIFY-END exit 1 in 395 s` for `kpi:k2` alone (`accept: not passed: kpi:k2`), as item 5 expects; `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed` and `kpi:k4` pass.
- `node autobuild/steps/tas3-checks.mjs accept`: exit 0, `accept: every suite is recorded after the last code commit`.
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`: exit 0, `validate: autobuild/kpi.json ok`. K2's value there is from the whole run without the suite limit.
- `latency.test.ts` `KAS13 own share p95=46 n=200`; `shell 500` exit 0; `pnpm test:live speech` exit 0.
- Report lines: above.
- No server of this step is running (`ps` shows no vite, playwright, dev stack or vitest process). `git status --short` shows `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/DECISIONS.md`, `docs/acceptance/suites.json`, this report and `autobuild/state.json`, which is the orchestrator's and was modified before this step.
- `node tools/verify.mjs --only lint` and `--only check`: both exit 0.

Deviations:
- The readings are those of the first attempt, brought back with `git apply autobuild/failed/TAS3S09.patch` (last code commit still 6061e697a, nothing changed in the code paths). No suite was run again. This attempt ran only lint, check, `tas3-checks.mjs accept`, `validate.mjs` and `k3-ready.mjs`.
- The note of this step's K2 row in KPI_LOG was reworded to "109 s of 100: not met", as for K1.
- One run of the first attempt is not in the brief: `pnpm kpi:k2 --gate` without the suite limit, which order 327 now asks for. It wrote K2 in `autobuild/kpi.json`.
- One line added at the end of docs/DECISIONS.md (order 327).

Skipped:
- The live speech check (KAS13 live): no speech key. It is run with `pnpm test:live speech`; the `docs/HUMAN_TODO.md` lines for it belong to the track's documents step (Q46.80, TAS3S10).
