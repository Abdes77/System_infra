# TADLS15 · Licences, acceptance, documents

## Outcome

The track is proven as a whole and written down, so that TADL2, TADH, TADM, TADC and TADS can use the wire
without reading its code, and the owner knows what a person must still do. Work in the order below.

## Read

- autobuild/steps/TADL-contract.md
- autobuild/SPEC.md: Q41.1026 and Q41.1028 (lines 384 to 407), "KPIs of this track", "Decisions taken by
  default", "Screens for later" (408 to 474)
- the earlier reports by one command, not whole:
  `grep -nE -A4 '^[-*` ]*(STATUS|Verify|Open points|Unconfirmed shapes|Not confirmed|Spec differs|Fable owed|Rule 14|Deviations|Changed after the full run):' autobuild/reports/TADLS*.md`
- packages/ads-wire-linkedin/src/notes.ts, adapter.ts, constants.ts
- the shape to follow: docs/ARCHITECTURE.md `## 6h. Purchasing library (track T17P)`; docs/BUILD_REPORT.md
  `## Final build, track T17P`; docs/HUMAN_TODO.md `## Advertising (part 41): applications with the platforms`
- docs/DECISIONS.md, the section `## Final build, track TADL`; autobuild/CHAIN_C.md differences 5, 8 and 9

## Owns

- Added sections or lines in docs/ARCHITECTURE.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md,
  docs/DECISIONS.md; THIRD_PARTY.md only if a step copied a file and its row is missing
- what the measurements write themselves: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json

## Do not change

