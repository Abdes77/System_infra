STATUS: DONE

TKNW2S01: the fact look-up for every automation (`look_up_facts`) in the knowledge module, the inbox as its first caller.

Verify: exit 0 in 1318 s

## What was built

- `packages/server/src/knowledge/look-up.ts` (exported from `knowledge/index.ts`): `PromptFact`, `factsBlock`, `LOOK_UP_FACTS`,
  `LookUpFactsInput`, `lookUpFactsTool(tenantId, seen, options)`, `lookUpFactsResult`, `MAX_FACT_LOOKUPS`, `LOOK_UP_FACTS_LIMIT`,
  `LookUpFactsOptions`, `FactRetriever`.
- `packages/server/src/ai/prompt-data.ts`: `dataText`, `dataLine` moved unchanged; `inbox/ai/prompt/text.ts` re-exports them.
- Inbox: `tools/knowledge.ts` holds only its `LOOK_UP_FACTS_OPTIONS`; core facts in the business block; `look_up_facts` through
  `turnTools`' `extra` when `knowledge.core` is on (flag from the runtime row `runReply` already holds); the guard admits the figures
  of core and looked-up facts; render version 3.
- HOWTO item 5, DECISIONS lines, THIRD_PARTY rows.
- The unfinished implementation in the working tree was kept where it matched the brief; the tool and `factsBlock` were moved.

## Done when

1. `pnpm verify` (detached, by `tknw2-gate.md`): `Verify: exit 0 in 1318 s`. Second run; the first ended `exit 1 in 1571 s` with one
   failing test outside the track (below).
2. `pnpm test packages/server/test/inbox/ai packages/server/test/knowledge`: `Test Files 23 passed (23)`, `Tests 431 passed (431)`,
   `KK4 reach 24 of 24 (system text 9, tool result 15)`. TINB3's and TKNW's tests unchanged; the only edit of `render.test.ts` is
   the added line `3: '<hash>'`.
   - Wall time alone: `knowledge/look-up.test.ts` 9.0 s (17 tests), `inbox/ai/knowledge.test.ts` 15.8 s (9 tests).
3. `grep -rnE "from '[^']*inbox" packages/server/src/knowledge packages/server/src/ai`: no output (exit 1).
   `grep -niE 'inbox|customer|reply' packages/server/src/knowledge/look-up.ts`: no output (exit 1).
4. `docs/DECISIONS.md` ends with the three required lines, in the brief's order.
5. `THIRD_PARTY.md` has rows for `knowledge/look-up.ts` (`factsBlock`), `ai/prompt-data.ts`, `prompt/text.ts` (says the two helpers
   moved), `guard.ts` (amounts) and `knowledge-set.ts`.

Also: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## Finding

- TKNW2-01-1 (`autobuild/FINDINGS.md`): `test/isolation/schedule.test.ts` "TSCH attack 10" red in the first full run only; passes
  alone (12 of 12) and in the second full run. The step touches nothing of the schedule.

## Code reuse

No package search: platform-specific code. Reused `coreFacts`, `retrieveKnowledge` (TKNW), `turnTools`, `runModelSteps` and the AI
SDK's `tool()`. From the owner's repository: the items in `THIRD_PARTY.md`.

Deviations: a schema-invalid input is answered `status: rejected` with a fixed sentence (no option for it) and does not count as a
call. Through the AI SDK such a call ends at the SDK's own input check before the tool runs, so the model reads the SDK's error
there; nothing is read either way (line in `docs/DECISIONS.md`).

Skipped: none.

UI: none (no screen in this step).
