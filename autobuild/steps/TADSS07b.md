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
- autobuild/steps/TADS-part-a.md (A: the types; B: what each binding uses)
- docs/design/part-41.md lines 2268 to 2286
- packages/server/src/advertising/transport/{wire-types,platforms,index}.ts and
  packages/server/test/advertising/transport/wire-types.test.ts
- .dependency-cruiser.cjs lines 155 to 185; packages/server/package.json (dependencies)

## Owns

- packages/server/src/advertising/core/refuse.ts
- packages/server/src/advertising/binding.ts, core/objects.ts (the row type `AdsObjectRow` only), transport/wire-types.ts (it
  becomes one re-export)
- packages/server/test/advertising/binding.test.ts, contract-copy.test.ts (added), transport/wire-types.test.ts
- .dependency-cruiser.cjs (`T('ads')`, and `T('ads-text')` when it is in `main` without the line), packages/server/package.json,
  pnpm-lock.yaml

## Do not change

- Every other file of `transport/`.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `binding.ts`: **the block of Q41.1103 is only the older half of the contract. The whole is that block plus every type of Q41.1519
  (Part A, `autobuild/steps/TADS-part-a.md`, A), word for word, comments too**: the added members of `AdsBinding` (`onError`,
  `namedAs`, `idsOf`, `findPlace`, `identityRefusal`, `identityNames`, `markerSettleMinutes`), `ErrorVerdict`, the added members of
  `ApplyStep` (`name`, `raises`, `readBack`, `confirm`, `whenFine`, `waitWhen`, `asset`, `carry`) and of `ApplyFacts` (`account`,
  `advertiser`, `joined`, `language`, `phones`, `carried`, `conversions`); with `AdsBinding`, `ApplyStep`, `StepDone`, `ApplyFacts`,
  `ApplyEnv`, `registerAdsBinding`, `adsBinding`, and `applyStep(step): ApplyStep`, a typed maker that checks `key`.
  `ApplyEnv.account` and `AdsObjectRow` are the row types of `accounts/rows.ts` and a new `core/objects.ts` type (all columns of
  `ads_objects`). `applyChange` is **not** here: TADSS10c.
- It throws at start for: two bindings of one platform; a `feature` that is no key of `FEATURES` or differs from `ADS_PLATFORMS`; a
  `wire.platform` or `connectorKey` that differs; `figureDays` outside 1 to 90.
- `transport/wire-types.ts` is `export type * from '../wire.ts';` with one comment. TADH's byte test becomes: the file is exactly
  that, and `wire.ts` is the contract file. Stronger, not weaker; a line in docs/DECISIONS.md says so.
- Two more members of `AdsBinding`, decided by the chain session: `pauseAfterFailedCheck?: true` (a failed check before a start
  pauses the campaign in the same transaction; TikTok sets it, LinkedIn must not) and `tieConversion?: WireOperation<{ adGroupId:
  string; conversionId: string }, { id: string }>`. All new members are optional.
- `core/refuse.ts`: `class AdsRefusal extends Error` with `code` and `field`, and `refuse(code, field?): ApplyStep`, a step whose
  `build` throws it. It is another thing than a `TypeError` with a `WireError` as cause, which is a wire's mistake.
- Start-up also throws for `markerSettleMinutes` outside 1 to 60 and for a `tieConversion` whose `effect` is not `change`.
- `@erp/ads-text` is in `main` when this is built: add `T('ads-text')` to .dependency-cruiser.cjs and the package to
  packages/server/package.json unless TADW did.

## Done when

- a binding with every new member and one with none are both accepted; a type test holds the names of all members of Q41.1103 and
  Q41.1519; `refuse` throws `AdsRefusal` with its code when it is built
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
