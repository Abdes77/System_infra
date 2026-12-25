# TUI01 part B: what the planner is told (25 December 2026, chain F)

Write `autobuild/plan.json` (project `erp-final-TUI01`, branch `claude/final-build-tui01-f`, verify `pnpm verify`,
`verify_timeout_s` 1000, `max_attempts` 4, models haiku, sonnet, opus, fable), one brief per step in `autobuild/steps/`, and rewrite
`autobuild/SPEC.md` for part B only (requirement ids `QU01.9` and up, KPIs). `node autobuild/ab.mjs validate` must end without errors.
Write no product code, start no server, run no test suite; do not edit autobuild/RULES.md, ab.mjs, ORCHESTRATOR.md, PLANNING.md or kit/.
Do not run `ab.mjs init`, do not commit.

## Read
CLAUDE.md; autobuild/PLANNING.md whole; autobuild/RULES.md (rules 14 to 17); autobuild/kit/step-brief.md and plan.example.json;
autobuild/specs/TUI01/SPEC.md (B); docs/design/part-59-screens-first-cut.md, "TUI01" (eleven steps); docs/design/part-05.md 2.3, 4.6, 4.8, 9.2;
autobuild/handoff/TUI01/ (HANDOVER.md, between-steps.md, facts-account.md, part-b-notes.md);
autobuild/archive/TUI01A/plan.json, PLAN_REVIEW.md and steps/ as the pattern of this track's plan (its lessons hold);
autobuild/CHAIN.md, "What never happens", "Rules that keep parallel tracks from colliding", "Screens are built with their feature",
"Blocks first"; autobuild/CHAIN_C.md difference 8; autobuild/COORDINATION.md section 13; docs/REQUIREMENTS.md 4.2 and 23;
docs/design/part-60.md section 11 (row TUI01); autobuild/designs/vanyre/BRIEF.md and the mock-ups SignIn, DesignClient, Components.

## The code wins over the notes
facts-account.md was written before chain F's bundle 2 (this branch's base, f85fe1386) and is partly out of date: that bundle changes
sign-in rules, invitations, the second step of sign-in and single sign-on. Compare every fact you use with the code. The page of
the second step (views/login-second-factor*.tsx, its calls and its QR code) IS BUILT by chain F: part B reuses it, never builds it again.
See autobuild/handoff/chain-f-repairs-*.md and `git log` of the files. Correct facts-account.md where it is wrong.

## Steps
- Ids from TUI01S10. S10 is the two-users repair between tabs (between-steps.md points 8 and 17): first find out what the runtime's
  owner rule, feed between tabs and the shell already do; build only what is missing; extend e2e/two-users.spec.ts, the window of two
  users with the same role included.
- Then the eleven steps of the first cut, joined or dropped where the code has them, plus part-b-notes.md 1 to 8 and orders 183, 231,
  and TAS5's wishes. Each note is either in a step or listed in SPEC.md as "not in this part" with its reason.
- NOT part B: the client header at 360 px (repaired in pull request 263); the page for a closed workspace, unless TUI08 is in this tree;
  company sign-on (TUI03); allowed networks (TUI02).
- Every step names its files, so that steps that own different files can be told apart; small ones are joined.
- Each screen step names the blocks it is made of, or why it is coded by hand (rule 17; the row says sign-in pages stay code).
  Judge the account page and the sign-in policy page one by one. Settings the registry can hold go there; the policy of sign-in has its
  own table already.
- The last steps: acceptance with readings, then documents.

## Bounds
- First load: about 4.5 kB left of 350 kB. New screens load late; each step's check measures it.
- Verify: one full `pnpm verify` proves UP TO FOUR steps (the chain's rule for this track). A build step's gate runs its own checks plus
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the group's last step requires `Verify: exit 0` of one full run.
  Say in every step's `why` which step's run proves it.
- Speed: checks that do not depend on each other and are light run side by side; a full verify and any browser suite has the machine alone
  (4 CPUs). Leave out no test and raise no limit.
- Browser suite: near its limit of 2,400 s; name the seconds each step adds. No new suite in the acceptance core list.
- Sign-in, permissions: one independent review per change, `fable` at `high`, only where section 13 asks for it; every other review
  `opus` at `high`. Builders by the table of section 13.
- The repository is public: no steps of an attack on a fault not yet repaired, in briefs too.
- No message may tell a stranger whether an address has an account. No migration is expected; say so if one is needed.
- No deployment, no paid service, no question to anybody. Defaults go to docs/DECISIONS.md by the step that takes them.

## Report (at most 40 lines)
Steps with model, effort, review, needs and verify group; what of the first cut the code already has; notes left out and why;
defaults taken; the biggest risks; the exit code of validate.
