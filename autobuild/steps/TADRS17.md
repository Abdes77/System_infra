# TADRS17 · [after TADS, TADM] Repairs of both reviews

Brief to be corrected from TADRS04.

## Outcome

Every finding of TADRS15 and TADRS16, and every attack TADRS14 left `open`, is repaired with a test that failed before, or answered with the reason why it is none.

## Read

- `autobuild/steps/TADR-common.md`; `autobuild/reports/TADRS15.md`, `autobuild/reports/TADRS16.md`; of `autobuild/reports/TADRS14.md` the attacks marked `open`; the files the findings name
- **how each of them is done stands outside the repository**, under the same numbers: `/tmp/claude-0/s/215165835495/scratchpad/private/TADRS14.md`, `/tmp/claude-0/s/215165835495/scratchpad/private/TADRS15.md`, `/tmp/claude-0/s/215165835495/scratchpad/private/TADRS16.md`. A file is there only when its report names one. One that is named and missing (a new container): `STATUS: BLOCKED` with its name at once; the track session has the text by message and puts it back

## Owns

- `P/**`, `CAP/**`, `PS/**`, `CT/**`, `KB/**`, `tools/kpi/ads-bindings-lib/**`, `tools/kpi/test/ads-bindings*.test.ts`, `tools/ads/live/**`, `tools/test/ads-live-*`
- `packages/server/src/advertising/transport/fake.ts`, `packages/server/src/advertising/transport/page.ts`, `packages/server/src/advertising/transport/index.ts`, `packages/server/src/advertising/changes/checks.ts`, `packages/server/src/advertising/changes/money-facts.ts`, `packages/server/src/advertising/managed/deposit-job.ts`, `packages/server/src/advertising/managed/create.ts`, `packages/server/src/advertising/accounts/connect.ts` (this track's lines)
- `packages/server/test/advertising/**`, `packages/server-admin/src/fleet/ads-capacity-rules.ts`, `packages/server-admin/test/fleet/ads-capacity-rules.test.ts`
- `packages/db/migrations/platform/4197_ads_capacity_repairs.sql` (only if a finding needs one), `packages/db/test/ads-capacity.test.ts`; when TADRS14 wrote 4197, a new number is asked of the chain session
- `autobuild/kpi.json`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md`

## Settled

- A frozen case changes only where a finding says it is wrong; then the report names it under `Cases changed:` with the clause of the spec.
- A finding in another track's code: its case is written down for the chain session in `/tmp/claude-0/s/215165835495/scratchpad/private/TADRS17.md`, not repaired; the report has number, area, how serious and who repairs it.
- A finding repaired here may be described by its repair and its test. One that is answered and not repaired is described no further than number, area and the reason why it is none.
- No finding at all: the step changes nothing, and the report says so; the full verify is run all the same.

## Done when

- each finding by its number: repaired (the test, and that it failed before) or answered
- the commands of the step a repair belongs to pass; when `checks.ts`, `money-facts.ts` or `deposit-job.ts` changed: `C start TADRS17 KAD2 KAD3 sample-KAD28 sample-KAD28-plant`; when a migration was written, `K1 K4` too; recorded with this step's id; the gate asks for them when such a file changed
- `C apart PS/ CT/ packages/server/test/advertising packages/server-admin/test/fleet tools/kpi/test tools/test/ads-live-run.test.ts`, `C types`, `C needs`, `C scope TADRS17` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Findings:`, `Cases changed:`, `For other tracks:`

## Out of scope

- Anything no finding and no open attack names.

## Review

By an agent that did not see the work: this step's own diff and the two reports, nothing more. Is each finding repaired, and did a repair open something new? On Fable at high effort when a file that TADRS15 or TADRS16 names under "Read" changed; else, or while Fable's weekly usage is 70 % or more (then with a line in `autobuild/FABLE_OWED.md`), on Opus at high effort.
