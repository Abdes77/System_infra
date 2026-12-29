> **This branch is stopped (29 December 2026, 21:15 UTC). Do not build on it.** The track was taken over at
> 46e9ab9527 (board orders 851, 907, 996) and goes on in `claude/final-build-tui18-f-a` (chain A), where S20 to
> S24 are done and only S25 is open. `WIP.patch` beside this file is this branch's own unfinished, unreviewed
> start of S20 (two test files, no product code); the copy has its own S20, so the patch is not needed.

# Hand-over of track TUI18 (channels, AI replies, knowledge base, website chat; part 59, chain C)

Written 25 December 2026, 05:25 UTC, on `claude/final-build-tui18`, for someone who knows nothing of it. The rules are
`autobuild/CHAIN_C.md` ("Differences"), then `autobuild/CHAIN.md`, "A track session, step by step", both on the branch
`claude/keen-brahmagupta-qnntx5`. The plan is `autobuild/plan.json`, the briefs are `autobuild/steps/`, the spec is `autobuild/SPEC.md`.

## Where it stands

- 20 of 27 steps are closed: built, reviewed independently, through the gate, pushed. Build commit, then review commit:

  S01: baca94e26 e9ebdaa61
  S02: 130c38334 0e51d7c97
  S03: 4366dcf67 8de732c96
  S04: f6b0f0617 dd2889fa7
  S05: 2e9d99693 987505f12
  S06: e1537992f 50c356fb2
  S07: 6870d4372 f2240baa7
  S08: 82140e334 3e2c43faa
  S09: 6beb646ac c90e43ab1
  S10: 358dae99d 237682493
  S11: 650454eef af6b20b7a
  S12: fd1347f1a 82cead09c
  S12A: dfdf2f793 d3d19542c
  S13: 9d1165949 fa7a675c9
  S14: 842021e54 f1f9755e8
  S15: d1afe37fa 38ed6f171
  S16: 7c03573e9 1df3c67c4
  S17: 21801b14e a068dd05c
  S18: b98459325 and the commit "TUI18S18: review"

- S18A is closed too (e9e9c0710 and its review). **Next: S19**, the served script.
- Main 1a4435b2d is merged (dc1d476d0). No migration, procedure, feature key or variable so far.
- Never run on this branch: `pnpm test:e2e` as a whole, `pnpm test:a11y`, the KPIs.

## Taking over

1. A fresh clone: `git fetch --unshallow`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`.
2. `git log` shows the last closed step (build and review); `node autobuild/ab.mjs next` prints what to do. A review that was cut off runs again whole.
3. From then on the loop: `node autobuild/ab.mjs next`, an agent with exactly the printed fields, `node autobuild/ab.mjs gate --wait 540`.
   Briefs and plan are changed only between steps: `pause "<reason>"` before the gate that closes a review, edit, `replan`, push, `resume`.
4. S19 the served script, S20 the isolation test, S21 the browser tests.
5. **Before S22**: pause and merge main in one merge commit (see below). S22 to S25, then the close of `CHAIN.md` with chain C's differences: archive to
   `autobuild/archive/TUI18/`, delete `autobuild/specs/TUI18/` and `autobuild/handoff/TUI18/`, merge main once, verify, e2e, KPIs, "ready". No pull request before that.

## The next merge of main (main is 8bd90d915)

- Conflicts expected in `.dependency-cruiser.cjs`, `docs/DECISIONS.md` and `tools/checks/egress-allow.json`: lines added on both sides, keep both. `docs/DECISIONS.md`:
  look for doubled lines. `packages/server/test/isolation/world.ts`: main's version whole. After it, compare main's lines for losses.
- Measure main's first load again with `pnpm bundle:report`; the limit is main plus 1 kB (now 320.62 kB, in `plan.json`, S22 and S24).
- Main holds the repair of the warm start (order 412) and `networkMode: 'always'` in `apps/client/src/api.ts` (order 396).
- `registerShellEntries` (TUI01) is not in main yet; when it is, S22 registers the three menu entries, otherwise they come at the close.

## For the ready report, beside the step reports

- `Deploy:` the two changes of `apps/client/vercel.json` word for word (S19); the storage bucket's CORS rule must allow `PUT` from any
  origin (`docs/HUMAN_TODO.md` 2.11): a visitor's file goes from the customer's website.
- Not verified: Meta itself (no account), a real bucket (412, signed headers, CORS), the hosting rewrite, a real phone, a real screen reader.
- Open: a lost answer to "Add" can create a second website chat; no answer of the API shows `sender_proven` or `leadIsTheirs`; the server
  faults of `autobuild/specs/TUI18/FORMS_LOOKBACK.md`; the tests seen red once, in `autobuild/specs/TUI18/KNOWN_FLAKY.md`; the AI settings page after a lost
  answer (repaired in S22); the first message of the team after a reload is not always announced (repaired in S23).
- UI_DEFERRED row TKNW2S10 "Tenant, the playbook of its segment by section" is not in this plan: a step of its own later.
- The chat script is at 15,357 of 15,360 bytes after S18; S18A makes room, the limit is never raised.

## Before any run

`pg_ctlcluster 16 main start` (down after every restart of the container). Nothing beside a full verify. Never `playwright install`.
Rebuild the test database now and then when nothing uses it: `su postgres -c "dropdb erp_test"; pnpm db:setup`.
