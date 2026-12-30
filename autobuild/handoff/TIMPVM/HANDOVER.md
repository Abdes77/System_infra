# TIMPVM: reading from Outlook contacts (Microsoft Graph)

**Wake rule (chain session, 25 December 2026, 05:19 UTC).** At the first wake after a stop of more than two hours, before any work:

1. `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`.
2. Is the track claimed by another chain, or does the branch or a copy of it (a name ending -b, -e or -f) hold commits that are not
   yours: change nothing, push nothing, send the chain session two lines on what you saw, and wait.
3. Only when the track is still chain D's and the branch is as you left it: go on from this file, and first merge main (8bd90d915 or
   later) between two steps.

State of 25 December 2026, 05:30 UTC. Branch `claude/final-build-timpvm`; main f4948a84 is merged in.
Nothing was checked against the real Microsoft, by anyone: the pull request has to say so.

## Closed

- The run itself, 9 of 9 steps, each reviewed, archived in `autobuild/archive/TIMPVM/`.
- Merge of main 72a6fb26: typecheck, lint, check, `frozen --reviewed`, `e2e-gate --reviewed` exit 0.
- TIMPVMS10 built (`e6d1154ba`): a deletion is believed only from a mailbox that answers. Run again by the orchestrator:
  typecheck, lint, check exit 0; sources and connectors tests 1,918 passed.
- TIMPVMS10 reviewed by an agent that did not see the work, two repairs and corrected documents
  (`autobuild/archive/TIMPVM/reports/TIMPVMS10.review.md`): sources and connectors tests 1,921 passed (the reviewer's run);
  typecheck, lint, check exit 0 (run again by the orchestrator).
- TIMPVMS11 built and reviewed (texts of the notices, one sign-in from start to finish, `NOTICES.md` here): the reviewer's run
  of sources, connectors and i18n tests 1,945 passed; typecheck, lint, check exit 0 (run again by the orchestrator).
- TIMPVMS12 built and reviewed (documents; TIMPVM-F3 proven by a scratch test; repaired since by main's repairs 26, closed).
- TIMPVMS13 built and reviewed (nobody who answers is named as deleted once folders were left out). The review found a serious
  fault in the build and repaired it (`held`): 1,960 sources and connectors tests passed before the merge of main.
- Merge of main f4948a84: typecheck, lint, check, `frozen --reviewed` exit 0 on the merged tree (before the last review's repair).

## Half done

Nothing. "Ready" was reported to the chain session at about 05:30 UTC.

## Next three things

1. Wait for "at the head, merge main" of the chain session; no merge or push before it.
2. Then merge main (8bd90d915 or later) with a real merge commit, both sides kept; check the lines removed from main's side.
3. Prune or rebuild `erp_test`; the checks the chain session names, K1 `--gate` among them; push; report the head.

Owed: a second look, on the stronger model if there is one, at the repair the review of TIMPVMS13 made itself (`held`, `release` in
`microsoft-contacts-parts.ts` and `microsoft_contacts.ts`): the orchestrator read it, no independent agent did.

## Traps

- `packages/server/src/connectors/call.ts` and `packages/egress` are not ours: TIMPVG's S10c repaired the cleaning there: an
  access token echoed in JSON `\u` escapes no longer reaches a page, and since the join with TIMPVG our test covers that form.
- Files of TIMPV1 (define, run, answer, cells, table, wait, kit, cases, registry beyond our line) are not changed here.
- `SOURCE_LIMITS.pageMs` is 12,000: `pace.maxCalls` times `timeoutMs` may not pass it (now 3 times 4,000).
- Before a full verify or a K gate: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze`, with the
  count of tenants before and after. It fails with "platform.ads_alarms does not exist" until a small test run has migrated
  the test database.
- A full verify takes about 50 to 60 minutes; run it with `taskset -c 0-2` and nothing beside it.
- `frozen --reviewed` needs a full clone and a committed merge.
- Red by its milliseconds alone, not ours: `packages/intake/test/plan-size.test.ts`, "50 tables of 500 columns".
- Red by chance, not ours: `inbox/ai/kpi.test.ts` line 215, `isolation/reports` T10B case 3. Green three times alone, and named.
- TIMPVG adds to the same lists and the same group of texts: keep both sides in a merge.
- `microsoft_calendar` reads the same `OAUTH_MICROSOFT_*` variables: one Microsoft app with the permissions of both.
- Known and open (ARCHITECTURE, the track's section; TIMPVM-F2): two outages, one at each question for a person, still give a
  wrong deletion; a mailbox whose first three answers are empty 204 or 304 ends `done` without a row (the kit's `empty-body`
  asks for it); a folder above the listed ones that answers 400 or 403 once is passed over without a second question.

## Deploy:

Nothing to migrate. Two optional variables, `OAUTH_MICROSOFT_CLIENT_ID` and `OAUTH_MICROSOFT_CLIENT_SECRET`, for the client app and
the job worker. `intake.microsoft_contacts` is off and is granted to no customer before 12.TIMPVM-1 to 12.TIMPVM-4 of
`docs/HUMAN_TODO.md` are done. The two conditions in the code are met: TIMPVM-F3 is closed (main's repairs 26), and TIMPVH is in
main, so no workflow step can call an operation of the connector.

## HUMAN_TODO

All in `docs/HUMAN_TODO.md`, to be done in this order:

1. 12.TIMPVM-3 Microsoft's terms for Graph, read for this use (nobody has read them for it)
2. 12.TIMPVM-1 the app in Microsoft Entra (shared with the calendar, see 12.TSCH2-2)
3. 12.TIMPVM-2 publisher verification
4. 12.TIMPVM-4 the live check
5. 12.TIMPVM-5 the text for a customer's administrator
6. 12.TIMPVM-6 the trial in one test workspace

## Owed by TIMPVW (order 79)

The screens to connect, choose and start. The caller keeps the account's id beside the mark and compares it before every read
(TIMPVM-F2 in `autobuild/FINDINGS.md`).

## Results of the closing

- `pnpm verify` on 57fbfe145 (main f4948a84 merged in), alone, on a new `erp_test`: exit 0 in 3,123 s; 111,175 tests passed, 0 failed,
  64 skipped (2,495 files passed, 35 skipped).
- `pnpm kpi:k1 --gate`: FIRST run exit 1 (one case of 3,831, `isolation/lifecycle.test.ts` line 1097, a preparation that did not start: TIMPVM-F4
  in `autobuild/FINDINGS.md`, not our code); second run on the same database exit 0, 0 leaks; the file alone three times green.
- `pnpm kpi:k6 --gate` exit 0: navigation p95 57.8 ms, shell 320.9 kB gzip (main's last reading in KPI_LOG: 320.77 kB). Both built:
  main f4948a84 320.81 kB, this branch 320.89 kB, so this track adds 0.08 kB.
- `pnpm test:e2e` exit 0 in 2,065 s: 209 passed.
- `frozen --reviewed` ok (54 files), `e2e-gate --reviewed` ok; deleted files against main f4948a84: none.
