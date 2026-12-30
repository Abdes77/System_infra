# TADMS06b · The extras port and the tie to the kernel; leaving, the order (TADMS23c); the look at closed accounts (TADMS24a)

- Mark: second free half (contract section 6, point 29). It uses TADK and TADH, which is in `main`, and nothing of TADS or TADY: no
  name, table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- **One step in three parts** (contract section 1), closed with one report, one full run and one gate. What the parts TADMS23c and TADMS24a
  are stands in their own briefs, `autobuild/steps/TADMS23c.md` and `autobuild/steps/TADMS24a.md`: outcome, reading, rules, "Done when"
  and review hold as written there, but the checks of the plan, `scope`, `save` and the report carry the id TADMS06b. The rest of this
  brief is the part TADMS06b.
- Requirements: Q41.1206, Q41.1203, Q41.1250, Q41.1251, Q41.1252, Q41.1261. Print them in full: `node autobuild/steps/tadm-checks.mjs req
  Q41.1206 Q41.1203 Q41.1250 Q41.1251 Q41.1252 Q41.1261`.
- Beside: every step of its wave (contract section 6, point 29)

## Outcome

What a platform can do beside the common wire has one place to be registered, and our table of platforms cannot drift from the
kernel's list.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.14 6.22
  6.29 7.rules 7.extras 7.deposit-match 8`
- with `req`: Q41.1206, Q41.1203
- `packages/server/src/advertising/transport/wire-types.ts` (`WireOperation`, `Page`, `Paged`, `WireRequest`); `CAPABILITIES` in
  `packages/ads/src/capabilities.ts`; `packages/ads-wire-tiktok/src/transactions.ts` (the type as the wire writes it, only to read)
- `packages/server/src/advertising/managed/{rules,deposit-match}.ts`

## Owns

- `packages/server/src/advertising/managed/{extras,rules,look-times}.ts`
- `packages/server/test/advertising/managed/{extras,rules,look-times}.test.ts`
- part TADMS23c: `packages/server/src/advertising/managed/leave-rules.ts`,
  `packages/server/test/advertising/managed/leave-rules.test.ts`
- part TADMS24a: `packages/server/src/advertising/managed/watch-rules.ts`,
  `packages/server/test/advertising/managed/watch-rules.test.ts`
- `packages/server-admin/test/cron/parts.test.ts`, `packages/server-admin/test/export-delete/ads-lifecycle.test.ts`: no route of the first
  runs the real lifecycle tick over the shared database, and the second does not depend on such a tick

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `ManagedExtras` word for word, with the fifth operation `listLinkedIdentities` (contract section 6, point 22); `listTransfers`
  answers `TransferEntry` of `deposit-match.ts`, `transfer` included (contract section 6, point 14), instead of a second type.
  `WireIdentity` stands in TADS's copy of the contract file and is not there yet: the fifth operation answers `LinkedIdentity { id:
  string; name: string }`, a type of ours that the wire's answer fits. TADMS01 checks it against the merged file; nothing is copied
  `managedExtrasOf(platform)`; a reset for tests that throws outside `APP_ENV=test`.
- Two registrations of one platform throw. `mayUse(platform, name)`: `name` is one of the names of ours. `moveBalance` and
  `closeAccount` of a platform that registered no `targetOf`, or no extras at all: `not_available`, whatever its wire has; every
  other extra that is there stays usable.
- `rules.ts`: `PLATFORM_RULES` `satisfies` a record over the kernel's `AdsPlatform` without `amazon`; a test compares `identity`
  with `CAPABILITIES[p].managed.needsIdentity` and the balance with `hardLimit`, and names a difference instead of hiding it.
- **`millis` and `millisOrNaN` of `look-times.ts`** (review of TADMS16c, low) refuse a day or an hour that does not exist: the
  text must be the instant it is read as. Their callers stay as they are.
- `@erp/ads` may be imported since TADMS05d; `package.json`, the lock file and the rule of imports are not touched here.

## Done when

- `extras.test.ts`: twice registered, missing `targetOf`, each member absent; the member names in
  `packages/ads-wire-tiktok/src/transactions.ts`, read as text, are those of `ManagedExtras`
- `look-times.test.ts`: `2027-02-30T00:00:00Z`, `2027-02-29…`, `2027-13-01…` and `…T24:00:00Z` throw in `millis` and are NaN in
  `millisOrNaN`; `2028-02-29…` and an instant with one, three or six digits after the point are read as before
- `rules.test.ts` still passes, with the comparison added
- everything under "Done when" of the briefs TADMS23c and TADMS24a
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/extras.test.ts packages/server/test/advertising/managed/rules.test.ts
  packages/server/test/advertising/managed/look-times.test.ts packages/server/test/advertising/managed/leave-rules.test.ts
  packages/server/test/advertising/managed/watch-rules.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS06b`
  exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a worktree (contract section 3) you do not run `save`**: the
  orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS06b --report` when your work is joined. Only when you are told
  to work on in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS06b` yourself, last, and copy its line
  `Verify: exit 0 in <s> s`

## Out of scope

- Who calls the extras (TADMS09); TikTok's registration (TADT2). `readBilling?` and `linkBilling?` (Google): TADG2 adds them, they
  go through the tenant's door and are no names of `askManager`.

## Review

By an agent that did not see the work, on Opus at high effort. Can a money operation be reached for a platform that cannot say whose
account a request names? A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS00: `rules.ts` now has `MANAGED_PLATFORMS`; add there, do not make a second list.
