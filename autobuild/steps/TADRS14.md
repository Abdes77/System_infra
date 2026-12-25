# TADRS14 · [after TADS, TADM] Break it

Brief to be corrected from TADRS04. The builder of this step did not build any other step of the track.

## Outcome

Somebody who did not see the work tried to get past the shared ground: a speaker that is too kind, a case that is quietly left out, a raise past the facts, a place too many, a campaign abroad. What got through is repaired with a test that failed before.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.2201 Q41.2202 Q41.2203 Q41.2204 Q41.2208 Q41.2210 Q41.2211`; `docs/design/part-41.md` section 10.1
- `packages/db/migrations/platform/4196_ads_capacity.sql`; `P/*.ts`, `CAP/*.ts`, `PS/{speaker-check,connect,run,money-checks}.ts`, `packages/server/src/advertising/changes/{checks,money-facts}.ts`, `packages/server/src/advertising/managed/{create,deposit-job}.ts` (this track's lines only: `git diff $(git merge-base HEAD origin/main) -- <files>`), `tools/ads/live/refusals.mjs`
- **not** the reports of the builders before you have written down your own attacks

## Owns

- `PS/**`, `CT/**`, `P/**`, `CAP/**`, `KB/**`, `tools/kpi/ads-bindings-lib/**`, `tools/kpi/test/ads-bindings*.test.ts`, `tools/ads/live/**`, `tools/test/ads-live-*`
- `packages/server/src/advertising/changes/money-facts.ts`, `packages/server/src/advertising/changes/checks.ts`, `packages/server/src/advertising/managed/deposit-job.ts`, `packages/server/src/advertising/managed/create.ts`, `packages/server/src/advertising/accounts/connect.ts`, `packages/server-admin/src/fleet/ads-capacity-rules.ts` (this track's lines)
- `packages/db/migrations/platform/4197_ads_capacity_repairs.sql` (only if a hole needs it), `packages/db/test/ads-capacity.test.ts`
- `packages/server/test/advertising/**`, `packages/server-admin/test/fleet/ads-capacity-rules.test.ts`, `autobuild/kpi.json`, `docs/KPI_LOG.md`

## Settled

- At least twenty attacks, written down first, among them: a kit whose `needs` lie about an operation; a speaker that hears what it was told; a wire that drops a page; `live.json` with a point named twice, a money point renamed away, a version with a space; a joined raise; a raise that comes back from `unknown`; an approval by hand while the facts are gone; a cap as the first thing (as TADRS02g confirms it); 51 callers with a renewal between; a hold that ends in the transaction; a tenant
  that disconnects and connects a hundred times; a place whose label ends in `US` and lies elsewhere; a plan of a managed campaign changed abroad after its launch, also while the start is in doubt; an ad group a person moved abroad at the platform; another tenant's id under a right kind, and our own under a wrong one; against the confirmed cap rule (not confirmed yet, see TADRS02g) a limit written from the counter of the moment and, with a fact open, a cap that leaves by any way; `confirmed` that throws, hangs or answers something else than true; a pause of a campaign abroad.
- A frozen case is changed only where the attack shows it is wrong; the report names it (`Cases changed:`).
- A hole in another track's code: its case goes to the chain session, not repaired.
- **The repository is public** (common file, section 1). The list of attacks planned goes first into `/tmp/claude-0/s/215165835495/scratchpad/private/TADRS14.md`. The pushed report has for every attack its number, the area, the result and, for one that is `open` or belongs to another track, how serious it is and who repairs it, and nothing of how it is done; that stands in the private file under the same number. No test of an open one is pushed.

## Done when

- the report lists each attack by number, area and result (`Attacks:`; one that is not closed is marked `open`, for TADRS17, its steps in the private file) and each hole with its test (`Repaired:`)
- when 4197 was written: `C start TADRS14 K1 K4`, recorded with this step's id ; when a file of `packages/server/src/advertising/changes/` changed: `C start TADRS14 KAD2 KAD3`, recorded too; the gate asks for both
- the KPIs whose code was touched run again in full by the builder (those without `sample` are recorded with this step's id); the report names those that were not touched
- `C apart PS/ CT/ packages/server/test/advertising packages/server-admin/test/fleet tools/kpi/test tools/test/ads-live-run.test.ts`, `C types`, `C needs`, `C scope TADRS14` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Attacks:`, `Repaired:`, `Cases changed:`, `For other tracks:`

## Out of scope

- The two reviews on Fable (TADRS15, 16), which read the state after this step.
