# TADSS08c · Simulated platforms: Meta and its cap, Microsoft, TikTok, LinkedIn

- Mark: needs TADK and TADH. Exactly: as TADSS08a. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Joined on 30 December 2026 from TADSS08c (Meta) and TADSS08b (the other three; order 1031): one folder of test files, one frame, the
  same review. Build Meta and its cap first, with its tests green, then one platform after the other. What another text says of
  TADSS08b is this step.
- Requirements: Q41.1190. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1190`

## Outcome

The simulator also behaves like Meta: end days on ad sets, budgets read back rounded, limits of one object, and an account cap that
stops spending, restarts its count and lags.

The simulator also behaves like Microsoft, TikTok and LinkedIn, each difference switchable and tested.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/test/advertising/sim/ (TADSS08a)
- docs/ARCHITECTURE.md: "Wire: Meta"; packages/ads-wire-meta/src/notes.ts
- autobuild/specs/TADF2/SPEC.md (in `main`): the requirements on the account cap (`grep -n "cap"`)
- docs/ARCHITECTURE.md: the sections of the TikTok and LinkedIn wires; autobuild/specs/part-41/NOTES.md section 8: "From TADB",
  "From TADT", "From TADL" and their lines under "From the running tracks"

## Owns

- packages/server/test/advertising/sim/{meta,meta-cap,microsoft,tiktok,linkedin}.ts and their tests; additions to the frame

## Do not change

- The tests of TADSS08a. No file of a real wire is imported.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Meta: end day per ad set; pictures as bytes; budgets read back lower by less than one whole unit; `cap: null` until a cap is set,
  and what was spent told only beside a cap; the errors 613/1487632 and 613/4841018 for one object as class `rate`; 100/1487534 "too
  much data".
- For Part A: at Meta an ad set without an end added by a person, one archived between two runs, a `stop_time` that says something
  else than the ad sets.
- **The account cap** (`meta-cap.ts`), each trait switchable: spending of the whole account stops at the cap, counted at level
  `account`; a cap below what is spent is refused; the count of what was spent restarts, at the first cap, late, or on the 1st of
  the month; for a while after a change a read still answers the old cap; the eleventh change of a day is refused; a prepaid
  account, whose balance ends the spending before the cap.
- The truth (`spent`) is never touched by a restart of the count: a test of the server that trusts the platform's count must fail
  here.
- Microsoft: places in a second request, and a campaign switched on without them spends worldwide (the simulator records it as a
  violation); end days on the ad groups; reports by submit, poll and download, `done` without a link; an account named in a header
  only; `TypeError` with a `WireError` as `cause`.
- TikTok: cursor stages, the same cursor back; an error inside a `200`; a failed pause inside a `200`; one ad group per campaign;
  end day per ad group; `setBudget` on an ad group that answers ok and is applied, not applied, or read as unknown; a stop answered
  `unknown` that did not work; **spending of a campaign that is in no list and only in the account's figure**; error 40100 without a
  wait.
- LinkedIn: budget and end day on the ad group, zone `UTC`, days times the budget passed with an end day; `DATE_TOO_EARLY` for a
  start today; a campaign group created `DRAFT` and read as paused; `truncated`; two texts of one id form.
- For Part A (`autobuild/steps/TADS-part-a.md`, C and E). LinkedIn: the empty active group of a new account; `DRAFT` and `PAUSED`
  groups and campaigns told apart by LinkedIn's own word; a second campaign in our group; `FIELD_VALUE_TOO_LOW`,
  `CONDITIONAL_VALUE_TOO_LOW`; a pause answered `invalid`. TikTok: a create answered with something else than asked, a campaign that
  comes back running (`ENABLE`), a budget whose word is missing, identities of a Business Center.
- TikTok: a label whose last word is the country (`…, US)`), once another country than the plan's; the task and the file of leads (a
  file is given for any task id that exists, whoever asked for it: TADSS10d's cases need a platform that does not protect us).

## Done when

- `meta.test.ts`, `meta-cap.test.ts`, `microsoft.test.ts`, `tiktok.test.ts`, `linkedin.test.ts`: one test per trait, on and off
- a cap of 100 with 90 spent and a greedy hour: the truth ends at 100, not above; after a restart of the count it can reach 190, and
  the test says so
- the tests of TADSS08a pass unchanged
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sim/microsoft.test.ts
  packages/server/test/advertising/sim/tiktok.test.ts packages/server/test/advertising/sim/linkedin.test.ts
  packages/server/test/advertising/sim/frame.test.ts packages/server/test/advertising/sim/google.test.ts
  packages/server/test/advertising/sim/meta.test.ts packages/server/test/advertising/sim/meta-cap.test.ts` passes, and so do the
  other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS08c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Product code.

## Review

By an agent that did not see the work, on Opus at high effort. Where is the simulator kinder than the notes of Meta, Microsoft, TikTok and
LinkedIn say? Make it as hard, for each of the four and for the cap. A reviewer does not run the full `pnpm verify` (contract section 1).
