# Plan review of track T19W (chain B, server side only)

## Scope

`docs/DECISIONS.md`, the last two lines: this run builds only the server side of the track (old
T19WS03, T19WS04, the API part of T19WS07, documents and acceptance). Old T19WS01, T19WS02,
T19WS05, T19WS06, the workspace sign-in page text and `e2e/workspace/workspace.spec.ts` wait with
the screens (`autobuild/UI_DEFERRED.md`, rows unchanged). No migration, no online step, no browser
test, no `minPassed` raise.

| New step | Old step | Build | Review |
| --- | --- | --- | --- |
| T19WS01 Host alias, open routes, staff gate | T19WS03 | opus, high | opus, high (independent; owed to Fable) |
| T19WS02 Sessions and hand-offs on the workspace host | T19WS04 (without the page text) | opus, high | opus, high (independent; owed to Fable) |
| T19WS03 K1 case 11, its self-test fault, the repairs (integrate) | T19WS07 (API part) | opus, high | opus, high (independent, whole track; owed to Fable) |
| T19WS04 Frozen clauses tenancy §6.1, §4.4, §7 and the record line | T19WS04 (contract part) | sonnet, high | opus, high (independent, frozen contract; not owed) |
| T19WS05 Documents | T19WS09 (server part) | sonnet, medium | none (checks) |
| T19WS06 Acceptance run, by the gate | T19WS08 (part 1) | haiku, low | none |
| T19WS07 Build report | T19WS08 (part 2) | sonnet, medium | none |

`plan.models` is haiku, sonnet and opus: no agent runs on Fable (`autobuild/CHAIN.md`, "Fable reviews
wait for the owner"), the retry ladder included. The three reviews the spec gave Fable carry their
`FABLE_OWED.md` lines in the briefs of T19WS01 to T19WS03.

## Spec names mapped to the code (the code is right)

- "the frozen `resolveTenant(tenantHost)`": `resolveWorkspace(tenantHost)` of
  `packages/server/src/domain.ts`, the wrapper over `resolveTenant` that every hostname lookup of
  `@erp/server` uses.
- "the tenant-state stage": there is no separate stage; the runtime is read inside `rpcStage`
  through `RuntimeReader` (`middleware/tenant-state.ts`, `paymentAwareReader` in `app.ts`), which
  only `/api/rpc/*` consults. For "404 on every route" the staff gate is a stage right after the
  host stage, before `usageStage`, on the same reader instance.
- "`createApp({ routes })`": `createApp(deps: AppDeps)`; the option is `AppDeps.workspace`.
- "email code, password and authenticator where part 5 built them", "passkey and social hand-off":
  the client instance on main has email code only (`emailAndPassword` disabled, no authenticator,
  passkey or social plugin). Hand-offs of any kind answer 404 on the workspace host.
- `auth.session.host`: the session's `host` field set by the session hook of `auth/instance.ts`;
  `AuthSession` does not carry it yet (T19WS02 adds it). The sign-in instance learns the alias
  through a new `AuthDeps.workspace`, one instance per app.
- "tenant number one": any tenant whose runtime features hold `staff` (an override only).
- "K1 census names": the census counts tables, procedures and jobs by title prefix; case 11 adds
  none of them, so its titles start `part 19 case 11: ` like the `part 14 case …` cases.

## Answers to `node autobuild/ab.mjs validate`

- "no step of kind harden": the security pass of this track is the independent opus-high review of
  each of T19WS01 to T19WS04, T19WS03's whole-track review, K1 case 11 and its planted self-test
  fault; a separate harden step would read the same small diff again.

## Risks

- **Verify time.** `pnpm verify` ran in about 680 s on recent tracks against the owner's limit of
  1000 s (`verify_timeout_s`, never raised by a track), and this track adds two test files and an
  isolation file. Builders run verify in the background with polls of at most 270 s. If verify
  times out inside the acceptance run, T19WS06 reports BLOCKED with the seconds and the tail; the
  limit is a chain-level matter.
- **One acceptance run.** `ab.mjs` runs a step's checks after the builder and commits the working
  tree with `git add -A` when they pass, so T19WS06's gate check is the only acceptance run (about
  an hour) and its output files are committed with the step; its builder only confirms the machine
  is clean. A failing run is retried like any check (one immediate rerun, then a new attempt).

