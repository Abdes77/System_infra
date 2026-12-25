# TADVS02B · [needs TADS] The switch for all tenants

- Mark: needs TADS (`platform.ads_platforms`, tools/ads/platform-switch.mjs).
- Requirements: Q41.2030. Print it: `node autobuild/steps/tadv-checks.mjs req Q41.2030`

## Outcome

Staff can switch off, for all tenants at once and without a deployment, that advertising events start workflows, or that the
public report answers; within 30 seconds the code can know it.

## Read

- autobuild/steps/TADV-contract.md; docs/DECISIONS.md, "TADV: names that differ from the spec"
- the migration that makes `ads_platforms`, and the platform function `ads_platform_state` with its typed method in
  packages/db/src/platform-api.ts
- packages/server-admin/src/advertising/switch.ts (`platformSwitch`, `platformSwitchOverview`: what a command does) and
  tools/ads/platform-switch.mjs (arguments and printing only), with their tests; docs/RUNBOOK.md, "Stop, seal or start advertising"
- docs/HOWTO.md, "How to add a definer function"
- packages/server/test/isolation-inputs/platform-api.ts lines 15 to 40 and the entry of `ads_platform_state`; its case in
  packages/server/test/isolation/platform-api.test.ts
- packages/server/src/middleware/runtime.ts (a value kept 30 seconds)

## Owns

- packages/db/migrations/platform/4193_ads_reach.sql; packages/db/src/platform-api.ts, contract.ts, schema/platform.ts where the
  table is listed
- packages/server/src/advertising/reach/off.ts (new)
- packages/server-admin/src/advertising/switch.ts and tools/ads/platform-switch.mjs (four commands), and the test
  tools/test/ads-platform-switch.test.ts (added cases; what is there stays unchanged)
- the pinned surface of the client role: `SURFACE` in packages/server/test/isolation/client-functions.test.ts,
  packages/db/test/client-role.extras.json, and one row `CF-8 (TADVS02B)` in docs/THREAT_MODEL.md (what an attacker with that role
  learns: two booleans of no tenant)
- packages/server/test/isolation-inputs/platform-api.ts, packages/server/test/isolation/platform-api.test.ts (one case);
  packages/db/test/ads-reach-switch.test.ts, packages/server/test/advertising/reach/off.test.ts (new)

## Do not change

- The migrations of TADS. What the commands that are there do (`stop`, `start`, `seal`, `unseal`, `close-breaker`, `exposure`, and
  any that TADI or TADC added), their texts and exit codes.

## Interfaces and what is settled

- 4193 adds `events_off_at` and `public_off_at` (`timestamptz`, null) to `platform.ads_platforms`; only the row `all` is read. It makes
  no table, so the fingerprint of K1 needs no entry. TADO's `setSwitch` will write these two names (Q41.1924): they stay as they are.
  `platform_api.ads_reach_off()` answers one row `(events_off boolean, public_off boolean)`, for `erp_client` and `erp_admin`;
  without the row `all` both are **true** (nothing known is treated as off).
- `reachOff(): Promise<{ eventsOff: boolean; publicOff: boolean }>` in `reach/off.ts`, kept in memory at most 30 seconds, one read
  at a time per process; a read that fails is thrown and not kept, so a job is run again and the report answers an error, never
  the figures. A test seam for the clock and the read, as `runtime.ts` has.
- The commands follow the form the tool has (**differs from the spec**, whose `--events-off` form the tool does not have):
  `pnpm ads:switch -- events-off`, `events-on`, `public-off`, `public-on`, each with `--staff` and `--reason`, one transaction with its
  row in `platform.staff_audit` (`advertising.platform.<command>`, target `platform:all`); repeating changes nothing, keeps the time of
  the first and says so; `show` prints both on the row `all`. They take no `--platform` (refused, exit 2) and mean `all`, as `exposure`
  does. They wake no tenant. A missing `--reason` is exit 2, an unknown staff user exit 1, as for every command.
- **SQL that writes `ads_platforms` stands in `switch.ts` alone** (TADO's rule, Q41.1920): the four commands are cases of `platformSwitch`,
  the tool only reads the arguments. An active staff user is all it asks; no permission is added (contract of TADO: `advertising.manage`
  is asked by its procedure).
- The function answers nothing of a tenant: its entry stands in `ACROSS_TENANTS` with a case of its own.

## Done when

- `ads-reach-switch.test.ts` in a scratch database: off, on, no row `all`, the client role cannot write the table; `off.test.ts`:
  at most one read in 30 seconds for 100 calls, a change seen after 30 seconds, a failed read not kept
- the tool's test: the four commands, their audit rows, repetition, missing `--reason`, `--platform google` refused, `show`; no command
  that was there touches the two new columns, and the four touch no other but `updated_at`
- `pnpm db:migrate` twice without a change; `pnpm kpi:k1 --gate` passes (it holds
  packages/server/test/isolation/platform-api.test.ts and client-functions.test.ts)
- `node autobuild/steps/tadv-checks.mjs tests packages/db/test/ads-reach-switch.test.ts
  packages/server/test/advertising/reach/off.test.ts tools/test/ads-platform-switch.test.ts packages/db
  packages/server-admin/test/advertising` passes
- `C needs`, `C scope`, the three `--only` phases pass; last `C save TADVS02B`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- Who asks `reachOff` (TADVS05B, TADVS06). A staff procedure or screen for it (TADO).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. The two rules for definer functions; what each caller does when the read fails; whether a command can
touch another column.
