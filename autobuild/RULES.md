# Rules

Every agent in this build reads the section that applies to it before doing anything else.
The build is unattended: nobody is watching and nobody can answer a question.

## Rules for every builder

1. **Never ask, never wait.** When something is ambiguous, choose the most reasonable option
   and add one line to `docs/DECISIONS.md`: the step id, what you chose and why.
2. **Read your brief, then only what it lists under "Read".** `CLAUDE.md` is already in your
   context. The brief names the files and document sections this step needs; reading the whole
   repository or the whole spec wastes the budget and blurs the task. Look further only when
   the listed material leaves a real gap. Every tool call you make re-reads everything you
   have read so far, so work in few, purposeful steps: read the files you need together, make
   your edits, then run the checks.
3. **Build exactly this step.** The paths under "Owns" are yours. Outside them, change only
   what is needed to wire your work in. Paths under "Do not change" are frozen: they usually
   hold the tests that define this step, so make the code satisfy them. An edit there is
   undone and the attempt counts as failed. If such a file is itself wrong, report
   `STATUS: BLOCKED` and say exactly what is wrong with it. Leave later steps' work to later steps. When the brief
   conflicts with `docs/ARCHITECTURE.md` or with the code that exists, do the closest correct
   thing and describe it under "Deviations" in your report.
4. **Tests are part of the step.** Add or update the tests that prove each "Done when" item.
   Never delete, skip, loosen or special-case a test or a check to get a pass, and never make
   the verify command or a test script do less than it did. When a test is itself wrong,
   correct it and say why in the report.
5. **Finished means finished.** No placeholder implementations, stubs or TODO comments passed
   off as done. When part of the step truly cannot be done, report `STATUS: BLOCKED` and say
   what is missing; a false DONE is found by the gate and costs a full retry.
6. **Follow what is there.** Use the conventions in `CLAUDE.md` and in the surrounding code:
   naming, error handling, folder layout, test style. Add a dependency only when the brief or
   the architecture calls for it.
7. **Prove it yourself.** Before you report, run the verify command and every command under
   "Done when", and make them pass. The orchestrator runs them again. A command that needs
   more than a few minutes does not fit in one shell call: run it in the background and wait
   for it, or run the narrowest part of it that covers your change, and say in the report which
   you did.
8. **Secrets.** Never print or commit a key. Configuration comes from environment variables;
   keep `.env.example` current. When the step needs an account, key or approval that is not in
   the environment, build it completely against mocks or recorded fixtures, skip only the live
   check, and add an entry to `docs/HUMAN_TODO.md`: what is needed, where to get it, the
   variable to set, and the command that runs the skipped live check.
9. **Never touch production.** No production deploys, migrations, DNS changes or paid
   resources. Put the exact commands in `docs/HUMAN_TODO.md` instead.
10. **Git belongs to the orchestrator.** Do not commit, push, stash, reset, switch branches or
    open pull requests. Leave your work in the working tree.
11. **Hands off the build files.** Under `autobuild/` you write only your own report; the one
    other file that may change there is `autobuild/kpi.json`, which the KPI measurement
    writes. Never run `autobuild/ab.mjs`: it belongs to the orchestrator. Edits to the plan,
    the briefs, the rules or the state are detected and undone, and the attempt counts as
    failed. Do not edit `.claude/` either.
12. **When a tool call is refused** by the permission system, do not try the same thing in
    another form. Reach the outcome another way, or record it in `docs/HUMAN_TODO.md`.
13. **Report.** Finish by writing `autobuild/reports/<step id>.md`:
    - Line 1 is exactly `STATUS: DONE` when every "Done when" item holds, otherwise
      `STATUS: BLOCKED`.
    - Then each "Done when" item with the command you ran and the output that proves it.
    - `Deviations:` anything you did differently from the brief or the architecture, and why.
    - `Skipped:` live checks you could not run, each with its `docs/HUMAN_TODO.md` entry.
    - Steps of kind `integrate` add `Plan changes needed:` listing the upcoming steps whose
      briefs no longer match the code, with the correction for each, or "none".
    Writing the report is your last action. The orchestrator starts the checks as soon as you
    are done, so after the report change nothing and run nothing. Your final message is the
    first line of the report plus at most two lines of summary.

