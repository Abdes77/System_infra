# Formal review of one step of TUI08, in a worktree of its own (24 December 2026)
All steps are written and joined; you review ONE of them there, before one full verify covers them all. You are its independent reviewer, not its builder. Nobody can answer a question.
1. The joined commit is HEAD of your worktree. Your step: its brief autobuild/steps/<STEP>.md, its files, its lines `- <STEP>` in docs/DECISIONS.md. If you read it early: were your repairs kept, what is new since? Read what is new in full. The rules of your role hold; the step's `protect` paths (autobuild/plan.json; for steps not listed there, the brief) stay untouched.
2. RUN the step's own tests and try to break them: take the parts of the step out one by one; does a test go red? Where none does, write the case. Undo each removal.
3. COMPARE THE DEFAULTS WITH THE SERVER'S: what does a form send when the user touches nothing, and is that what the server would have done by itself? (The review of S06 found every new offer saved WITHOUT the server's safety limits because the form sent empty objects: two readings had missed it.) Follow every field: shown, sent, stored, used.
4. Follow each procedure the page calls, or that the step adds, to ALL its callers.
5. Look once at each page in a real browser with a faked API or the local stack: 1440 and 390 px, English and ar-XB; stop every server.
6. Repair a real fault, with its test. Matters of taste: only list them.
7. Tests with a database: only on a database of your own (example: /tmp/claude-0/s/060897231315/scratchpad/rev12c/mkdb.mjs and vitest.rev.ts, copy and rename; never erp_test, erp_dev, erp_rev12c, erp_rev13), one worker. Component tests: `--maxWorkers=1` or 2. Other reviewers work beside you.
8. While `pgrep -f "ab.mjs _run-gate"` finds something, start nothing heavy.
Last action: write autobuild/reports/<STEP>.review.md in your worktree (findings by severity, removals with results, what was RUN, what only READ; no `Verify:` line). No commit. At most 12 lines back: what you changed (product code or tests), what is open.
