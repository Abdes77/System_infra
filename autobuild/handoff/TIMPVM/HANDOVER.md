# TIMPVM: reading from Outlook contacts (Microsoft Graph)

State of 25 December 2026, 03:20 UTC. Branch `claude/final-build-timpvm`; main 72a6fb26 is merged in (`301fc5a60`).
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
- TIMPVMS12 built and reviewed (documents; TIMPVM-F3 proven by a scratch test, not repaired: it is TOAU's file).

## Half done

- **Review of TIMPVMS13** (`microsoft_contacts.ts`: nobody who answers is named as deleted once folders were left out; built, gate
  green, pushed). It is closed when `autobuild/archive/TIMPVM/reports/TIMPVMS13.review.md` is on this branch.

## Next three things

The steps run by hand, without `ab.mjs`: builder, gate of the brief, commit, push; reviewer who did not see it, gate, commit,
push. Briefs: `autobuild/archive/TIMPVM/steps/`.

1. The review of TIMPVMS13.
2. Merge main (fccd63fb6 or later): 367 commits ahead of this branch at 02:55 UTC.
3. Closing: prune; `pnpm verify` alone; `pnpm test:e2e`; `pnpm kpi:k1 --gate`;
   `pnpm kpi:k6 --gate` with the growth of the shell split between this track and main; `frozen --reviewed` and
   `e2e-gate --reviewed`; read the list of deleted files against main. None of these was run since the merge.
   Then "ready" to the chain session; no merge or push after it until "at the head, merge main".

## Traps

- `packages/server/src/connectors/call.ts` and `packages/egress` are not ours: TIMPVG's S10c repairs the cleaning there. Known
  until then: an access token echoed in JSON `\u` escapes reaches a page; our test leaves that one form out and says so.
- Files of TIMPV1 (define, run, answer, cells, table, wait, kit, cases, registry beyond our line) are not changed here.
- `SOURCE_LIMITS.pageMs` is 12,000: `pace.maxCalls` times `timeoutMs` may not pass it (now 3 times 4,000).
- Before a full verify or a K gate: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze`, with the
  count of tenants before and after. It fails with "platform.ads_alarms does not exist" until a small test run has migrated
  the test database.
- A full verify takes about 50 to 60 minutes; run it with `taskset -c 0-2` and nothing beside it.
- `frozen --reviewed` needs a full clone and a committed merge.
- Red by chance, not ours: `inbox/ai/kpi.test.ts` line 215, `isolation/reports` T10B case 3. Green three times alone, and named.
- TIMPVG adds to the same lists and the same group of texts: keep both sides in a merge.
- `microsoft_calendar` reads the same `OAUTH_MICROSOFT_*` variables: one Microsoft app with the permissions of both.
- Known and open (ARCHITECTURE, the track's section; TIMPVM-F2): two outages, one at each question for a person, still give a
  wrong deletion; a mailbox whose first three answers are empty 204 or 304 ends `done` without a row (the kit's `empty-body`
  asks for it); a folder above the listed ones that answers 400 or 403 once is passed over without a second question.

## Deploy:

Nothing to migrate. Two optional variables, `OAUTH_MICROSOFT_CLIENT_ID` and `OAUTH_MICROSOFT_CLIENT_SECRET`, for the client app and
the job worker. `intake.microsoft_contacts` is off and is granted to no customer before TIMPVH
and before TIMPVM-F3 (`autobuild/FINDINGS.md`, for TOAU: an expired client secret marks every connection for good) is repaired.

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
