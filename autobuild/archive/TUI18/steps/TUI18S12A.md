Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

# TUI18S12A · Repairs after the look back, and the first load

## Outcome

1. **What the look back of the finished forms found**, each repaired with a test that failed before (`IS` = `apps/client/src/views/settings/inbox-setup`; the full reading with steps to reproduce is `autobuild/specs/TUI18/FORMS_LOOKBACK.md`). Its server side is reported to the chain session and stays out.
   - AI settings with `issues` (`IS/ai/ai-page.tsx`): "Save" asks first and says that everything stored is replaced by what the page shows, because the stored values could not be read (fault 1). It stays possible: otherwise nothing could repair such a workspace.
   - Instagram on a chosen connection (`IS/meta/meta-flow.ts`): before "Add", say that this connection's two ids are replaced for every channel that uses it, also when the account is refused afterwards, and ask (fault 2). Nothing is asked for an id that is shown and locked, or when a new connection is made.
   - Mailbox, website chat, test channel and the Meta edit forms: nothing changed means nothing sent, and the form closes as after a save; the website chat sends `settings` only when its sites or its greeting changed, so that a rename stays possible (faults 3 to 5). A typed secret or a change after a conflict counts as changed.
   - "New secret" in `IS/test-channel/TestChannelForm.tsx` returns without a word while a conflict is being read or could not be read: repair it as S07's review did in `IS/website/WebsiteForm.tsx`.
2. **Thin tests.** S03 to S06 were reviewed before board order 231: plant about ten faults in each of the channel list, the mailbox, the test channel and the Meta forms, and write every missing test. A real fault found on the way is repaired with its test.
3. **First load.** `pnpm bundle:report` gives 320.80 kB; main 1a4435b2d alone gives 319.62; at most 1 kB may be this track's (320.62), and step S22 still adds three menu entries, so aim at 320.3 or less.
   What this track adds, gzip: the app's CSS about 0.55 kB (utility classes only our pages use, one-off values such as `scroll-mb-40`, `sm:grid-cols-[auto_1fr]`, `min-h-[...]` among them), the entry chunk about 0.48 kB (three routes, their preload lists, `bindInbox` in `apps/client/src/api.ts`, `SetupPending`).
   Ways: `bindInbox` moves to a file of the setup pages; a class the app already has replaces a near twin; repeated variants become one; `SetupPending` does with less. The look of the pages does not change in a way a person sees, no focus, touch size or contrast is lost, and no style goes into a `style` attribute or a second style sheet to hide it from the count. Report `Shell gzip: before, after` and what gave how much. The limit is never raised.

## Read

- `autobuild/specs/TUI18/FORMS_LOOKBACK.md`; the forms and parts named above with their tests in `apps/client/test/inbox-setup/`; `apps/client/test/reserved-client-names.test.ts` (it guards `bindInbox`: it must still fail for a new reserved name); `tools/bundle/`

## Owns

- `apps/client/src/views/settings/inbox-setup/**`, `apps/client/test/inbox-setup/**`, the lines of this track in `apps/client/src/api.ts` and `apps/client/src/router.tsx`, `apps/client/test/reserved-client-names.test.ts` (only the path, if `bindInbox` moves), `packages/i18n/locales/en.json` under `channels` and the generated `ar-XB.json`

## Do not change

- Server code, contracts, `packages/ui/**`, `packages/blocks/**`, `packages/runtime/**`, `apps/client/src/views/shell.tsx`, `apps/client/src/views/settings/connections.tsx`, `apps/client/vite.config.ts`, `tools/bundle/**`, `e2e/**`. The plan's `protect` list restores protected files and fails the attempt.

## Done when

- Each point of 1 has a test that was seen to fail before its repair
- The report names the planted faults per form, how many were caught at first, and the tests written
- `pnpm bundle:report` at most 320.62 kB; the routes, "Not found" and the pending state of the three pages work as before (`routes.test.tsx`)
- The pages whose classes changed were looked at in a real browser at 1280 and 390 px, one dialog also in the right-to-left test language at 390 px (a temporary spec in `e2e/`, run with `pnpm test:e2e`, removed afterwards)
- The plan's checks and one full `pnpm verify` exit 0; the report has the `Verify:` and `Rows built:` lines

## Working notes

- `pg_ctlcluster 16 main start` before anything that needs the database. Narrow tests while you work. Then the plan's checks that verify does not
  contain (build, browser, report lines). Last, once nothing will change any more, one `pnpm verify > .tmp/TUI18S12A-verify.log 2>&1` as a background command.
  Wait for its end without polling, and read only its `verify:` lines and failures: 1,400 to 2,500 s here, alone (4 cores: no browser suite, KPI or other
  test run beside it). Then the report line `Verify: exit 0 in <seconds> s`; the gate does not repeat this run.
- Never a raised limit, a retry, a skipped or loosened test: repair the cause. One exception: a red test in a file this step neither changed nor affects may
  be run once more, alone, and is named in the report with its message; when it is green, the full verify runs once more for its line. Red a second time:
  `STATUS: BLOCKED` with its name. It is never repaired, skipped or loosened here. (Known flaky tests: `autobuild/specs/TUI18/KNOWN_FLAKY.md`.)
- Search the code before writing a generic helper and say in the report what you searched (RULES 14).
- Every choice you make is one line `- TUI18S12A: ...` at the end of `docs/DECISIONS.md`. No git. Under `autobuild/` you write only
  `autobuild/reports/TUI18S12A.md` (first line `STATUS: DONE`) and what "Owns" names. The report has a line `Rows built: <rows of autobuild/UI_DEFERRED.md by track, step and title>` or `Rows built: none`.
- Stop every server you start; kill no program you did not start. No real name, address or key in any file.
- Builder and reviewer (board order 143): in every test file of this step each `page.`, `locator.` and `expect(locator)` statement, each `fc.assert` of an
  async property and every other promise is awaited or returned. `pnpm lint` refuses a test promise that is neither (`noFloatingPromises`, `docs/HOWTO.md`), but it does
  not see Playwright's own (`page.goto`, `expect(locator)`): without `await` they pass the lint, prove nothing and stay green.
- Builder: before the full verify, plant 10 to 20 faults of your own, one at a time, in what this step built (in S07 and S08 the reviewers found 12 each that no test caught:
  a state lost on a change of tab, a stale version, a sign that stays too long). Each needs a test that fails; take every fault out again and name them in the report.
- Builder and reviewer (board order 330), for every form this step makes or changes, run as a test against the server's own schema and defaults: (1) opened and saved with nothing touched, a new
  record is exactly what the server makes without the form; (2) an untouched save of an existing one changes nothing: no field written, no default over a stored value, no empty over a limit; (3) no
  procedure behind it reads a missing or empty limit, switch or option as "no limit". The review names each form with what it sent. A server fault goes under `Defects:`, it is not repaired here.
- Reviewer: run the plan's checks and the tests of the changed files; no full `pnpm verify` (this replaces that sentence of your prompt; chain C, difference 8).
- Reviewer (board order 231): run this step's own tests and **try to break them**: plant at least one fault in the step's code that a test must catch, see it fail, take it out
  again (`git diff` shows it gone), and name it. A fault no test catches is a missing test: write it. Follow each new or changed function, procedure, field or export to **all**
  its callers and readers. The report ends with two lists: **Ran** (each command and its result) and **Read** (the files). A review that ran nothing does not count.


## Out of scope

- New behaviour beyond these repairs, server repairs, the website chat's own script (S13 on), the menu entries (S22).
