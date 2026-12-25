# Track TAS5: where the run stands (25 December 2026)

**Chain F runs this track now, on this branch, `claude/final-build-tas5-f`.** The run is paused between two steps; no step is open.

- Done and reviewed, 13 of 28: TAS5S01, S02r, S03r, S04, S05, S06, S06a, S07r, S08r, S09r, S10r, S11m, S11r.
- Main b069e2035 is merged (6be634635; `autobuild/reports/merge-main-b069e2035.md`). The open briefs were corrected for it.
- New in the plan: TAS5S21 to S27, seven small hardening steps from four early readings of the code (`autobuild/SPEC.md`, "Hardening
  before the independent review"; findings and answers in `autobuild/PLAN_REVIEW.md`, last section).
- Order from here: **S12r** (next, not started), S21, S22, S23, S26, S24, S27, S13r, S18, S19, S20, S25, S14r (independent review), S16r, S17r.

How far the run is: `node autobuild/ab.mjs status`. The plan was changed while the run was paused, so it needs `validate`, a commit and
`replan` before the next step is issued.

Traps:

- Briefs and plan change only while the run is paused between two steps.
- In a new container run `pnpm db:setup` before `pnpm db:migrate`, never two at once: a migration of main gives rights to a role that
  `db:setup` makes.
- `packages/db/test/migrate/migrate.test.ts` missed its own 5 s limit in two of the merge's runs and passed alone. It is main's; file and
  limit stay as they are.
- K1 took 284 s by the clock at the merge, over the 240 s of its suite, with 0 leaks. The limit is unchanged; the gates of this track run
  it as a check of their own.
- TAS5S11r is done: compare the answer of `sharedGet` with the table in `autobuild/steps/TAS5S18.md` before that step starts.
- TAS5S14r: the way to its Fable review is `autobuild/SPEC.md`, "Independent review".
- TUI01 rebuilds the sign-in page and the shell: expect conflicts in `login.tsx` and `router.tsx`. It has to keep the search member
  `shared` of `/login` and add the menu entry for `/settings/shared`; TAS7 puts the share form beside the assistant's screens.
- `assistant.share` stays off. Until TAS7 is in `main` a first share can only be made through the API.

Findings outside the track: F-TAS5-1 to F-TAS5-11 in `autobuild/FINDINGS.md`. Owner question: C46-1 in `docs/OPEN_QUESTIONS.md`.
