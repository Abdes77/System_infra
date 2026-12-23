# TADSS19b · The command that stops a platform

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1117, Q41.1141. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1117 Q41.1141`

## Outcome

A staff member with access to the database can stop, start or seal a platform or everything, close the breaker and set the exposure
ceiling, with a second confirmation where harm is possible, and each use is in the staff audit log.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- tools/staff/owner.mjs lines 1 to 260 and tools/staff/test/owner.test.ts lines 1 to 80 (a staff command: arguments, target, audit
  row)
- packages/server-admin/src/audit.ts (`staffAudit`)
- packages/db/migrations/platform/{4117_ads_platform_state,4119_ads_routes}.sql

## Owns

- packages/server-admin/src/advertising/switch.ts and its line in src/index.ts; tools/ads/platform-switch.mjs,
  tools/test/ads-platform-switch.test.ts
- package.json: the script `ads:switch`

## Do not change

- tools/ads/manager-*.mjs (TADH's).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `pnpm ads:switch -- <command> --staff <email> --reason <text> [--platform <p>|all] [--target dev|test|e2e]`; commands `show`,
  `stop`, `start`, `seal`, `unseal`, `close-breaker`, `exposure --usd <whole dollars>|none`. `--staff` must be an active staff user;
  without `--reason` nothing but `show` runs.
- **The whole of it is one function that `packages/server-admin` can import**, `platformSwitch(tx, { staffId, command, … })` in
  `packages/server-admin/src/advertising/switch.ts`: it checks, writes, wakes and audits in the caller's transaction and answers `{
  changed, before, after, woken }` or a refusal code. `tools/ads/platform-switch.mjs` only reads arguments, finds the staff user,
  opens the transaction and prints. TADO's procedures call the same function.
- `stop` and `start` wake every **active** tenant with a live route on the platform (for `all`: on any) for `watch`; each tenant's
  own watchdog writes its pauses. In the same transaction, in one statement (not `ads_due_put` in pages of 100, as Q41.1141 says;
  TADO) by the rule of `ads_due_put`: the earlier time, `woken = true`. **The largest exposure first**: the time is now less rank ×
  1 ms, ranked from the smallest up by **the greater of `worst_usd_cents` and the hint `budget_usd_cents`** (TADSS05b), a tenant
  without a row counted as the smallest. No tenant table is read. The wake comes first, the row of `ads_platforms` last, then the
  audit row: a claim needs the row `all`. The command says how many.
- **`seal` means that nothing at all is sent, pauses too.** While any live route of kind `account` exists on that platform it is
  refused unless `--while-running` is given; the refusal says what sealing does and that campaigns run on to their end day.
- **A live route** is one with `released_at is null and not kept_closed`: a route given back, and one kept after a managed account
  was closed, count for neither command.
- `close-breaker` also clears one opened for ever. `exposure none` means no managed spending.
- One transaction per command with its row in `platform.staff_audit` (action `advertising.platform.<command>`, target the platform,
  before and after). Repeating a command changes no stored value, `updated_at` and the time of the first stop included, and says so;
  **a repeated stop still wakes the tenants again**. Exit 0, 1 with a code, 2 for bad arguments. It prints no tenant's name.

**From the finished steps (23 December 2026, chain C):**

- Show in the state command how much of the exposure belongs to closed tenants (review of TADSS05b): their rows stay in the sum until the tenant is deleted and take room from the others.

## Done when

- the wake: 300 tenants with different exposure are handed out largest first by `ads_due_tenants`, one with connected accounts only
  and a large hint before a small managed one; a repeated stop leaves the row as it was and wakes again; its rows equal those
  `ads_due_put` would write for the same times; a fault after the wake leaves neither wake nor stop; a closed tenant is not woken
- `ads-platform-switch.test.ts` in a scratch database of its own (contract section 4), never the shared one: each command, its audit
  row, repetition, a platform and `all`, an unknown staff user, the refusal of `seal` and its flag, only a released and a
  `kept_closed` route on the platform: `seal` runs without the flag and `stop` wakes nobody, due rows of three tenants, bad
  arguments
- `free` passes
- `node autobuild/steps/tads-checks.mjs tests tools/test/ads-platform-switch.test.ts` passes, and so do the other commands of the
  plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS19b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS19b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Procedures and screens for the same (TADO). The claim reading the state (TADSS15c), the seal at the door (TADSS19c).

## Review

By an agent that did not see the work, on Opus at high effort. Run each command against a scratch database and read the rows; try to
seal by mistake. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS19b | second look at the stop, seal, breaker and exposure command (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS19b'` |
```
