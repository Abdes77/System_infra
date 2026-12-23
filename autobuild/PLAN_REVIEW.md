# Plan review of track TWS1 (23 December 2026)

Three read-only critics (Opus, high): A completeness and architecture (14 findings), B step design (15),
C model, effort and cost (15). Every finding below is accepted unless it says otherwise.

## Round 1

### Whole plan
- C1 MUST: `models` in plan.json without `fable` (the ladder and the third review would reach it).
- B14 SHOULD: steps that share a file run one after another; the runner builds one step at a time in any case. State it in the plan; add no dependency that is not real.
- C5 MUST: S12 depends on S10 only, S11b on S10 only (a missed speed target must not drop the attack review); the order in the list stays.

### S01
- B4 MUST: own and change `packages/api-contract/test/contract.test.ts` (201-264 pins the ordered key list), `packages/server/src/testing.ts` and `packages/server/test/billing/support.ts` (exclusion lists: add `!key.startsWith('sites.')`); the contract test in the gate and in Done when.
- B7: gate adds `packages/db/test/platform`, `packages/db/test/domain-safety.test.ts`, `packages/db/test/reserved-subdomains.test.ts`, `packages/server/test/custom-domains-safety.test.ts`, `packages/server/test/domains`, `packages/server/test/signup/founder.test.ts`.
- B8: own `packages/server/test/isolation/world.ts`: `platform.site_domains` in `fingerprint` (2013) and a seeded website name of tenant B.
- C12: `git grep -l portal_domain -- packages tools docs/contracts` instead of the printing search.

### S02
- A1/B1 MUST: BEFORE ROW triggers run before the row-security check, so `packages/db/test/contract/sql-isolation.test.ts` (125, 128) and `packages/server/test/isolation/tables.test.ts` (117) must still see exactly 42501. Settled: EVERY refusal is raised with `errcode = '42501'` and a stable word as its message (as `4531_payments.sql` of TWS9 does); S07 maps by message, not by SQLSTATE. Name the two cases; the frozen test is not touched.
- A2/B2 MUST: `set search_path = pg_catalog, pg_temp`, every type qualified (`pg_catalog.uuid`), no backslash; the pattern is `0255_records_guard_qualified_types.sql`, not 0250; `packages/db/test/security` in the gate and in Done when.
- A3/B3 MUST: under the site lock the approvals trigger refuses `withdrawn` for the version `live_approval_id` points to (own word `SITE_VERSION_LIVE`; S07 maps it to `site_version_live`). The race case reworded: withdrawal against yes: exactly one succeeds. Flag first: the pointer is refused. Pointer first: the flag is taken and the site stays online (TWS12, Q45.1204).
- A9: name the foreign keys: versions, approvals, flags to `sites`; approvals and flags `(tenant_id, version_id)` to `site_versions`; none cascades; none for `based_on` and `site_previews`. Race case: deletion of a version against a yes.
- A10: under the site lock `at` is the greater of `clock_timestamp()` and the site's latest `at` of approvals and flags plus one microsecond; case with a planted future row.
- A12 (second half), accepted: the approvals trigger refuses a `yes` when `current_user` is `erp_admin` (staff never say yes).

