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

- tools/ads/platform-switch.mjs, tools/test/ads-platform-switch.test.ts
- package.json: the script `ads:switch`

## Do not change

- tools/ads/manager-*.mjs (TADH's).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `pnpm ads:switch -- <command> --staff <email> --reason <text> [--platform <p>|all] [--target dev|test|e2e]`; commands `show`,
  `stop`, `start`, `seal`, `unseal`, `close-breaker`, `exposure --usd <whole dollars>|none`. `--staff` must be an active staff user;
  without `--reason` nothing but `show` runs.
- `stop` and `start` write the row and then make every tenant with a live route due for `watch` (`ads_due_put`, pages of 100): each
  tenant's own watchdog writes its pauses. The command says how many.
- **`seal` means that nothing at all is sent, pauses too.** While any live route of kind `account` exists on that platform it is
  refused unless `--while-running` is given; the refusal says what sealing does and that campaigns run on to their end day.
- **A live route** is one with `released_at is null and not kept_closed`: a route given back, and one kept after a managed account
  was closed, count for neither command.
- `close-breaker` also clears one opened for ever. `exposure none` means no managed spending.
- One transaction per command with its row in `platform.staff_audit` (action `advertising.platform.<command>`, target the platform,
  before and after). Repeating a command changes nothing and says so. Exit 0, 1 with a code, 2 for bad arguments. It prints no
  tenant's name.

## Done when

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
