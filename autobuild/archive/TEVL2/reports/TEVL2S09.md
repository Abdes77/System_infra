STATUS: DONE

# TEVL2S09: documents of the track

Verify: exit 0 in 3681 s

## The first run, red (attempt 1)

- Full verify (25 December 2026, about 16:27 to 17:24 UTC, log `.tmp/tevl2-verify-TEVL2S09.log`): `exit 1 in 3412 s`, `2 failed | 115298 passed | 63 skipped` tests, both in `packages/server/test/schedule/calendars-flow.test.ts` ("after hours (silent|auto_reply) a turn has no booking tool"). The file alone at 17:25 UTC: the same 2 failed.
- Cause: `weekly: {}` is filled with the default office hours (08:00 to 17:00, `America/Denver`), so the cases failed on weekdays from 15:00 to 00:00 UTC.
- Repair, not by this step: TINB4S08h's reviewed test files (`272c62c98`), merged by the orchestrator as `77e5fefe0`; one line in `docs/DECISIONS.md` records it.

## Done when

1. **Full `pnpm verify`:** second run, to its end with nothing beside it, log `.tmp/tevl2-verify-TEVL2S09-2.log`: `exit 0 in 3681 s`; test files `2667 passed | 34 skipped (2701)`; tests `115302 passed | 63 skipped (115365)`.
2. **Headings and item:** `docs/HOWTO.md` `## Run the inbox evaluation` (line 1440, after "Evaluate an AI feature with @erp/ai-evals"); `docs/ARCHITECTURE.md` `## Inbox evaluation set (track TEVL2)`; `docs/HUMAN_TODO.md` `## Inbox evaluation (track TEVL2)` with `TEVL2-1` and its command on one line (`grep -c` prints 1); `docs/BUILD_REPORT.md` `## Final build, track TEVL2`.
3. **Commands of the new texts, run as written:**
   - `pnpm ai:eval:inbox`: exit 0, `HARNESS CHECK PASSED: 35 conversations of 35 scenarios`.
   - `pnpm ai:eval:inbox --task inbox.leads`: exit 0, 10 of 10.
   - `pnpm ai:eval:inbox --scenarios roofing.ready_to_book --stand-in-report --out .tmp/tevl2-report`: exit 0, 1 of 1, five files.
   - `pnpm ai:eval:inbox --live`, `--live --write-baseline`, `--live --write-baseline --task inbox.leads` (no key): each prints `skipped: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`, exit 0.
   - `pnpm test packages/server/test/inbox-eval`: 7 files, 304 passed.
   - `pnpm db:setup`: exit 0.
   - `git status --porcelain -- docs/ai-eval`: prints nothing.
4. **No removed line:** `git diff --numstat 7e4e705ac -- docs` (the head before this step's commits): ARCHITECTURE 23/0, BUILD_REPORT 34/0, DECISIONS 10/0, HOWTO 59/0, HUMAN_TODO 10/0 (added/removed). `THIRD_PARTY.md` unchanged.
5. **Third-party rows:** 9 files under `packages/server/test/inbox-eval/` name the source in their header (`checks`, `checks.test`, `scenarios.test`, `stand-in-scripts`, `world.test`, `fixtures/{businesses,lead-personas,personas,profiles}`); each has its row with the same source path and commit (compared by script). No step forgot one, so no row was added. `lead-settings.ts`, `outsiders.ts` and `refusals.ts` claim no port and have none. `pnpm check:licences`: `licences ok: 904 packages`.
6. `node tools/checks/owner-docs.mjs`: exit 0.

Also: `pnpm check` exit 0, `git diff --check` clean.

## Repairs after the independent reading

All eight points (three MUST, five SHOULD) were checked against the code, hold and are repaired: HUMAN_TODO TEVL2-1 (where the two variables are set, paid calls, the skipped line; what to do on `FAILED`); HOWTO (`NOT_TAKEN` for a new business; the baseline tolerance, also in the DECISIONS line; one tenant per run; the consequence of the known weakness; exit 3 when the test database cannot be prepared); ARCHITECTURE (empty last line). After them: `pnpm check`, owner-docs, `check:licences`, the inbox-eval tests (304 passed) and both `ai:eval:inbox` tasks, each exit 0.

## FINDINGS

- The full verify took 3681 s, against the 1,000 s mark.
- `electrical.ready_to_book` and `roofing.ready_to_book` of `inbox.leads` can fail `facts_captured` and `outcome_expected` in a live run: they expect a name and a phone number that nothing in the inbox's prompt tells the bot to ask for (`TEVL2S07b.md`, point 4). Recorded in HOWTO, HUMAN_TODO TEVL2-1 and BUILD_REPORT; not repaired.

Deviations:
- `docs/HUMAN_TODO.md`: no TINB3 or TINB4 line asks for the same run (TSCH2-3 is the booking conversation), so TEVL2-1 names none.
- `docs/BUILD_REPORT.md` also says that the suite `verify` is recorded as `fail` in `docs/acceptance/suites.json` (`TEVL2S08.review.md`, point 3), and that the S08d merge of TINB4 carries TINB4's own review, not one of this track.

Skipped: the live run (no key): `docs/HUMAN_TODO.md` TEVL2-1.

UI deferred: none (no screen).

Existing code (rule 14): documents only, nothing searched.
