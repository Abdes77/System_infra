# TADSS07b · The binding, and the package lines

- Mark: needs TADK and TADH. Exactly: from `@erp/ads`: `AdsPlatform`, `Change`, `ChangeAction`, `PlanCampaign`, `PlanAdGroup`; from
  TADH: `transport/wire-types.ts` and its byte test, `ADS_PLATFORMS`, the feature keys. Read what TADSS01 wrote in docs/DECISIONS.md
  ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1101, Q41.1103. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1101 Q41.1103`

## Outcome

The place every platform plugs into exists, one copy of the wire contract serves door and core, and the server may import the
kernel.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 2268 to 2286
- packages/server/src/advertising/transport/{wire-types,platforms,index}.ts and
  packages/server/test/advertising/transport/wire-types.test.ts
- .dependency-cruiser.cjs lines 155 to 185; packages/server/package.json (dependencies)

## Owns

- packages/server/src/advertising/binding.ts, core/objects.ts (the row type `AdsObjectRow` only), transport/wire-types.ts (it
  becomes one re-export)
- packages/server/test/advertising/binding.test.ts, contract-copy.test.ts (added), transport/wire-types.test.ts
- .dependency-cruiser.cjs (`T('ads')`, and `T('ads-text')` when it is in `main` without the line), packages/server/package.json,
  pnpm-lock.yaml

## Do not change

- Every other file of `transport/`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `binding.ts`: the interfaces of Q41.1103 word for word (`AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts`, `ApplyEnv`),
  `registerAdsBinding`, `adsBinding`, and `applyStep(step): ApplyStep`, a typed maker that checks `key`. `ApplyEnv.account` and
  `AdsObjectRow` are the row types of `accounts/rows.ts` and a new `core/objects.ts` type (all columns of `ads_objects`).
  `applyChange` is **not** here: TADSS10b.
- It throws at start for: two bindings of one platform; a `feature` that is no key of `FEATURES` or differs from `ADS_PLATFORMS`; a
  `wire.platform` or `connectorKey` that differs; `figureDays` outside 1 to 90.
- `transport/wire-types.ts` is `export type * from '../wire.ts';` with one comment. TADH's byte test becomes: the file is exactly
  that, and `wire.ts` is the contract file. Stronger, not weaker; a line in docs/DECISIONS.md says so.

## Done when

- `binding.test.ts`: each refusal; the simplest binding (no optional member) is accepted
- `contract-copy.test.ts` covers `wire-types.ts` and every wire package
- `pnpm test packages/server/test/advertising/transport` passes unchanged but for `wire-types.test.ts`
- `pnpm install --frozen-lockfile` and `pnpm check` pass
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/binding.test.ts
  packages/server/test/advertising/contract-copy.test.ts packages/server/test/advertising/transport/wire-types.test.ts` passes, and
  so do the other commands of the plan for this step: `node autobuild/steps/tads-checks.mjs contract`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS07b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS07b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `defaultStep` (TADSS09a), sending (TADSS10b).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the interface with Q41.1103 member by member, comments
included. A reviewer does not run the full `pnpm verify` (contract section 1).
