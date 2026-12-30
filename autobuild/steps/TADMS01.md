# TADMS01 · Check what was merged

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1206. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1206`.

## Outcome

It is known, name by name, what TADS, TADK and TADH really gave, where it differs from the spec and from the briefs, that our
migrations work in both orders, and what else is in `main`.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6 8`
- autobuild/SPEC.md, "Where the track starts" to "Existing files the track edits"
- the exports and head comments of `packages/server/src/advertising/index.ts`,
  `packages/server/src/advertising/{core,limits,accounts,sync,changes}/*.ts`,
  `packages/server/src/advertising/transport/{index,accounts,fake,pacing}.ts`, `packages/ads/src/index.ts`
- docs/DECISIONS.md: `grep -n "^- TADS\|^- TADK\|^- TADH" docs/DECISIONS.md | grep -i "tadm\|managed"`; the lines on TADM in the
  archived reports of these tracks and in autobuild/specs/part-41/NOTES.md section 8
- `git diff --name-only origin/main...origin/claude/final-build-<track>` for tadp, tada, tadi, tadv, tady, tadt, where they exist

## Owns

- `docs/DECISIONS.md`: "TADM: names that differ from the specs"
- a shared list the merge broke (contract section 5), only to join both sides, each named under `Also changed:`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- A small script in `.tmp/` (deleted after use) imports each name of the table "What must be in `main`" and prints what is missing
  or has another shape. Its output is in the report.
- Check each of the points 1 to 9 and 13 (`sendManager` with `target`) of contract section 6: still so, or not, with the file and
  line.
- **What the second free half assumed** (contract section 6, points 29 and 32): `LinkedIdentity` fits `WireIdentity`; the places
  of `For TADMS01:` in `autobuild/reports/TADMS06c.md`; how TADS tells two changes of one day with the same content apart
  (`changeKey`, basis `runner`): say yes or no with file and line, and when no, under `Plan changes needed:` for TADS and
  TADMS16b, 19b, 23a. That `ctx.currencyDigits` of TADS comes from `@erp/money` alone. The places that take the clock of a handler
  are listed in the report under `Clock:`.
- **The binding** (TADS's step 07b, `packages/server/src/advertising/binding.ts`): the names there against the briefs. Nothing of ours is built on
  `capCounter`, `capTraits`, `CapReading`, `facts.cap`, its `limitMinor` or `waits: 'funds'` unless the merged code proves the rule about caps: say which.
- Whether TADS's claim still has its one list of checks that may only refuse (`changes/claim.ts`, TADSS15c), where TADMS19c adds a
  line.
- **Both orders of the migrations**: on the local databases ours ran first and 4110 to 4119 after them; in a scratch database made
  empty and migrated once, in number order. The catalogs of both are equal (`pg_dump --schema-only`, compared without order).
- The kinds of `platform.ads_due` hold `accounts` and `deposits`. If not, say it under `Plan changes needed:` with the file
  `4124_ads_due_kinds.sql` that TADMS13c must then add.
- Which of these are in `main`: TADT, TADY (nothing here needs it: contract section 6, point 38), `advertising/planner/` (TADA),
  `advertising/policies/` (TADP), `advertising/leads/` (TADI). If TADA or TADI is not: a line in `docs/DECISIONS.md` that begins
  `- TADMS01:` and leaves `registerWantedPlatforms` to TADA, and `pageProof`, `pageHolders` and `giveUpPage` to TADI.
- How a request of a simulated platform must look to pass the door, one line per platform (`transport/accounts.ts`, TADS's
  `test/advertising/sim/`).
- The table of files other tracks edit too, checked again. A name is missing and nothing does the same thing, or a behaviour of the
  claim, the guard or the transport differs: `STATUS: BLOCKED` with the exact text. Never write a replacement.

## Done when

- the report has `Names:`, `Differs:`, `Plan changes needed:` (brief and corrected sentence, or none), `In main:`, `Migration
  orders:`
- docs/DECISIONS.md has a line per difference
- `T` and `pnpm test packages/db` pass after the merge
- `needs tads tadk tadh` and `contract` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `pnpm test packages/db`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS01`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS01` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Names:`, `Differs:`, `Plan changes
  needed:`, `In main:`, `Migration orders:`

## Out of scope

- Code. TikTok's pages (TADMS01a did them).

## Review

By an agent that did not see the work, on Opus at high effort. Check ten names yourself, among them every one marked "differs", and
every line the step joined in a shared list. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADS, by the chain session: the merge notes for TADK, TADH, TADY and `main` stand in autobuild/reports/TADSS00.md on origin/claude/final-build-tads-c (head 270c4ba64); migrations 4115 and 4117 changed in place, so make new local databases after the merge.
- TADMS06c: The clock of a handler is read in three places: `packages/server/src/procedures/advertising/managed.ts` (`advertising.details.set`), `packages/server-admin/src/procedures/advertising/managed.ts` twice (`tasks.add`, `managedSettings.get`). Each becomes the clock of TADS when it is there; nothing under `managed/` reads one.
- TADMS06c: The router `advertising` is spread from this track alone: `packages/api-contract/src/contract/index.ts` and `packages/server/src/procedures/index.ts` (`{ ...advertisingManaged }`), `packages/api-contract-admin/src/contract.ts` (`{ ...managedAdvertising }`). TADS has the same key: both are spread into one, or one replaces the other without a conflict in a type.
- TADMS06c: `packages/permissions/test/matrix/part-41.test.ts`: its head and its rows are of this track; TADS writes the same file. The merge keeps the rows of both and one head.
- TADMS06c: The guard's input that `needOf` and `costOf` get is made by hand in `deposit-need.test.ts` and in `second-half.test.ts` (`costsOf`): compare `from`, `days`, `figuresReadAt` and `inFlight` with TADS's builder.
- TADMS06c: The spending that `putIn`, `writeOff` and the views get is one number for the account and one through a day, days of the account's zone that are over: TADS must be able to say both, and say when a day is settled.
- TADMS06c: `StopFact` (`money-views.ts`) names a cause, since when and what ends it: compare with TADS's stop and its `system_…` causes.
- TADMS06c: `LinkedIdentity` (`managed/extras.ts`) must still fit `WireIdentity` of the merged contract file.