## Round 1 (critics: completeness and architecture on opus at high in place of Fable; step design on opus at high; cost on opus at high)

| Item | Finding | Applied |
| --- | --- | --- |
| A | No Fable tier in `models` | Applied: `["haiku","sonnet","opus"]`, `max_attempts` 4. |
| B | `verify_timeout_s` 1000; verify in the background | Applied: 1000; the briefs of T19WS01 to T19WS03 run typecheck, lint, check and the named tests in the foreground first, then verify in the background with polls of 270 s. |
| C | Only `/api/health` of the open routes, no Stripe webhook on the workspace host | Applied to T19WS01: the real open list (`health`, `cron`, `email-events`, `inbox-hooks`) is named, the others and `POST /api/auth/stripe/webhook` answer 404 (in `app.ts`, allow-list untouched) and are tested; `/api/hooks/:hookId` is listed as a staff-gated host route; the DECISIONS line asks which open routes are served. |
| D | Validation on `normaliseHost`; platform addresses; collision with a tenant | Applied to T19WS01: throws on blank, malformed, equal, `platformAppHost()`, `admin.<APP_DOMAIN>`, `ADMIN_HOST`, `APP_DOMAIN`; a workspace host that is a tenant's address answers 404, tested; test hostnames outside `TENANT_DOMAIN`. |
| E | `TenantInfo.host` normalised; one normaliser | Applied to T19WS01. |
| F | Host-route, usage and order tests | Applied to T19WS01: files, hooks, manifest and branding colours 404 without `staff`, no usage written, gate before `usageStage`. |
| G | `overrideFeatures`, one `setFeature`, no `deps.auth` in host.test.ts | Applied to T19WS01 (and reused in T19WS02, T19WS03). |
| H | `vi.stubEnv`; grep over non-test sources and every read form | Applied: briefs forbid writing `process.env.WORKSPACE_*`; the check in T19WS01 to T19WS03 is a Node walk of non-test sources under `packages/` and `apps/` that fails on the names anywhere outside comments (bracket access and destructuring included). |
| I | Hand-offs 404 on the workspace host | Applied to T19WS02: `routes/handoff.ts` in Owns; both kinds tested; the token is not spent. |
| J | `get-session` null for a foreign session on the alias instance | Applied to T19WS02, with a test. |
| K | Workspace session refused on B's host and `app.<domain>`; alias instance at another host gives tenant null | Applied to T19WS02. |
| L | One JSON run for the workspace folder | Applied: one check asserts host ≥ 14 and session ≥ 12. |
| M | Contract step: `skip_verify` plus `pnpm check` | Applied to T19WS04. |
| N | Contract after integration; fixed §6.1 wording; §7 sentence; §4.4 wording; no BLOCKED clause; no FABLE_OWED line | Applied: the contract is now T19WS04, after T19WS03 (renumbered); the §6.1 sentence is fixed word for word and checked; §7 sentence and the CONTRACT line naming §7 are checked; §4.4 says only a staff-workspace deployment may set the option, none exists, only `/api/health` before the host stage, no hand-offs; the FABLE_OWED line was removed. |
| O | Record reads through `crmWorkspace()` and a named tenant procedure | Applied to T19WS03. |
| P | `workspace-host` fault in `faults.ts` and the self-test | Applied as required, not optional: T19WS03 adds it, `faults.ts` and `tools/kpi/k1-selftest.mjs` are unprotected for it alone, and `pnpm kpi:k1:selftest` is a check (timeout 5400 s). |
| Q | Owns `routes/handoff.ts`, `routes/index.ts`; duplicate check removed | Applied to T19WS03. |
| R | Two more residual risks in the THREAT_MODEL row; no review | Applied to T19WS05: egress guard and same-site/no `__Host-` named and checked (`egress`, `__Host-`, `§6.2`); `review: null`, because its checks prove every name, risk and the added-lines rule, and T19WS07 reads the documents again. |
| S | Acceptance after documents, nothing else running, verify-time risk, one run | Applied: `ab.mjs` commits the gate's output, so acceptance is split into T19WS06 (the gate's run is the only run; the builder only confirms a clean machine) and T19WS07 (the build report from the recorded results); T19WS06 depends on the documents step; the verify-time risk is recorded above. |

Nothing was declined.
