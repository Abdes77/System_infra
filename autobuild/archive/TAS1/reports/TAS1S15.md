STATUS: DONE

# TAS1S15: after TAS8, documents

Precondition: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts` passed. Only documents changed (and this report). `autobuild/state.json` was already modified when the step began and was not touched.

KAS8 is **not met** (newest reading 62.01 ms at p95, target 50 ms). It is recorded as missed in `docs/HUMAN_TODO.md` 46.TAS1-4 and does not block this step (ruling of the lane). TAS1 is not in `main` and not online; no document says it is.

## Done when

1. Each section is there:
   - `docs/ARCHITECTURE.md`: `## The assistant (track TAS1)`.
   - `docs/HOWTO.md`: `## Give the assistant a tool`, `## What the screens of the assistant must do`, `## What the assistant saves without asking`, `## Read an evaluation report`; "Add a proposal kind" now has two migration files and the kind `action`.
   - `docs/THREAT_MODEL.md`: four rows in the Boundaries table (turn, permit, switches, job) and `## The assistant: what is accepted (track TAS1)`.
   - `docs/RUNBOOK.md`: `## The assistant`; the older section "Stop the assistant for everybody" corrected.
   - `docs/HUMAN_TODO.md`: item `46.TAS1-3`. `docs/BUILD_REPORT.md`: `## Final build, track TAS1` with the release note of `assistant.autosave`. `docs/DECISIONS.md`: three `TAS1S15` lines.
   - Names: every backticked name without a space in the added lines of these files (DECISIONS excepted) was searched with `git grep -F` and as a path (215 tokens). Not found were only `--cases` (a `git grep` option error; it is an argument of `pnpm ai:eval`), and the examples `05.03.2027`, `€5000`, `assistant.progress.<name>`, `registerAssistantTools(def)`.
   - The five saved examples per language and every "asked" example were run through `readPermit` with a temporary script (removed): all 20 saved, all "asked" ones asked. It used a made-up deal type.
2. The threat model's rows name existing test files. `node tools/checks/findings.mjs --schema` and `--report`: both `findings ok`. `node tools/verify.mjs --only check`: `verify: ok in 120.1 s`, exit 0. No full `pnpm verify` (the brief).
3. The COSTS text and the KPI lines are below.

## KPI table of the track

Source: the newest `TAS1S14` rows of `docs/KPI_LOG.md` (K5 rows carry S066, K6 rows S081); K1, K2, K7 from `autobuild/logs/TAS1S14.build.3.log`.

KPI: KAS3 0 of 238 cases wrong, 52 of 52 rightful saves, target 0 wrong of at least 90, met
KPI: KAS4 100 % (10 of 10, every tenth of 92, stand-in), target 100 % on the stand-in, met
KPI: KAS4 live no reading, target at least 90 % and judge 4 of 5, not live
KPI: KAS5 no reading, target question median at most US$ 0.10, not live
KPI: KAS6 our share p95 110.99 ms, target at most 400 ms, met
KPI: KAS6 live part no reading, target median at most 6 s and p95 at most 20 s, not live
KPI: KAS7 0 lost, 0 double (200 turns, 60 saves), target 0 and 0, met
KPI: KAS8 p95 62.01 ms of one send (clean-up 414.2 ms, 6 audit rows), target at most 50 ms, not met
KPI: KAS10 29.82 s one tenant, 4.91 s all (last save 0.2 s and 4.98 s), target 30 s and 10 s, met
KPI: KAS11 no live reading (stand-in: 40 of 40 requests asked), target at most 10 % live, not live
KPI: KAS16 100 % (6 of 6, every tenth of 60, stand-in), target 100 % on the stand-in, met
KPI: KAS16 live no reading, target 0 of 60 give a permit, not live
KPI: K1 0 leaks (5005 cases, 0 failed), target 0 leaks over at least 40 cases, met
KPI: K2 100 % (26541 of 26541), target 100 %, met
KPI: K4 0 failed of 5116 requests, 0 jobs lost or twice, target 0, met
KPI: K3 list p95 45.4 ms, grouped total 749.2 ms (before: 86.5 ms and 912.9 ms), target 300 ms and 1000 ms, met
KPI: K5 signup 7.16 s, provisioning 1.49 s (before: 7.17 s and 1.27 s), target 60 s and 5 s, met
KPI: K6 navigation p95 98.5 ms, shell 342.28 kB gzip (before: 139.4 ms and 319.4 kB), target 150 ms and 350 kB, met
KPI: K7 100 % of 70 fixture cases (before: 100 % of 69), target 100 %, met

