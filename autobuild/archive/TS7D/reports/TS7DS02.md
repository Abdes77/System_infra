STATUS: DONE

Done when:
- `pnpm verify` exits 0: "verify: ok in 810.5 s", exit 0 (895 test files passed, 32490 tests).
- `time pnpm test packages/regions`: 7 files, 75 tests passed, real 1.5 s.
- `node --import tsx autobuild/steps/ts7d-checks.mjs send` prints `send: ok`; `node autobuild/steps/ts7d-checks.mjs keygen` prints `keygen: ok`.
- `krg1 --seen` prints `KRG1: 60 of 60 tampering, replay and key cases refused with their code`.
- `rules --s02` prints `rules (TS7DS02): ok`; `allow` prints `allow: ok`; `vector` prints `vector: ok`.
- docs/DECISIONS.md has the four `- TS7DS02:` lines at its end.

Built: packages/regions/src/{send,seen,read}.ts, scripts/keygen.ts, re-exports in src/index.ts, tsconfig include with "scripts", tests send/seen/read/keygen, root script `regions:keygen`, one egress-allow entry (contract section 8, biome formatted).
Care points: one AbortSignal.timeout covers fetch and readLimited (a stalled answer ends as `timeout`); a 3xx cancels its body; `seen()` has no await between check and add; `http:` only for localhost, *.localhost, 127/8, [::1]; a signed body over 1 MiB throws `too_large` before fetch; result and errors never carry the URL, error text or key (caught errors are dropped).

Builder rule 14: fetch, AbortSignal.timeout, web streams and node:crypto are Node built-ins; no npm package added; nothing from n8n.

Deviations: none. (Biome reformatted only my own new files; frozen files are untouched, git status shows them unchanged.)

Skipped: none.
