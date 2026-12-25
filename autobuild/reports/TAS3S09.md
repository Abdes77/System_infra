STATUS: BLOCKED

One suite is not green: `kpi:k2` does not finish inside its 100 s limit in `accept:run` (stopped twice at 100.1 s). The whole run without the limit reads 100 % in 109 s. Every other reading is taken and met, or says why it is not measured. Nothing was repaired and no limit, test or list was changed.

For the chain session:
- Container too slow: `kpi:k2` was stopped at 100.1 s both times, the second time run alone (`.tmp/tas3/accept-TAS3S09.log`, `.tmp/tas3/accept-k2b-TAS3S09.log`). `pnpm kpi:k2 --gate` alone: 23,830 of 23,830 cases pass, 109 s (`.tmp/tas3/k2full-TAS3S09.log`). Move to a fresh container and run the acceptance suites again.
- Other signs of a slow container: `pnpm verify` took 3,587 s (docs/BUILD_REPORT.md records about 1,800 to 1,900 s for earlier runs); K4 latency was p50 8,424 ms and p95 10,671 ms (earlier rows of TAS3S02: p50 109 and 3,736 ms). The K4 target (0 failed requests) is met. I did not prove that the container is the only cause; if a fresh container also stops K2 at 100 s, the suite has outgrown its limit.

Verify: exit 0 in 3587 s
(`.tmp/tas3/verify-TAS3S09.log`, ends `VERIFY-END exit 0 in 3587 s`; 2,397 test files and 97,327 tests passed, 35 files and 77 tests skipped.)

test:e2e: passed, 197 of 197 (0 failed, 0 flaky, 0 skipped) in 1980 s; own journey 18.1 s passed (`node autobuild/steps/tas3-checks.mjs browser`: `browser: 1 passed, 18.1 s (allowed 1 test, 60 s)`)
KAS13: own share p95 46 ms, n=200, with the stand-in; target at most 200 ms, met (`ERP_KAS13=1 pnpm test packages/server/test/voice/latency.test.ts`)
KAS13 live: not live (`pnpm test:live speech` exit 0: `speech live: skipped, not set: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION`)
KTAS3-1: 0 markers found; `nothing-kept.test.ts` (7 tests) and `harden-traces.test.ts` (4 tests) passed in the full verify; target met
KTAS3-2: first load: main b069e2035 319804, now 319929, 125 more (allowed 500); target met (`tas3-checks.mjs shell 500` exit 0)
K1: 0 leaks, 3849 cases, 0 failed; tables 131 of 131, procedures 310 of 310, jobs 70 of 70; target met; its time 341 s of 240: not met (`accept:run --only kpi:k1` stopped at 240.1 s; whole run `pnpm kpi:k1 --gate`, `.tmp/tas3/k1-TAS3S09.log`)
K2: 100 % (23830 of 23830), KPI target met with `pnpm kpi:k2 --gate` in 109 s; the suite inside `accept:run` is NOT passed (stopped at 100 s, twice)
K3: not measured (`node tools/kpi/k3-ready.mjs` exit 2: cannot check, database `erp_perf` does not exist; the track touches no list and no total). `autobuild/kpi.json` still holds an older K3 reading, not taken by this step.
K4: 0 failed of 5415; 1624 job events, 0 lost, 0 run twice; old session worked; target met
K5: sign-up 6.74 s, provisioning 1.38 s; target met. This is the time from sign-up to a usable workspace; the size of the first load is KTAS3-2.
K6: navigation p95 72.3 ms, shell 319.93 kB gzip; target met (its command writes the KPI_LOG row under step id S081, not TAS3S09)
K7: 100 %, 70 of 70 fixture cases; target met (in `autobuild/kpi.json`; its command added no KPI_LOG row)

Proof of each requirement (all under `packages/` unless said; all passed in the full verify, except the live test):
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

Done when:
- Both logs end with `VERIFY-END exit 0`: NOT MET. `verify-TAS3S09` does (3587 s); `accept-TAS3S09` ends `VERIFY-END exit 1 in 395 s` (`accept: not passed: kpi:k2`; `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed` and `kpi:k4` pass).
- `node autobuild/steps/tas3-checks.mjs accept` exits 0: NOT MET. Run before this report existed, it printed `kpi:k2: fail` and the missing K1 "not met" line, which this report now has. `kpi:k2` remains.
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4`: exit 0 (`validate: autobuild/kpi.json ok`). K2's value there is from the whole run without the suite limit.
- `latency.test.ts` p95 at most 200 ms, `shell 500` exit 0, `test:live speech` exit 0: met.
- Report lines: above.
- No server running (checked with `ps` and `ss`); `git status --short` shows `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, this report, and `autobuild/state.json`, which was already modified when the step began (the orchestrator's).
- `node tools/verify.mjs --only lint` and `--only check`: both exit 0.

Deviations:
- One extra run not in the brief, `pnpm kpi:k2 --gate` without the suite limit, to tell a failing case from a lack of time. It wrote K2 in `autobuild/kpi.json`. The K2 row in KPI_LOG says the suite did not pass.
- The extra run of K2 alone is in `.tmp/tas3/accept-k2b-TAS3S09.log`; its entry in `docs/acceptance/suites.json` is the failed, timed-out one.

Skipped:
- The live speech check (KAS13 live): no speech key. It is run with `pnpm test:live speech`; the `docs/HUMAN_TODO.md` lines for it belong to the track's documents step (Q46.80, TAS3S10).