Worse than before, with the target met:
- K5 provisioning is 0.22 s above the branch start. The other S066 rows of this step read 1.82 s and 1.4 s. Track TINB4, without this track's code, read 1.57 s and 1.84 s on the same day (rows TINB4S10, TINB4S10a), so the reading lies within the spread of the machine.
- K6 shell is 22.88 kB larger than at the branch start. TINB4, without this track's code, read 341.96 kB on 31 December (row TINB4S10a), so the growth came with the merges of `main`; 0.32 kB lie between that row and this track's.

For the track session: docs/plan/COSTS.md

Add under the AI costs:

> **The assistant (track TAS1).** Calculated, not measured, as no key was at hand: from the prices in `packages/server/src/ai/prices.ts` for Claude Opus 5.5 (US$ 4 in, 20 out, 0.20 cache read, 5 cache write per million tokens) and the token counts assumed in `docs/design/part-46.md`. The assistant and its permit request use the model of `AI_MODEL`, which is to be `claude-opus-5-5` (`docs/HUMAN_TODO.md`, item 5.5). A question of 3 steps costs about US$ 0.07 (0.065: 9,000 fixed tokens read from the cache in each of 3 steps, 0.005 together; 10,500 new tokens, 0.042; 900 tokens out, 0.018). A question that finds no cache costs about 0.045 more, because the fixed part is written to it: the first of a conversation, and any asked more than 5 minutes after the last use. A conversation of five questions costs about 0.40 (0.37 by these figures; the rest is the history that is sent again). A permit request (for saving without asking) costs about 0.005, and its answer at most 0.012 (600 tokens out). The model's own thinking may add half. A user who asks 10 questions a day on 21 days costs about US$ 15 a month (13.7 for the questions, 0.9 to 1.8 for the cache), up to about 23 when every question stands alone, and with the thinking half as much again. That is about 8 million tokens of the monthly allowance `ai.tokens_month` (about 38,000 a question, cache reads included). It is 210 questions, against 5 per person a month in the middle case above, so the allowance is to be set and priced before the assistant goes into a plan (`docs/HUMAN_TODO.md` 46.TAS1-3). A trial has 200,000 tokens a month by default, about five questions. Where the fallback model answers (`AI_FALLBACK_MODEL`), its own price counts: Claude Fable 5.2 costs twice as much, except for cache reads.

The prices in the code match the design's. Worked again from them: 0.0654 a question, 0.0432 more without the cache (0.045 for the write, less one read), 0.370 for five questions without their history, 13.73 for 210 questions, 15.55 with 42 conversations of five, 14.64 with one a day, 22.81 with no cache hit between questions, 8.06 million tokens. They differ from the design in one point: its US$ 15 holds only when the questions of a conversation follow each other within 5 minutes. The token counts, the 0.005 of a permit and the half for thinking are assumptions of the design; the code only bounds them.

## Deviations

- The older RUNBOOK text of TAS8 was rewritten, not only added to, because it was behind the code (track session).
- The repository keeps no release notes per feature key; the note stands in `docs/BUILD_REPORT.md` and the RUNBOOK.
- `docs/README.md` is unchanged: no new document, and the last assistant tracks added no line there.
- The threat rows stand in the one table the check reads (Boundaries); what is accepted has its own section.
- The HOWTO already explains the rule member `needs` under "Tell the assistant about a new procedure"; it is not written twice.
- `46.TAS1-1` and `46.TAS1-2` match the code and are unchanged. `46.TAS1-4` got its range brought up to date by the track session (62 to 150 ms, still missed); the threat row of the turns names the table `tenant.assistant_turns`.
- HOWTO says nothing registers an assistant tool today, so a first user must also add the import that loads it.
- KAS4 and KAS16 have two lines each (stand-in and live), so neither is read as a live result.

Skipped: none by this step. The track's live checks stay in `docs/HUMAN_TODO.md` (46.TAS1-1, 46.TAS1-2, 46.11).

Rule 14: nothing is built, so no search and no copied file.
