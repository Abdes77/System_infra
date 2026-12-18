# Plan review of track T05

## Round 1 (17 December 2026)

Findings sent by the orchestrator, from the three critics (all run on Opus at high; Fable runs
nothing until the owner says so). Each was applied unless marked otherwise; the choices are lines
"T05 plan review round 1" in `docs/DECISIONS.md`.

| # | Finding | Outcome |
| --- | --- | --- |
| A | `verify_timeout_s` 1000; the track waits for TVSP | Applied: 1000; T05S01's brief says the orchestrator starts only after TVSP is merged and what to report if verify still exceeds 1,000 s |
| B | `models` without fable | Applied: `haiku, sonnet, opus`; DECISIONS line for the departure from "four tiers" |
| C | `max_attempts` 3 | Applied |
| D | Missing dependencies | Applied: T05S08a/b, T05S09, T05S13 on T05S05; T05S10 on T05S07; T05S11 on T05S06 |
| E | T05S16 depends on T05S14 only, ordered after T05S15 | Applied: T05S16 depends on T05S14b. Checked in `ab.mjs`: `pick` takes the first unfinished step in plan order, so T05S15 runs before T05S16; a blocked T05S15 no longer skips T05S16, which then writes "acceptance not run" |
| F | Drizzle schema, release-order test, K4 claims | Applied: T05S02 owns `schema/auth.ts`/`staff.ts`, runs `schema.test.ts`, adds `signin-release-order.test.ts`; T05S05 tests the old `handoff_create` hand-off in new code and gates on `kpi:k4 --gate`; Q5.3 text and T05S16 no longer credit K4 with the release mix |
| G | Opus review of the sonnet policy step checks every case | Applied in T05S03a; T05S14b may add, never loosen, cases in `signin-policy.test.ts` |
| H | Seam instead of `vi.mock`; one two-factor helper; §7 sentence to T05S04 | Applied: `deployedMethods(env, built)` plus `AuthDeps.builtMethods`; `widenTwoFactorAfter` in `packages/server/src/auth/two-factor.ts`, used by T05S03b and adopted by the staff instance in T05S10 with `isTenantMember`; lines 113-127 cited; "Sessions last 30 days" moves to T05S04 |
| I | A grep per named isolation case | Applied: T05S02 (15, 16), T05S03b (10), T05S05 (6-9), T05S06 (2-5, 14), T05S08b (11, 12), T05S11 (13); T05S14b checks all |
| J | Takeover title convention and counts | Applied: `takeover: <group>: <row>`; password 6 (T05S07), second-factor 5 (T05S08a), passkey 8 (T05S09), google 13 and microsoft 2 (T05S13), staff 1 in `packages/server-admin/test/auth/passkey.test.ts` (T05S10); T05S14b checks all; KS1 and `signin:takeover` count both files |
| K | Name every new test file | Applied: explicit paths in each step's test check (`signin-routes`, `two-factor-widen`, `signin-release-order`, `signin-pending`, `signin-account`, `me.test.ts`, the staff files) and `test -f` for the isolation entry files |
| L | Protect KPI-carrying tests | Applied: `signin-routes` from T05S04, `signin-session` from T05S04i, `signin-handoff` from T05S06 |
| M | Split T05S08; totp-removal rule | Applied: T05S08a and T05S08b, both opus/high with the independent review. Rule chosen: start-up warning plus RUNBOOK line, pinned by a test that R-A is not bypassed. Keeping the challenge routes open instead was rejected because it changes frozen tenancy §7.1 condition (c) |
| N | Integrate step covers plan checks; passkey L2 fallback | Applied in T05S04i and T05S09 |
| O | SQL apply-policy vs TS `satisfies` table test | Applied in T05S06 |
| P | Real Q5.10 flow with a passkey | Applied in T05S09 |
| Q | Account readers | Applied: `packages/server/src/auth/account.ts` through the library adapter's `user_id` keys, `two_factor_enabled` via `auth_user_get`, no secrets; T05S02 builds `auth_two_factor_by_user` only if a route needs it, and always `auth_passkey_by_user` |
| R | Egress entry for the providers | Applied in T05S13 (checked with `egress-only.mjs`); the THREAT_MODEL row is written by T05S14a |
| S | Stand-in without review; localhost test; package allowed | Applied in T05S12 |
| T | Split T05S14 | Applied: T05S14a (harden, no code, no verify, threat-model section, findings, plan changes; FABLE_OWED line added) and T05S14b (repairs with the independent review and today's checks) |
| U | Long acceptance suites in the gate only | Applied: T05S15's builder adds suites and runs short checks; the BUILD_REPORT section and the report lines moved to T05S16 |
| V | Gates: targeted browser specs; no directory-wide contract/auth runs | Applied; all named specs exist (`e2e/signin.spec.ts`, `picker`, `support`, `signup`, `admin/signin`). One targeted frozen-test run kept in T05S03b (`test:contract .../auth-routes.test.ts`, the file that step changes); the full `pnpm test:contract` stays in T05S15's gate |
| W | T05S16 docs only; RUNBOOK section check | Applied: `skip_verify` with `pnpm check` (the script and `skip_verify` both exist); the check reads the named section and requires `AUTH_SECRET`, `APP_DOMAIN`, `passkey`, `SIGNIN_METHODS`, `totp` in it |

Rejected: nothing. The one partly changed item is M, where the second option was chosen and the
reason recorded.

### Remaining validate warnings

- "the last step should be kind accept": the documents step T05S16 comes last by the owner's order
  for this track (acceptance run, then the documents that describe what is built), and it reads the
  readings T05S15's gate recorded.
- "milestone M2 has 10 steps but no integrate step": T05S14a (kind `harden`, first step of M3)
  carries M2's integrate duty: it reads every flow and review and lists `Plan changes needed:` for
  the remaining briefs and checks before any repair runs.
