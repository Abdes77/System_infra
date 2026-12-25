# Plan review of track T12E

Three read-only critics on opus at high (completeness and architecture, which would have run on
fable: listed in autobuild/FABLE_OWED.md by the track session; step design; model, effort and
cost). Round 1 findings and what was done with each. The plan has 22 steps (T12ES01 to T12ES19,
with T12ES06, T12ES07 and T12ES12 split into a and b); `node autobuild/ab.mjs validate`: valid,
no errors, one warning (answered at the end).

## Round 1

### Applied

| # | Finding | Disposition |
| --- | --- | --- |
| 1 | T12ES07 too big | Split: T12ES07a shared core (identity.ts with `findOrCreatePerson` that never updates a found person, link codes, membership.ts, `createSsoSession`, the hook, `SECOND_FACTOR_METHODS`, the hand-off refusal, the `satisfies` line counting `sso` like `passkey` without touching `SIGNIN_SECOND_FACTORS`, tenancy §6.1/§6.8; unit tests) and T12ES07b (protocol, oidc, state cookie, routes, limiter, options route, oidc-flow test with a tenant requiring a second factor). Both opus high, section-12 review. T12ES08 needs 07b; T12ES11 and T12ES12b need 07a; T12ES12a/b name `findOrCreatePerson`. |
| 2 | T12ES06 mixes connections and policy | Split: T12ES06a (connections, disable handler) and T12ES06b (`sso` as a first factor, including the `LEGACY_POLICY` path and a unit case for a tenant holding `signin.sso` only; `policyOf` statement count). Both opus high, section-12 review. |
| 3 | T12ES12 too big | Split: T12ES12a (protocol on `directory_users`: errors, filter, list, patch, discovery, token gate, 429/413, protocol tests) and T12ES12b (provision.ts, member removal, deprovision test). Both opus high, section-12 review. |
| 4 | Dependencies | T12ES06a gains T12ES02; T12ES14 = [T12ES08, T12ES10, T12ES13]; T12ES19 gains T12ES18. |
| 5 | The stand-in is unreachable through the egress gate | T12ES02 adds `startIdpMock({ tls, publicBase: 'https://idp.test' })` with the `@erp/egress/testing` certificate and an oidc.test.ts case through `createTestEgress({ resolve, connect })`; named in 06a and 07b. T12ES01 adds `@node-saml/node-saml` (and `openid-client` if a tools test needs it) to the root devDependencies. |
| 6 | SCIM path outside `/api/*` | Served at `/api/scim/v2/*` (DECISIONS line in 12a); 1 MB entry in `bodyLimitOf` (app.ts in 12a's Owns); the base URL in ssoList (06a), HOWTO, directory.mjs and the T12ES19 checks. |
| 7 | The origin stage refuses the IdP's form post | T12ES08: one named exemption for exactly `POST /api/sso/saml/acs` (common.ts and app.ts in Owns), tests with the stand-in's origin and `Origin: null`; T12ES16 adds its threat-model row. |
| 8 | The dry-run count could count a session twice | T12ES03: `signin_sessions_sso_required` takes the policy arguments of `apply_policy` and counts only sessions `apply_policy` would keep; real run `apply_policy` then `sso_required`; one domain rule (after the last `@`) in SQL and TS; a body check compares `apply_policy`/`end_weak` of 1204 with 0501 plus `sso`. T12ES09's policy test has an overlapping session. |
| 9 | `sso_required` does not bite on later inputs | T12ES09: handlers of `sso.domain.verify` and `sso.connection.activated` run `signin_sessions_sso_required` (not a dry run, the caller's token kept); tested; their jobs get isolation entries. |
| 10 | Connection changes keep old subjects linked | T12ES06a: an identity-defining change deletes the connection's identities and link codes in the same commit and emits `sso.connection.disabled`; every transition out of active emits it; T12ES16 adds a harden row for each. |
| 11 | Role delegation bypass | T12ES06a (`defaultRoleIds`) and T12ES13 (`directoryMapSet` role targets) use the same role check as `members.setRoles`; DECISIONS line naming them as callers T12D must cover. |
| 12 | Feature keys | Domain procedures and `sso.domains.recheck` accept `signin.sso` or `signin.scim` (meta `core` plus one helper, because `meta.feature` is one key); `scimTokensActive` counts tokens only while the tenant holds `signin.scim`; tests for both. |
| 13 | SCIM deprovisioning robustness | T12ES12b: every `active:false` PATCH/PUT and DELETE re-runs all effects; platform membership removal and session end before the tenant commit; injected failure, retry, end state; `member.remove` through `recordChange`; tests assert `member.remove` and `member.add` rows naming the token. |
| 14 | SCIM rate limit spendable by bad tokens | T12ES12a: tenant budget counted only after `findScimToken` succeeds; a per-address limiter on 401s in front; 700 bad-token requests then a valid one succeeds. |
| 15 | Restore brings deleted SCIM users back | Deleted SCIM users become tombstone rows (`deleted_at`, added to `directory_users` in 1210) answering 404. The restore replay hook is not built (staff package): an open finding in autobuild/FINDINGS.md, a threat-model residual-risk line (T12ES16) and the runbook line "after a tenant restore, re-run provisioning from the IdP" (T12ES19). |
| 16 | Integration skips the link rule | T12ES17: the first SSO sign-in of a SCIM-provisioned person goes through `/api/sso/confirm` with the code from the test mailer ("a session without it is a defect to report, never a seam to repair"); effort high; the feature set named (`signin.sso`, `signin.scim`, `signin.policy`, `org.units`); the reviewer always writes the FABLE_OWED row or states `No repair in T12ES17.`; T12ES18 accepts either. |
| 17 | Isolation step unreviewed for repairs | T12ES14: section-12 review with FABLE_OWED row (in T12ES18's loop); four more cases (SCIM Groups of B, B's SAML metadata, the options route, SCIM discovery without a valid token); minimum 14. |
| 18 | Domains decide sign-in | T12ES05's review becomes section 12 (opus high), FABLE_OWED row, in T12ES18's list. |
| 19 | T12ES04 over-specified | Builder sonnet high (section-12 opus review kept); `warnSsoSecretsConfig()` in secrets.ts called from `start()` and `apps/client/server/hosted.ts`, and tested. |
| 20 | T12ES15's SAML metadata item builds code only the live test uses | Dropped (SAML is covered by the owner's line); T12ES15 review null; T12ES17's reviewer reads T12ES15's diff. |
| 21 | T12ES19 review cost | Review null; its checks prove the sections, names and that it removed nothing. |
| 22 | KS5 rows | Row 18 asserts exactly 401 on `/api/rpc` `me.get` on the platform address and B's host; the former row 4 is `KS5 control 1:`; a 19th refusal row (callback without the PKCE verifier); T12ES18's KPI_LOG line counts refusal rows only. |
| 23 | "No line removed" checks | T12ES17 compares `origin/main...HEAD`; T12ES19 counts only its own uncommitted diff (`git diff --numstat HEAD`), not CF-10's earlier edit. |
| 24 | `findings.mjs --schema` already fails on main | T12ES16 repairs T19A's one proof cell if main has not, with a DECISIONS line and a FINDINGS note. |
| 25 | Gate cost | Step checks keep only the step's own new test files, `test:contract` runs and KPI gates; folder re-runs that verify already does and isolation procedures/jobs runs next to `kpi:k1 --gate` removed; T12ES18 no longer re-runs the KS5, facts and SCIM tests nor `db:migrate`. |
| 26 | Verify time near 1,000 s | Each brief asks for about 15 s per new test file (one stand-in, one testApp in `beforeAll`); the esbuild fact S11 and the 601-request SCIM case are `*.slow.test.ts` files run by their step's check with `ERP_SLOW_TESTS=1`. |

### Not applied

| Finding | Why |
| --- | --- |
| A per-step check reading `.tmp/verify/vitest.json` to enforce test-time budgets | Fragile (depends on the reporter file of the last verify run and its layout); the briefs carry the time guidance instead, and verify's own limit catches the rest. |
| Waiting for TVSP2 before the track runs | Owner rule (CHAIN.md "Keep going"): a gate that times out is run again; limits are unchanged; no pause. |
| Unprotecting `packages/server-admin` to add restore replay hooks for the directory tables | Staff-only code stays in the staff packages and this track does not change them; recorded as an open finding, a threat-model residual risk and a runbook line (finding 15). |

## Warning answered

- "the last step should be kind accept": T12ES19 stays kind `docs`. The spec's step outline and
  CHAIN.md ("the acceptance run of the track, then the refresh of the documents") put the documents
  after the acceptance run, as TSET, T11D and TS9M did; the acceptance step T12ES18 is the last
  measuring step.
