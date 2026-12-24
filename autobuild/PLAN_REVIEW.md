# TUI18: review of the plan

Three independent critics read the plan of commit bddcd693d on 23 December 2026: completeness
and architecture, step design, and model, effort and cost. Each gave 14 findings (18 MUST in
all). One round of repairs; `node autobuild/ab.mjs validate`: valid, 25 steps, no errors, no
warnings.

## Main repairs

- S03: "Test" is offered for WhatsApp, Messenger and Instagram too; the server answers it.
- S19: the script's header holds for `/widget/v1/chat.js` alone, and a missing `/widget/` path is
  a 404, never the app's page.
- S13 to S16: the client package exports what the chat package needs.
- S11: facts at equal positions are renumbered; a swap of two alone cannot order them.
- S14: a file whose upload arrived but whose answer was lost counts as stored; a file refused for
  good is uploaded anew on the next retry.
- S13, S20: what the chat may store in the browser is pinned exactly, content included.
- S22: the three Settings entries carry key, order and icon as TUI01's registry asks.
- `depends_on` names the real dependencies, so a blocked step drops only what needs it.
- Browser time is measured from the JSON report (40 s for all new tests), not typed.
- Size budgets on the way to KW3's 15,360 bytes; the first load is held to 322.27 kB (measured
  base of this branch 321.27 kB; `kpi.json` still says 319.73).
- S24 runs the full verify through its builder; retries never climb above Opus.
- WhatsApp templates went into S06; the chat was split into S15 and S16. Later steps were renumbered.

## Not taken, or taken differently

- Dropping the full verify from S25: not taken, it proves the final state.
- Typecheck, lint and check at once: the critics disagreed. Typecheck and lint run side by side,
  check alone.
- A red test outside the step: one rerun alone, named in the report, never skipped or loosened.
- Connecting the inbox is proven by the component test only, because TUI17's seed binds acme.

## Open

- The hosting rewrite and the bucket's 412 answer are read from config and code, not run.
- Merging main before S24 means measuring the first-load base again.

## After the merge of main 3dc414200 (24 December 2026, between S05 and S06)

- The briefs of S06 to S25 were checked against main and corrected; no requirement was dropped.
- First load: main measured 331.47 kB (`pnpm bundle:report` in a clean checkout), this branch
  332.22. The rule stays main and 1 kB: 332.47.
- `protect` had no effect in S01 to S12: it named `packages/inbox-widget-chat`, which exists only
  from S15, and `ab.mjs` hashes nothing when one path is missing. Entry removed from S06 to S12.
  The commits of S01 to S05 were compared with their lists: no protected file was touched.
- No answer of the API shows whether a sender is proven, so the AI page explains the rule in words.
