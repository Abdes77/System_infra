# TADRS07b · [after TADS, TADM] KAD26 and KAD27: the same truth, and nobody else's

Brief to be corrected from TADRS04.

## Outcome

`node tools/kpi/ads-bindings.mjs --platform <platform> --only KAD26` runs random histories over all kinds of cases through the real journal, claim, guard and jobs with a kit's wire, and compares with the simulated platform's truth. KAD27 plays every attack. Both work for the sample.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1507 Q41.1509 Q41.2205`; the rows KAD26 and KAD27 of A3
- `tools/kpi/ads-bindings-lib/`, `KB/selftest.mjs`; `PS/{run,connect,kit}.ts`; the merged `tools/kpi/ads-server.mjs` with its run file (planned: `tools/kpi/ads-server-run.ts`), and the generator of histories of `packages/ads/test/kad1/`

## Owns

- `KB/kad26.mjs`, `KB/kad27.mjs`, `KB/run/*.ts`, `tools/kpi/ads-bindings-lib/*` (repairs only), `tools/kpi/test/ads-bindings-histories.test.ts`
- `PS/sample/**`

## Interfaces and what is settled

- **KAD26**: 200 histories by default, seeds by number; each draws a world **with two tenants on one simulated platform, under one manager and one sign-in,** and a list of doings from all kinds of Q41.1507 with fates, kills excepted (KAD29). The reading is the number of differences; `pass` only at 0, with every kind of doing and every fate drawn at least once in the run (printed as counts).
- **KAD27**: not random: every attack case of `PS/cases/attacks.json` and every case under `platforms/<platform>/attacks/`, for every operation of the kit. The reading counts accounts, identities, objects or leads of another tenant that were reached or stored, and ids of our own that passed under another kind.
- The histories of TADK are used by relative path, never copied.
- Shared planted faults: `raise_not_last`, `raise_in_create`, `answer_of_another` and `marker_not_compared` (a `findByMarker` that takes any object: no check of a speaker can see it, because the marker does not leave), and those of the kit's `faults`.
- 200 histories are the target of the spec and are never lowered. With one child for each CPU they should end near a minute; when the real pipeline needs more, the report gives seconds for one history and what takes them.

## Done when

- `node tools/kpi/ads-bindings.mjs --platform sample --only KAD26 --gate`, `--plant all --gate`, `--only KAD27 --gate` and `--plant all --gate` end with exit 0, run by the builder with `C start TADRS07b sample-KAD26 sample-KAD26-plant sample-KAD27 sample-KAD27-plant`; the lines stand in the report with the seconds
- a failing history found by a plant is shrunk and kept in `.tmp/ads-bindings/`, `--seed` plays it again, and `git status` is as before the planted runs
- `tools/kpi/test/ads-bindings-histories.test.ts` runs three histories and one attack through the tool's own functions in under 5 s each
- `C quick tools/kpi/test/ads-bindings.test.ts tools/kpi/test/ads-bindings-histories.test.ts PS/`, `C needs`, `C scope TADRS07b` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Seconds:`

## Out of scope

- KAD28 (TADRS07c), kills (TADRS08a). Writing a reading of the sample into `docs/KPI_LOG.md`.
