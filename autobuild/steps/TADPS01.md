# TADPS01 · [after TADS] Check what was merged
Mark: after TADS. It needs TADS in `main` (with TADK and TADH), because it checks their merged names, shapes and rows against this
track's spec and briefs.

Requirements: Q41.1302, Q41.1309, Q41.1319. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1302 Q41.1309 Q41.1319`

## Outcome

Every name the waiting steps use is known to exist in the merged code, or its replacement is written down, and each later brief
can be given the exact places in TADS's code its builder must read.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md: "Where the track starts" and "Points of NOTES.md section 8"
- autobuild/specs/part-41/NOTES.md section 8, only lines that are new since `git show 25db34e23:autobuild/specs/part-41/NOTES.md`
- the export lists packages/ads/src/index.ts and packages/server/src/advertising/index.ts, then only the declarations of the names
  below (find them with `grep -n`)
- the sections "Read", "Owns" and "Interfaces" of each later brief, one brief at a time

## Owns

- docs/DECISIONS.md: "TADP: names that differ from the spec"
- a throw-away script, deleted after use
- packages/server/src/advertising/pace.ts, packages/server/src/advertising/refresh-port.ts and their tests: only if TADA was
  merged first (then its files win and ours are deleted)
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Product code, but for the merge repairs named under Owns.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Check by a script that imports each name and by reading each type, not by its spelling alone: `CAPABILITIES`, `changeKey`,
  `guardChanges`, `largestDaily`, `largestMovableDaily`, `AdsPlatform`, `Change`; `proposeChanges`, `setAccountLimits`,
  `figuresOf`, `mirrorOf`, `readWire`, `adsAlarm`, `adsNow`, `registerOutcomeFigures`; `budgetShare` and `BudgetSharePort` of
  `share-port.ts`, `shareMonths(tx, now)`, and that `setAccountLimits` refuses above min(budget, ceiling) less the claim
  (TADSS12a; what part 39 asks: `git show 6ff2da947:autobuild/specs/part-39/HANDOVER.md`); the claim (its lock order, what it
  reads before and after its locks), the journal's states and wait reasons, `record.ts`; `advertising.manage`; `due` of a schedule
  and `ads_due_put`, `ads_due_begin`, `ads_due_done`; the KAD2 tool, its histories, its shares and how it plants a fault.
- **What becomes of a waiting start when its plan ends**: read `endPlan`, `launchPlan` and the stop. TADPS05c cancels it in the
  claim (`overtaken`) in any case; say whether TADS cancels it earlier, how the running version of a plan is found, and how the
  claim can see that a version no longer names a campaign.
- How the claim reads the platform side (stops, features) beside its tenant transaction: `rulesInUse` of TADPS06b is read in the
  same way.
- Read on TADS's branch on 22 December 2026 and to be confirmed: `4110` already has `ads_accounts.first_active_at` and `record.ts`
  sets it (TADSS03a, TADSS16); `ads_reads.kind` already allows `terms` (TADSS04); `ADS_DUE_KINDS` and `ADS_ALARM_CODES` already
  hold our entries (TADSS05a, TADSS05d); a due kind is run as "put wakes, begin takes, done moves later". What is there is not
  made again: Q41.1307 and Q41.1309 shrink.
- Which levels of figures a daily read stores (ad group, ad, keyword) and from which day on; which currency rate `ads_months`
  holds and how it is written; how a campaign tells its kind, its plan's goal and its target cost; how an unknown or lifetime
  budget is stored.
- **`Plan changes needed:`** has one entry per later brief: the lines to correct, and for its "Read" the exact files **with line
  ranges** in the merged code; then the list `TADS_FILES` as `tadp-checks.mjs` must hold it. A name differs: the merged code wins,
  with a line. When a step cannot be built at all, the first line of the report is `STATUS: BLOCKED`.

## Done when

- it says whether the contract types of `policies.*` (TADPS12b) can be a small step of their own right after TADPS03b, because track
  TADU4 builds the screen on them, and if so it writes that brief's outline
- the report compares each point with the merged code and with the later briefs: `git show origin/main:autobuild/archive/TADK/reports/TADKS19.md`,
  "Ready message" (`watchSpend` asked once more with the raise in `inFlight` before a raise is sent; a guard that refuses every cut over
  a limit, then pause; a verdict older than 60 minutes is judged again; the 10 % margin of exchange rates; `largestMovableDaily` at
  Google; one malformed account stops every raise of the tenant), and for each says who does it (TADS or a step of this track)
- it says whether a rule or a preview of this track could propose or keep a place outside the United States for a managed campaign (it
  must not, until TADS holds the table of surcharges), and that main's check `json-types` holds for the briefs with SQL
- a table in the report: name, file and line, equal or different, which brief it changes
- `Plan changes needed:` has an entry for each later brief, "none" included
- the free half still passes with `main` merged in
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies
  packages/server/test/advertising/pace.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `needs`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Plan changes needed:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS01` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Changing a brief or `tadp-checks.mjs`: the orchestrator does it from the report.

## Review

By an agent that did not see the work, on Opus at high effort. Check ten names yourself, among them every one the claim and the
job stand on. A reviewer does not run the full `pnpm verify` (contract section 1).
