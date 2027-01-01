# Review of TAS1S15

Reviewed: the diff 783b1b2fe1..36ff16f782 against the brief and the code. Nine problems corrected, in documents and in the builder's report only; no code and no frozen contract file changed. Behaviour was not wrong, so there is no new test.

## Problems found and corrected

1. **High, `docs/RUNBOOK.md` "Stop the assistant for everybody" and the DECISIONS line: what can still be confirmed after the stop.** The text spoke only of a proposal of the old chat "that is open when you stop", "for up to 60 minutes". The code asks no mode for any proposal without a turn (`refuseWhileStopped`, `packages/server/src/ai/actions.ts`), and `ai.converse` asks none either, so the chat goes on making new proposals that can be confirmed. An operator who waited an hour would have stopped nothing. Now: old chat yes, open and new ones, 60 minutes each, until `ai.chat` (or `ai.actions`) is taken away; a proposal of a turn no, in `off` and `read_only`, of every kind, begun or not; it can be confirmed again when the mode is loosened. Also said: in `ask_always` a press still saves, and without `ai.chat` the tenant's assistant stops too.
2. **High, the same section, "One tenant only".** It still said that `assistant.core` guards only the user's settings. It stops the turns and a press on their proposals.
3. **Medium, `docs/RUNBOOK.md` "The assistant", how fast the stop acts.** "At most 5 seconds" for all tenants is the cache alone; a read may take 4 more (`mode.ts`). Now 10 seconds, and a request under way ends by itself. `ask_always` stood as a way to stop costs; it saves only the permit requests.
4. **Medium, `docs/RUNBOOK.md`, provider down.** The seventh call does not always end the turn: a call refused by the provider is not counted and leaves it `working`; only a broken connection there ends it (`giveBack` in `turns/call.ts`).
5. **Medium, `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md` 46.TAS1-3, the allowance.** A trial offer also sets `ai.tokens_month`, 200,000 by default: about five questions of the assistant.
6. **Medium, the COSTS text in the builder's report.** See below.
7. **Medium, `docs/THREAT_MODEL.md` "The assistant acts as the user".** It still said that the switch stops nothing a user sees, and called five walls "not built" or "waiting for TAS1". Corrected, with the tests that prove them.
8. **Low, `docs/ARCHITECTURE.md` and `docs/HOWTO.md`.** Which mode stops a turn and which a press; "please" is also allowed in Arabic and not in Swedish.
9. **Low, the builder's report, K5 and K6 "worse than before, cause not checked".** `docs/KPI_LOG.md` has readings of 31 December without this track's code (TINB4S10, TINB4S10a): provisioning 1.57 and 1.84 s, shell 341.96 kB. This track's 1.49 s and 342.28 kB are not worse than those. Added to the report.

## The COSTS figures, worked again

The assistant and the permit request have the model `default`, which is `AI_MODEL` (`ai/tasks.ts`). It has no default in the code; `docs/HUMAN_TODO.md` says `claude-opus-5-5`. The prices match that row of `ai/prices.ts`.

| Figure | Text | Worked again |
| --- | --- | --- |
| question of 3 steps | 0.07 | 0.0054 + 0.042 + 0.018 = 0.0654 |
| without the cache | 0.045 more | 0.0432 |
| conversation of five | 0.40 | 0.370 without its history |
| 210 questions a month | 15 | 13.73, with the cache writes 14.64 to 15.55 |
| tokens | 38,000 and 8 million | 38,400 and 8.06 million |

Corrected: "three times 0.005" (it is 0.005 for the three reads together), and the missing condition of the US$ 15: the cache lasts 5 minutes, so it is up to US$ 23 when every question stands alone. The token counts, the 0.005 of a permit and "thinking may add half" are assumptions of the design that the code does not prove; the text says so.

## Checked and right

- The five saved examples in each of the four languages and every "asked" example, run through `readPermit` with my own script on a made-up type.
- The numbers of the ARCHITECTURE section against `budget.ts`, `store.ts`, `permit.ts`, `decide.ts`, `resume.ts`, `work.ts` and `proposals.ts`; the two-file migration recipe against 4611 and 4613; the tool and screen sections against `tools.ts`, `runner.ts` and `typedParts.ts`.
- The KPI lines against `docs/KPI_LOG.md` and `autobuild/logs/TAS1S14.build.3.log`. KAS8 stands as not met, by the lane's decision. The line `For the track session: docs/plan/COSTS.md` and the KPI lines kept their form.

## Commands

`node tools/checks/findings.mjs --schema` and `--report`: both `findings ok`. `node tools/verify.mjs --only check`: `verify: ok in 122.3 s`. No full `pnpm verify`, as the brief says.
