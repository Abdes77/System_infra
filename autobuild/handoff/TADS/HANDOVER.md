# TADS, hand-over

For the session that goes on from this branch (`claude/final-build-tads-e`). Kept current at every closed step.

- **State:** `node autobuild/ab.mjs status`. Take over with `node autobuild/ab.mjs takeover`, then `lean on`, then
  `autobuild/ORCHESTRATOR.md`, "Start". The session's check-in belongs to the old session: make a new one.
- **Plan:** 77 steps, 19 closed (25a the last). What was decided and why: `autobuild/PLAN_REVIEW.md`, "Replan of 25 December 2026" and the rounds after it.
  The rules every step reads: `autobuild/steps/TADS-contract.md` (11 fees, 12 caps, keys and pauses for money, 13 what lowers,
  14 quote, charge, start, 15 what the bindings must give).
- **A `build` action that names `fable` is started on `opus`, `high`** (contract section 2). Reviews on `fable` stay on `fable` while the
  account's week is under 70 %; above it on `opus`, `high`, with the line in `autobuild/FABLE_OWED.md`.
- **The cap rule is not proven.** 13b, 15c and 20b carry "DO NOT BUILD YET". Both models are in `autobuild/reports/cap-models/`; `bash missing.sh <folder>` there
  runs what is missing (about 15 minutes, alone on the machine). The seven cap verdicts (TADF2, TADR) go to the chain session only after that.
- **Never beside a full `pnpm verify`:** any other test run, model or agent that computes. It takes about 61 minutes here (3,644 s).
- **A step is committed by the gate only.** A stop hook asks for commits while a step is open: do not.
- **Waiting on others:** TADY (the three functions and the six cases of "Ask of TADY"; until then `no_money_port` keeps managed
  charging closed), TADR (`registerCapUnits`: until its live check is true no cap leaves, so no managed start at a platform with a
  cap), TADM (`registerBalance` for TikTok), chain F (`defineJob({ account })`; our eight jobs say `records`).
- **Early landing:** 25a, 02d, 02c touch nothing else each and are cut out as one small pull request by the chain session. Merge `main`
  when that head is prepared, not before; the review of step 01 names the files that will conflict.
- **Second session:** `autobuild/LANE_2.md`; it starts from the commit that closes 07b.
- **Rules from the board:** the repository is public (no attack steps of a fault not repaired in `main` in any pushed text); no
  `URL.canParse`; no new suite in the acceptance core; no first production caller of `ads.text` before the monthly AI limit is
  repaired in `main`; the known reds of `main` are in contract section 1.
