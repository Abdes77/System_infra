# TADSS08b · Simulated platform: Microsoft, TikTok, LinkedIn

- Mark: needs TADK and TADH. Exactly: as TADSS08a. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the
  specs") first; the merged code wins over this brief.
- Requirements: Q41.1190. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1190`

## Outcome

The simulator also behaves like Microsoft, TikTok and LinkedIn, each difference switchable and tested.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/test/advertising/sim/ (TADSS08a)
- docs/ARCHITECTURE.md: the sections of the TikTok and LinkedIn wires; autobuild/specs/part-41/NOTES.md section 8: "From TADB",
  "From TADT", "From TADL" and their lines under "From the running tracks"

## Owns

- packages/server/test/advertising/sim/{microsoft,tiktok,linkedin}.ts and their tests; additions to the frame

## Do not change

- The tests of TADSS08a and 08c.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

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

**Replan of 25 December 2026** (it wins over the lines above):

- TikTok: a label whose last word is the country (`…, US)`), once another country than the plan's; the task and the file of leads (a
  file is given for any task id that exists, whoever asked for it: TADSS10d's cases need a platform that does not protect us).

## Done when

- one test per trait, on and off
- the tests of TADSS08a pass unchanged
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sim/microsoft.test.ts
  packages/server/test/advertising/sim/tiktok.test.ts packages/server/test/advertising/sim/linkedin.test.ts
  packages/server/test/advertising/sim/frame.test.ts packages/server/test/advertising/sim/google.test.ts
  packages/server/test/advertising/sim/meta.test.ts packages/server/test/advertising/sim/meta-cap.test.ts` passes, and so do the
  other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS08b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS08b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Product code.

## Review

By an agent that did not see the work, on Opus at high effort. As TADSS08a, for these three. A reviewer does not run the full `pnpm
verify` (contract section 1).