### S03
- B5 MUST: item 6 (connections cap, statement limit in `@erp/db`) becomes its own step TWS1S03b with its own review, depends on nothing of the resolver, needed by S08b. It keeps the default behaviour of every other app unchanged. A11: the cap counts open connections, idle ones too; idle pools are ended to make room; a nested transaction neither waits for a second place nor deadlocks (`placeHolder`), with a case. B6: its gate adds `packages/db/test/security/F-10-statement-timeout.test.ts`, `ping-cancel`, `held-conn`, `tenant-work`, `packages/db/test/hosting`.
- A4 MUST: the nesting rules of `sitesDomainProblem()` apply only where `refusalApplies()` (as `portal/domain.ts`); "missing" and "no hostname" always; `resolveSiteHost` does not refuse names under `appDomain()`; a case with `APP_DOMAIN=localhost:3000`, `SITES_DOMAIN=sites.localhost:3103`.
- A5 MUST: a host of kind `custom` without `sites.domains` is `off` (`why: 'feature'`), as `portal/state.ts`; `mainHost` falls back to the free address; gate cases for both. S04's recheck job must not leave such a name unchecked and holding the name for ever: say what it does.
- A6 MUST: feature and stage are kept at most 20 s in this gate, by an optional TTL argument of `runtimeReaderWith` (default unchanged; the file in Owns); DECISIONS line. Host 30 s, switch 10 s, pointer 10 s as in the spec, but the whole path must fit 90 s with the network's 60: check the host's 30 s too.
- A14: the gate calls `setTenantWorkLimit(tenant.id, tenantWorkSettingsOf(...))` right after the runtime is read and before the first transaction, as `portalStateStage`; a case.
- B13: the `SiteRef` type proof is in S06, not S08.

### S04
- C13: `suggestSubdomain` in `apps/client/src/views/signup/rules.ts:10` is the pattern, not an import; marks (`\p{M}`) are removed before the hyphen rule ("Müller" is not `mu-ller`).
- B9: own `packages/server/test/domains/hosting.test.ts`. B10: `audit` of `custom-domains.ts` is exported and used; the job gets the surface by registration, no import cycle, no second `audit`.

### S05
- B11: TypeScript signatures for every seam the spec does not type (`cutLanding`, `onConsentBack`, `eraseSitePerson`, `onSitePersonErased`, `fakeVisitors`). B12: gate adds `packages/server/test/jobs/registry.test.ts`, `packages/server/test/record-jobs/links-apply.test.ts`.

### S06 to S13
- C11 (S06): the merge check is the orchestrator's action between S05 and S06; the table shrinks to what S06 uses, the other names go to the briefs that use them.
- A12 (S07): `approveVersion` itself refuses `staffId !== null` and `userId === null`, proven in `yes.test.ts`. A8 (S07): `goBack` keeps the old live approval as previous only if it may still be used, else null; case with a flagged live version.
- B15 (S08a): split: `app/serve/pages/headers` and keeping; then `routes/assets/search` and previews; S08b depends on the second. A7 MUST: `/_s/i/` and `/_s/style/` get `Vercel-CDN-Cache-Control: max-age=60, stale-if-error=600`; an hour only for the shared script and fonts; a picture and a style address in KWS6. A13: previews neither read nor write the page memory; case. B13: `SiteSectionRef` type proof in Done when.
- C9 (S09): opus, high. It also says that `siteImages.add` decodes pictures in the client app (memory setting: goes to the Deploy line and `docs/HUMAN_TODO.md`).
- C10: ARCHITECTURE section written once, in the documents step.
- C7 (S11a): 3 to 10 steps a history, floor of 10,000 answers with 200 kept, the kinds of "off" side by side on different sites. C4 MUST (S11b): `taskset`, a quiet ratio and a control load as in TWS18S13; tune only when the control shows the code is the cause. C14: the vitest file tests judges, cache stand-in and arguments only, 20 s cap. C15: name `tools/bundle/report.mjs` and `tools/kpi/k3-compare.mjs`; the base build once per base commit.
- C8 (S12): KWS4 and KWS6 out of its gate; run by the builder only when a repair touched serving, store or a trigger. K2 stays.
- C2, C3, C6 MUST (S13): split into the suites, once (sonnet, no review, `skip_verify`, verify taken from the report line of one full run as TWS7S13a does, `pnpm accept:run --only test:e2e --strict`), then the documents (sonnet, opus review, light checks).

## Result

All of round 1 is applied (18 steps, no validation error). Narrower than written: "exactly one succeeds" (A3/B3) holds for a withdrawal against the pointer to that same yes; a new yes after a withdrawal is a new decision. A second round was not needed: every finding was settled in one way, checked against the code by the planning agent.
