# TAS1S02b · The shapes of a turn

Covers Q46.21. Build: opus, high. Needs: nothing.

## Outcome

The input and output of a turn exist as schemas and types that server and browser share. No procedure yet: TAS8 brings `contract/assistant.ts` and the feature keys, TAS1S04 adds the procedures there.

New file `packages/api-contract/src/schemas/assistant.ts`, exported from `schemas/index.ts` as its neighbours:

```ts
export const TURN_TEXT_MAX = 8000; export const TURN_FILES_MAX = 5; export const TYPED_PARTS_MAX = 200; export const STATEMENT_MAX = 400;
export const TURN_STATES = ['working', 'done', 'stopped', 'cancelled', 'failed'] as const;
export const TURN_REFUSALS = ['feature_off', 'assistant_off', 'support_session', 'preview', 'conversation_closed', 'conversation_full', 'user_day', 'tenant_day', 'empty'] as const;
// assistantSendSchema, a strict object:
//   { turnId: uuid, conversationId: uuid | null, text: string (0 to 8,000), files?: uuid[] (at most 5), typed?: { from: int, to: int }[] (at most 200),
//     place?: { pageId?: uuid, typeId?: uuid, recordId?: uuid }, lastSeq?: int >= 0,
//     spoken?: { heardSeq: int >= 0 | null } }
// assistantTurnIdSchema: { turnId: uuid }
// assistantTurnSchema:
//   { turnId, conversationId: uuid | null, state, code?: string, progress: { key: string, typeId?: string }[], retryAfterMs?: int > 0,
//     message?: { seq: int, parts: AnswerPart[], stopped: 'done' | 'step_limit' | 'declined', createdAt: string }, statement?: string (at most 400) }
export type AssistantSend; export type AssistantTurn; export type TurnState; export type TurnRefusal;
```

- `from` and `to` count UTF-16 units, as `slice` does. The schema takes any whole numbers from 0 to 8,000: ranges that are reversed, touching, overlapping or past the end are no error of the request; the server's own reading (TAS1S07) makes "no permit" of them.
- `lastSeq`: the `seq` of the last answer the browser showed. Without it, or with another one, a "yes" in words confirms nothing (S13, P20).
- `spoken`: there when any part of the text came from the microphone. `heardSeq`: the `seq` of the answer whose `statement` was played **to its end**, else null. A spoken "yes" counts only when it equals `lastSeq` (TAS1S06c); the runner fills it (TAS1S11a).
- `retryAfterMs`: only while another call holds the turn, 3 other turns of this user are being worked on, or the provider or the database is busy: wait that long, and do not count the try (P1).
- `progress` holds catalog keys, never data.

In `schemas/ai.ts`: `answerPartSchema` gains `{ kind: 'page', pageId: uuid, recordId?: uuid }` (a page the user can open by pressing); `PROPOSAL_STATES` gains `'running'` and `'unknown'` at the end. `PROPOSAL_ACTIONS` stays: `'action'` and its card come with TAS1S05, because the card is TAS8's type.

## Read

- `packages/api-contract/src/schemas/{ai,index}.ts`, `contract/ai.ts`; `packages/blocks/src/hooks.ts` lines 236 to 290 (`AskPart` mirrors `AnswerPart` by hand); `packages/server/src/ai/parts.ts` (`ComponentPart`), `ai/proposals.ts` (`ProposalRow.state`)
- every other user: `grep -rln "AnswerPart\|AskPart\|answerPartSchema\|PROPOSAL_STATES" packages apps e2e tools --include=*.ts --include=*.tsx`

## Owns

- `packages/api-contract/src/schemas/{assistant,index,ai}.ts`; `AskPart` in `packages/blocks/src/hooks.ts`; what the compiler then asks for in `packages/server/src/ai/{parts,proposals}.ts`, `packages/runtime/src/data`, `packages/server/test/ai-eval/{runner,checks}.ts`; new `packages/api-contract/test/assistant-turn.test.ts`

## Do not change

- What `ai.ask` and `ai.converse` answer: no present answer may hold a `page` part or the two new states. The chat block's look; `schemas/screen.ts` (TAS10); `packages/api-contract/src/contract/**` (no procedure, no feature key).

## Interfaces

- `checkDisplayCall` of the chat keeps giving only record, table and chart. Where a `switch` over the kinds needs a case, the chat shows nothing for `page`, treats `running` like a begun proposal and `unknown` like a failed one, without a new text.

## Done when

- `assistant-turn.test.ts` proves each limit at its edge (8,000 and 8,001 characters, 5 and 6 files, 200 and 201 ranges), that reversed and overlapping ranges pass the schema while `-1` and `1.5` do not, an unknown member is refused, `spoken` with a number, with null and without its member (refused), an empty text is accepted (the server decides whether it is `empty`), the `page` part and both new states
- The named suites pass; no present test needed a change of what it expects
- The commands below pass and the report has its `Verify: exit 0` line

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate
runs them again). Last, when every file is final, one full `pnpm verify` to its end, in the background, nothing edited and nothing else running meanwhile (17 to 27 minutes):

```sh
mkdir -p .tmp/tas1; cat > .tmp/tas1/verify.sh <<'SH'
L=.tmp/tas1/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas1/verify.sh TAS1S02b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S02b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S02b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Compare the names with the block above letter by letter: TAS7 and TAS2 build on them. Check that old browsers and the chat block still take every answer they get today. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

Procedures (TAS1S04), the action card (TAS1S05), any screen (TAS7).

## Rules for this step

- **Rule 14 and 15:** nothing to search for: Zod schemas on the pattern of `schemas/ai.ts`. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S02b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