- packages/**, tools/**, apps/**, e2e/**, root files, every line another track wrote. A failure is reported
  (`STATUS: BLOCKED`, the command and the last thirty lines), not repaired here.

## Interfaces

0. The history must be whole: when `git rev-parse --is-shallow-repository` prints `true`, run
   `git fetch --unshallow origin` first (the frozen-contract check and the comparison with `origin/main` need it).
1. `pnpm check:licences`; `THIRD_PARTY.md` has a row for each copied file (expected: none).
2. `node autobuild/steps/tadl-checks.mjs tests results-generated.test.ts parse-never-throws.test.ts`, `kad14` and `limit`: the lines `KAD14 28 of 28`, `Plain personal data
   in a request: 0 of <n>` and `Exceptions of parse: 0 of 5000`.
3. `pnpm kpi:k6 --gate`, in the background (about five minutes). The reading before: `git show <plan commit>:autobuild/kpi.json`,
   entry `K6` (plan commit: `git log --format=%H --grep='^autobuild: plan for erp-final-TADL' | tail -n 1`). The shell
   size must not have grown by the package (nothing imports it); say so with both numbers.
4. `node autobuild/steps/tadl-checks.mjs clean`: nothing imports the package, and no file was deleted since `origin/main`.
5. The full `pnpm verify` to its end: `node autobuild/steps/tadl-checks.mjs save TADLS15` (contract, section 1), and its
   `Verify:` line. It also covers what the reviews of earlier steps changed. Only documents
   change after it; the gate runs typecheck, lint and check again, and the track session the whole at closing.
   The spec names `pnpm accept:run --only verify,check:selftest --strict`; its `verify` suite is stopped at 1,000 s and
   a full run takes longer on this container, so your run to the end stands in its place and the gate runs
   `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. Write that as a `- TADLS15:` line in
   `docs/DECISIONS.md` (`autobuild/CHAIN_C.md`, differences 5 and 8; no limit raised, no test removed).
6. The documents, in plain English:
   - docs/ARCHITECTURE.md, a last section `## LinkedIn ads wire (track TADL)`: what `@erp/ads-wire-linkedin` is; its
     rule (builds and reads, sends nothing, one dependency); `wire.ts` as the shared copy; `wire`, `WIRE_NOTES`; where
     a helper lives; and what others must know: ids are bare numbers, `ctx.accountId` is our member's id for manager
     operations, `accountOf` and its null operations, a campaign and a paused ad group are created `DRAFT`, the order
     to start (campaign, ad groups, ads), a draft that cannot be deleted through the contract, 408 as `unknown`, job
     functions, seniorities and firm sizes filtered by the wire, places only as `urn:li:geo`, a lead form sent as
     `PUBLISHED` unconfirmed, disabled conversion rules left out, `maxResults` and how it was measured, `setBid`
     guesses the goal, `setEndDay`'s nested patch, `createConversion` covers existing LinkedIn campaigns only, empty
     pages with a cursor, a batch with nothing to send, 401 as `permission`, `truncated`, and that TADL2 adds
     `src/group-budget.ts` beside `wire`.
   - docs/ARCHITECTURE.md also gets the package's row in the table of `## 1. Components`
     (``| `packages/ads-wire-linkedin` | … | pure (browser and server) |``) and in the list of `## 2. Dependency rules` the line
     `ads-wire-linkedin -> (none)`.
   - docs/HOWTO.md, a last section `## Move the LinkedIn wire to a new monthly version`: the pages to read again, the
     constants `apiVersion` and `apiVersionSunset`, fixtures first, `WIRE_NOTES`, `pnpm test packages/ads-wire-linkedin`, the live check.
   - docs/DECISIONS.md, under `## Final build, track TADL`: decisions 1 to 5 of the spec (version `202611`; `wire.ts` is the
     text after the formatter; `DRAFT`; the nested patch of `setEndDay`; `maxResults`, with the measured number), unless a
     step wrote the line already.
   - docs/HUMAN_TODO.md, inside `## Advertising (part 41): applications with the platforms`, two added lines:
     `- **41-TADL-1**` every shape with `confirmed: false`, checked with `node tools/ads/live-linkedin.mjs`, which
     TADL2 builds; `- **41-TADL-2**` the version ends on 16 November 2027 (HOWTO section), and the access rights to
     ask for: `rw_ads`, `r_ads_reporting`, `rw_organization_admin`, `w_organization_social`, `rw_conversions` (its
     page also asks for `r_ads`), `r_marketing_leadgen_automation` (a product to ask for separately); it belongs to
     the LinkedIn line **41-9** (the spec says 41-6, which is Meta's today).
   - docs/BUILD_REPORT.md, a last section `## Final build, track TADL`: what was built and that nothing changes for people
     yet; all steps TADLS01 to TADLS15 (with 03b and 07b) with status; commands and results; the four KPIs with target, reading and
     verdict; `Not verified` (no call to LinkedIn was made; the unconfirmed shapes; `pnpm test:e2e`, run at closing);
     `Deploy: nothing`.

The report has, each at the start of a line: `KAD14:`, `Plain personal data:`, `Exceptions of parse:`, `K6:` (before and
after), `Licences:`, `Deleted files:` (nothing), `Deploy: nothing` (no variable, no start-up check, no migration; no app
imports the package), `Fable owed:` (the steps TADLS04, 07, 07b, 08, 09, 11 and 12), `For the chain session:` (among them the two
texts of "Screens for later", which TADS or TADO writes into `autobuild/UI_DEFERRED.md`; the measured `maxResults`; every gap in
the contract the steps found) and the `Verify:` line.

## Done when

- `pnpm check:licences` passes
- `node autobuild/steps/tadl-checks.mjs tests results-generated.test.ts parse-never-throws.test.ts`, `kad14`, `limit`, `contract`, `scope`, `k6` and `docs` pass
- `node autobuild/steps/tadl-checks.mjs clean` passes, and the repository is not shallow
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 after the last document change
- **builder only**: `node autobuild/steps/tadl-checks.mjs save TADLS15` ends with exit 0, before the documents, and your
  report has its line `Verify: exit 0 in <s> s`. A reviewer runs neither it nor `pnpm kpi:k6`, also after a change: it
  runs the step's own checks and the three `--only` phases, and changes only documents
- the report has the lines above

## Out of scope

- Repairs of code; merging `main`, `pnpm test:e2e`, the archive and the closing message (the track session).