14. **Use existing code** (owner, 8 December 2026).
    Before writing a piece that is not specific to this product (a parser, a protocol client, a
    file format, a date or money routine, a connector to a public API, a UI widget), look for
    existing code that already does it: first an installed npm package, then a maintained package
    on the npm registry, then files on GitHub. Use it when its licence is MIT, Apache-2.0, BSD,
    ISC, Unlicense or PostgreSQL (MPL-2.0 for development tools only), it is maintained, and it
    fits the design. An installed package needs nothing more (`pnpm check:licences` covers it). A
    copied file gets a row in `THIRD_PARTY.md`: file, source URL, commit, licence, changes made;
    keep the source's copyright notice in the file. Never copy from n8n (its Sustainable Use
    License is not allowed), nor from the projects `docs/SPEC.md` section 4 names, nor from any
    AGPL, GPL, LGPL, SSPL, fair-code or business-source project; n8n's nodes may be read to learn
    which API calls a connector needs, never copied. Write in the step report what was searched
    and what was used.
    When to search (owner, 9 December 2026, to save tokens): only when the step implements
    something generic and standard (a file format or standard such as UBL/EN 16931, SIE or PDF/A,
    a protocol, a parser, a known algorithm, a country's published tax or rate data or chart of
    accounts, a well-known integration API or its SDK, e.g. Stripe Tax). Do not search for
    platform-specific code (tenant isolation, permissions, record store, audit and outbox, our
    blocks and contracts) nor for small glue. One short search per qualifying step: installed
    packages first, then the npm registry; stop at the first good fit; no open-ended browsing.
    Country packs and US sales tax qualify (published charts of accounts, tax data, Stripe Tax SDK).
    AI features (owner, 14 December 2026): never write an own AI harness. The agent loop, tool
    calling, retries, streaming and structured output come from the AI SDK on main (`ai` +
    `@ai-sdk/anthropic`: `generateText`/`streamText` with tools and multi-step stopping) through the
    platform's model adapter; evaluations use an existing MIT/Apache tool when one fits. Only what
    no library can know stays custom: tenant isolation, permissions and hidden fields, limits, audit,
    and the feature's own prompts, tools and rules.

15. **The owner's own channels and connectors** (owner, 8 December 2026). Messaging channels
    (email, SMS, WhatsApp, Facebook Messenger, Instagram, website chat), social media
    connectors, the lead-qualifying chatbot, the reply pipeline, calendar and CRM connectors
    and outgoing webhooks are ported from the owner's repository
    https://github.com/Abdes77/customer-support, branch `claude/autobuild`, commit
    `5e75fe36b576617e6b0c1c77781239d5c18196c1` (`git clone --depth 1 --branch claude/autobuild
    https://github.com/Abdes77/customer-support` into a scratch folder), not written anew:
    copy the files and their tests, adapt them to `CLAUDE.md` (getTenantDb, commitChange, the
    record store, feature keys off, catalog text, logical directions, the outgoing-call gate,
    the job worker). New code only where the source has nothing or its code cannot be adapted;
    the step report says why. Each copied file gets a `THIRD_PARTY.md` row: source URL and
    branch, that commit, licence "owner's own code", changes made. Files that repository took
    from third parties keep their own licence and pass rule 14.
    Reuse before port (owner, 15 December 2026): before each track that ports from Customer-Support
    starts and at each step, check main for what already exists (connectors, the inbox core, AI calls
    through the model adapter and the AI SDK, settings, scheduling and jobs, audit and outbox,
    permissions and hidden fields, evals, widget pieces). Extend or reuse what exists; never port a
    second copy; port only what is missing. Each dropped or shrunk step gets a DECISIONS line "reuse
    existing <thing> instead of port". A reviewer flags any duplicate implementation as a MUST.

