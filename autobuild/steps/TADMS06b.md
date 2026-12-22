# TADMS06b · The extras port, and the tie to the kernel

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1206, Q41.1203. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1206 Q41.1203`.
- Beside: one at a time of TADMS07, TADMS11b, TADMS12b.

## Outcome

What a platform can do beside the common wire has one place to be registered, and our table of platforms cannot drift from the
kernel's list.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1206, Q41.1203
- `packages/server/src/advertising/wire.ts` (`WireManager`, `WireOperation`, `Paged`), `packages/server/src/advertising/binding.ts`
  (a registration that throws at start-up)
- `packages/server/src/advertising/managed/{rules,deposit-match}.ts`

## Owns

- `packages/server/src/advertising/managed/{extras,rules}.ts`
- `packages/server/test/advertising/managed/{extras,rules}.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `ManagedExtras` word for word; `listTransfers` answers `TransferEntry` of `deposit-match.ts` instead of a second type.
  `managedExtrasOf(platform)`; a reset for tests that throws outside `APP_ENV=test`.
- Two registrations of one platform throw. `mayUse(platform, name)`: a wire with `moveBalance` or `closeAccount` and no `targetOf`:
  these two answer `not_available`.
- `rules.ts`: `PLATFORM_RULES` `satisfies` a record over the kernel's `AdsPlatform` without `amazon`; a test compares `identity`
  with `CAPABILITIES[p].managed.needsIdentity` and the balance with `hardLimit`, and names a difference instead of hiding it.

## Done when

- `extras.test.ts`: twice registered, missing `targetOf`, each member absent
- `rules.test.ts` still passes, with the comparison added
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/extras.test.ts packages/server/test/advertising/managed/rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS06b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS06b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Who calls the extras (TADMS09a); TikTok's registration (TADT2).

## Review

By an agent that did not see the work, on Opus at high effort. Can a money operation be reached for a platform that cannot say whose
account a request names? A reviewer does not run the full `pnpm verify` (contract section 1).
