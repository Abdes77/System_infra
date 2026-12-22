STATUS: DONE

# TADLS15 · Licences, acceptance, documents

Verify: exit 0 in 1619 s (1521 test files, 57270 tests)

First full run; no test failed, 48 are skipped, all outside this package. TADL-F1 and TADL-F2 did not recur. Only documents changed after it.

KAD14: 28 of 28
Plain personal data: in a request: 0 of 2400
Exceptions of parse: 0 of 5000
K6: before navigation p95 76.2 ms, shell 317.25 kB gzip (plan commit 30dd01c9a); after navigation p95 75.2 ms, shell 319.71 kB gzip; target met (<= 150 ms, <= 350 kB). The shell did not grow by the package: nothing imports it, a search of `apps/client/dist` for `api.linkedin.com`, `ads-wire-linkedin` and `LinkedIn-Version` finds nothing, and `origin/main` itself reads 319.67 kB. The 2.46 kB since the start came with the merge of main.
Licences: `pnpm check:licences` ok, 809 packages; no file was copied, `THIRD_PARTY.md` has no row for the package and needs none.
Deleted files: (nothing)
Deploy: nothing (no variable, no start-up check, no migration; no app imports the package)
Fable owed: TADLS04, TADLS07, TADLS07b, TADLS08, TADLS09, TADLS11, TADLS12 (second looks)

## Done when

- `pnpm check:licences`: `licences ok: 809 packages`
- `node autobuild/steps/tadl-checks.mjs tests results-generated.test.ts parse-never-throws.test.ts`: the three counts above, `1638 tests passed`, `tadl tests ok`
- `kad14`, `limit`, `contract`, `scope`, `k6`, `docs`: each `tadl <name> ok`
- `clean`: `tadl clean ok`; `git rev-parse --is-shallow-repository` prints `false`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, after the last document change: exit 0 each
- `node autobuild/steps/tadl-checks.mjs save TADLS15`, before the documents: `tadl save ok`, the `Verify:` line above
- `pnpm kpi:k6 --gate`: exit 0, run before the full verify
- The gate's `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, run here too: three `pass`, exit 0

## Written

- `docs/ARCHITECTURE.md`: the table row, the dependency line, the last section `## LinkedIn ads wire (track TADL)`
- `docs/HOWTO.md`: `## Move the LinkedIn wire to a new monthly version`
- `docs/BUILD_REPORT.md`: `## Final build, track TADL`
- `docs/HUMAN_TODO.md`: lines `41-TADL-1` and `41-TADL-2`
- `docs/DECISIONS.md`: five `TADLS15` lines (spec decisions 1 to 4, the replaced `verify` suite); decision 5 was already the TADLS12 line
- Written by the measurements: `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`

For the chain session:

- Screens for later, two lines that TADS or TADO writes into `autobuild/UI_DEFERRED.md`:
  1. Where an advertiser accepts the LinkedIn terms or sets up LinkedIn advertising, show the statement that the advertising is not political. No procedure of this track; the wire cannot show it.
  2. On the same screens and where targeting is chosen, show the notice that LinkedIn's tools may not be used to discriminate by gender, age, race or ethnicity. No procedure of this track.
- Measured `maxResults`: 300, not the spec's 250 (826 bytes for a full result, 317 fit in 262,144 bytes).
- Gaps in the shared contract (`wire.ts`) that the steps found:
  1. `setStatus` does not say whether the object is a draft, so LinkedIn's `DELETE` for drafts cannot be chosen.
  2. No operation publishes a lead form, needed if LinkedIn refuses `PUBLISHED` on creation.
  3. `setEndDay` has no start day, needed if the nested patch is refused; nothing starts a `COMPLETED` ad group again.
  4. `setBid` has no goal, so the wire guesses it.
  5. `build` cannot say "nothing to send"; `sendResults` then has an empty `elements`.
  6. A result's value in another currency than the account's has no digits, so it is left out.
  7. No operation ties a later campaign to a conversion rule; goals `visits`, `calls` and `sales` aim at clicks for the same reason.
  8. No operation registers for lead notifications or answers the challenge; `leadHook.read` gives no time of the lead.
  9. No operation sets the total budget of a campaign group (TADL2: `src/group-budget.ts`).
- For later tracks: TADI keys a lead by id and time (the key in the design drops a second form of the same person). TADC never builds `key`, a click id or a lead id from a phone number or address, and decides consent itself. TADK and TADL2 do not take days times daily budget as the most a run costs (`pacingStrategy` is a decision for a spec).
- `node autobuild/steps/tadl-checks.mjs package` still expects `maxResults` 250 and fails on 300 when run by hand (checked here; it is not in this step's "Done when"). `limit` holds the measured number.
- Still for the track session at closing: `pnpm test:e2e`, merging `main`, the archive.

Deviations:

- I ran the gate's `pnpm accept:run` command myself, to see that it passes. It rewrote three entries of `docs/acceptance/suites.json` (`check:selftest` now reads 203 fixtures of 37 checks).
- The K6 row in `docs/KPI_LOG.md` carries the step id `S081`, as the tool writes it; it is not edited by hand.

Skipped: no live check. No request went to `api.linkedin.com`; the unconfirmed shapes are `docs/HUMAN_TODO.md` line `41-TADL-1`.

Rule 14: no search; this step implements nothing generic. Nothing copied, no package added.