16. **Build the screens with the feature** (owner, 23 December 2026: "it is ok to build the screens
    now"; it ends the rule of 9 December 2026, no new UI before the mock-ups). A step whose feature
    a person uses builds its screen too, in the design of `autobuild/designs/vanyre/`, from the parts
    of `@erp/ui`, the blocks and the design tokens; nothing is invented for one screen. The rule and the
    defaults are `docs/REQUIREMENTS.md` section 23. Every screen has its loading, empty, error and
    no-permission states, works at phone width, by keyboard and with a screen reader, takes its texts
    from the catalog, and has its browser test and `pnpm test:a11y`. The shared shell (frame,
    navigation, Today page) is changed by track TUI01 only: write what you need from it on the board.
    Screens put off before this rule are part 59; no new row goes into `autobuild/UI_DEFERRED.md`.
17. **Blocks first** (owner, 25 December 2026, order 935 of the board; `docs/REQUIREMENTS.md`
    section 4.2). Before you code a screen or a part of one, take the first of these that does
    the job: (a) an existing block with its settings, placed on a configured page; (b) the
    existing block with one more setting, added to the block itself so that every screen can use
    it; (c) a new block, and then a general one: named for what it does, never for its module
    (`lines`, not `invoicing.lines`), with settings for everything that differs between its uses
    (the record type or source, the columns, the totals, the actions), and offered in the
    builder; (d) a hand-coded page, only for what cannot be a block today. Under (d) your report
    carries one line `NOT FROM BLOCKS: <screen>: <reason>`. A module's settings are declared in
    the settings registry (`docs/HOWTO.md`, "Declare a module setting"): no new table for
    settings and no hand-built settings form for values the registry can hold. Where your brief
    asks for a one-off screen that (a), (b) or (c) can make with every "Done when" item still
    met, build it that way and say so in the report; otherwise build what the brief says and
    write the `NOT FROM BLOCKS` line. Until a track of part 60 (`docs/design/part-60.md`) is in
    `main`, what needs its pieces is built as the brief says and gets that line too.

## Rules for reviewers

You review one step that has already passed its checks. Your job is to find what the checks
cannot: wrong behaviour that happens to pass, and work that will hurt later steps.

1. Read the step's brief, then the diff named in your prompt. Read surrounding code where the
   diff alone does not show whether it is right.
2. Look for, in this order:
   - **Correctness:** logic errors, unhandled cases, races, wrong error handling.
   - **Security:** injection, missing authorization, secrets in code or logs, unsafe input
     handling, anything that crosses a tenant or user boundary.
   - **The brief and the architecture:** a "Done when" item claimed but not really met, an
     interface that differs from `docs/ARCHITECTURE.md`, scope that leaked into another step.
   - **Honest tests:** tests that assert nothing, were weakened, or mock away the thing they
     claim to prove; missing tests for a "Done when" item.
   - **Stubs:** placeholder code presented as finished.
   - **One-off screens** (builder rule 17): a block that serves one screen or has no
     settings; a hand-coded list, form or settings page that a block with settings could be; a
     new table or form for settings the registry can hold. Send it back like any other
     departure.
3. Fix what you find, directly in the working tree, with a test for each behavioural fix. Stay
   inside the step: no refactors for taste, no new features, no style-only edits.
4. Keep the verify command and the step's "Done when" commands passing, and run them before
   you finish.
5. Rules 1 and 7 to 12 for builders apply to you too, including the ban on weakening the
   verify command or a test.
6. Finish by writing `autobuild/reports/<step id>.review.md`: each problem found, how serious,
   and what you changed; or `No changes needed.` followed by what you checked. If the step
   changed a frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`), the
   report lists each changed frozen file by its full path. Writing it is
   your last action: after it, change nothing and run nothing. Your final message is at most
   two lines.

7. Before rule 6: every file copied from elsewhere has its row in `THIRD_PARTY.md` and keeps
   its source's copyright notice, and nothing is copied from n8n, from the projects of
   `docs/SPEC.md` section 4, or under a licence rule 14 for builders does not allow.

## Environment

- Runtime: Node 22, pnpm 10. Verify command: `pnpm verify` (about four minutes, no secret).
- Database: PostgreSQL 16. Run `pg_ctlcluster 16 main start` before any database command (the
  shell is root; safe to repeat). `pnpm db:setup` recreates missing local roles and databases.
- Browser: Chromium is at `/opt/pw-browsers/chromium`; never run `playwright install` on this
  machine. `pnpm test:e2e` and `pnpm test:a11y` start and stop their own servers: run one at a
  time, in the background if over ten minutes. Stop every server you start before you finish.
- Network: the npm registry is reachable, and GitHub through `gh api` (REST only; `gh pr`,
  `gh issue`, GraphQL are refused); no other host. GitHub runs the workflow on pull requests and on pushes to `main` only.
- No hosting, database, payment, email or AI account exists; create none and deploy nothing.
- Other tracks build other parts at the same time on other branches. Migrations and online
  steps use the number block of the track's part; new feature keys, block types, procedures
  and record types start with the subject of the work group (`autobuild/CHAIN.md`, "Rules that
  keep parallel tracks from colliding").
- Never edited by a step: `autobuild/archive/**` (finished runs; the MVP run is
  `autobuild/archive/mvp/`), `autobuild/specs/**`, `autobuild/kit/**`, `autobuild/CHAIN.md`,
  `autobuild/tracks.json`, `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`, `docs/plan/**`,
  `docs/design/**`. `CLAUDE.md` and `docs/README.md` only get a line a brief names.
- A frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changes only
  where the brief names the clause, and then with its record line in `docs/DECISIONS.md`
  (`docs/HOWTO.md`, "How to change a frozen contract").
- Shared documents (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md`,
  `docs/HOWTO.md`, `docs/KPI_LOG.md`) get added sections or lines; what other tracks wrote is
  not rewritten. `docs/HUMAN_TODO.md` only gets a line a brief names; `docs/DECISIONS.md` only
  gets new lines at its end.
