# Independent review of merge a3b324f341 (TAS1 5083fb3adb + main ac70546eec)

Read only, from the commits. No tests, build, database or browser were run. The only thing executed
was `tsc --strict` on an 11-line copy of the types of finding 1, outside the repository.

## Findings

### 1. MUST: `packages/blocks` does not typecheck, so `pnpm verify` cannot pass

Place: `packages/blocks/src/blocks/chat/parts/ProposalCard.tsx:515-527`, `:551`, `:565` (new in main)
against `packages/blocks/src/hooks.ts:309-310` (widened by TAS1). Git merged both without a conflict.

Proof, `hooks.ts` in the merge:

    action: 'create' | 'update' | 'workflow' | 'action';
    state: 'proposed' | 'confirmed' | 'dismissed' | 'failed' | 'expired' | 'running' | 'unknown';

`ProposalCard.tsx` in the merge knows only what main had:

    const ICONS = { proposed, confirmed, dismissed, failed, expired, begun } as const;
    const DONE: Readonly<Record<ProposalPart['action'], string>> = { create, update, workflow };
    const icon = unsure || (part.begun && part.state === 'proposed') ? 'begun' : part.state;
    <path d={ICONS[icon]} />

`tsc --strict` on these types: TS2741 (`action` is missing in `DONE`) and TS7053 (`running` cannot
index `ICONS`). The package's `typecheck` is `tsc --noEmit` with `strict`.

At run time the same gap shows raw catalog keys: `stateKeyOf` makes `proposal.state.${part.state}` and
`cardOf` makes `proposal.${part.action}`, but `en.json` has no `records:chat.proposal.state.running`,
`...state.unknown` or `...proposal.action`.

Smallest repair: `running` and `unknown` in `ICONS`, `action` in `DONE`, and the catalog texts for the
two states, the title and the "done" word of `action` (`en.json`, `ar-XB.json`), with a card test for
each. Do not narrow the types with a cast: the server does send these values.

### 2. SHOULD: the chat offers a Confirm that the server always refuses

Place: `packages/blocks/src/blocks/chat/proposal.ts:137` (`complete`), `ProposalCard.tsx:389`,
`packages/runtime/src/data/RuntimeDataProvider.tsx:478`.

Proof: the turns of the assistant are stored in the same conversations, and `listConversations` filters
by tenant and user only, so the chat opens them. An open create or update of a turn arrives with `card`,
`cardHash` and all values. `cardOf` looks at neither `card` nor `cardHash`, so the card is `complete` and
has Confirm. The chat's runner sends the id alone:

    const outcome = await askCall(() => ai.actionConfirm({ proposalId }));

`confirmProposal` asks `refusalOfCard` for each unseen row with a `turnId`:

    return seen === cardHashOf(card) ? null : new ProposalRefusal('card_changed');

`seen` is undefined, so every press is refused; the user reads "This did not work. Try again." each time.
It fails closed: nothing is saved. TAS1S05 counted on "The old chat shows such a part as nothing", which
main's new card ended. Nobody meets it before `assistant.core` is on and turns are sent.

Smallest repair: in `cardOf`, `complete` is false when `part.card !== undefined` (both branches); the card
then says that it cannot be confirmed here. Do not send `cardHash` from this card: it draws its own rows,
not the server's card, so the hash would claim that the user saw what they did not. Test: a part with
`card` has no Confirm.

## Checked, no finding

1. `shown.ts`, `proposals.ts`. `proposals.ts` is TAS1's file unchanged; main's change is in `shown.ts` line
   for line and exists once (`showParts`, `partOf`, `workflowPartOf`, `shownWorkflows` have one definition).
   - The rule uses the state of `stateNow`, so `proposed` (also begun, and the older begun form of a turn)
     holds all values or none; `expired`, `unknown`, `failed`, `dismissed` may hold a part of them and cannot
     be confirmed.
   - `running` may hold a part of the values and can be finished by a press. This is safe: one that a person
     began was confirmed with its card; one the switch began needs the hash of the card of now
     (`isUnseen`), and a hidden card is refused.
   - Kind `action` returns before values and workflow and is told by its card alone. A hidden card gives a
     bare part, `expired` when it was open.
   - No way was found to confirm something that was not shown. Main's two changed tests are in the merged
     `actions.test.ts` whole.
2. Joints. For each of the other files both sides changed, the diff of the merge against TAS1 is main's
   diff, except `autobuild/kpi.json`, where K5 (changed by both) is main's value.
   - Main changed nothing in `packages/api-contract`, no migration, no feature key and no table list. So no
     new procedure needs a rule row (`tools/checks/assistant-actions.mjs` demands one for each procedure of
     the contract), and TAS1's export and restore lists stand alone.
   - Sign-in, permissions, tenant isolation: main's `role-safety.ts`/`role-check.ts` and TAS1's
     `middleware/context.ts`/`rpc.ts` do not meet. `apps/workspace` makes its API with `createApp`, whose
     reader is the `FreshRuntimeReader` TAS1 now asks for.
   - The shell entry `chat` of main is registered once, in `procedures/ai.ts`, beside TAS1's changes.
   - `pnpm-lock.yaml` has TAS1's `@orpc/client` for `packages/runtime` on top of main's file.
3. `AI_STAND_IN_FILE`. Read only with `APP_ENV` `development` or `test`, and only on the stand-in, which
   answers when no AI setting is set. A hosted app has `production` or a name such as `staging`; the hosted
   test mode refuses `development`, `test` and empty (RUNBOOK). TAS1's turns use the same lookup:
   `runModelSteps` (`turns/call.ts`) by `standInModel`, `mockTurn`, `scriptedStep`, `fixtureFor`; `askModel`
   (`turns/permit.ts`) by `mockTurn`. No `fixtures.find` is left outside `fixtureFor`.
4. Run files. `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` are TAS1's blobs; the archive has no
   difference to main; no file of main is deleted; no conflict marker is left in the shared documents.

Verdict: not sound, `packages/blocks` does not typecheck (finding 1); the two hand-resolved files are right.

## Second look: db41538fb3 (the repairs)

Read only, from the commit; nothing was run, so the typecheck and the tests are judged by reading.

- Finding 1 is closed. `ICONS` has `running` and `unknown`, `DONE` has `action`: every member of the two
  unions of `hooks.ts` has its entry, without a cast. The keys `proposal.action`, `proposal.done`,
  `proposal.state.running` and `proposal.state.unknown` are in both catalogs. The two catalogs have the
  same keys, and each letter of the new `ar-XB` texts is the one the other texts use for it.
- Finding 2 is closed. `cardOf` has `!ofTurn` in `complete` of the workflow and of the create and update,
  and an `action` is never complete, so `confirm` in `ProposalCard.tsx` is null for each. `cardHash` is not
  sent from this card. A begun one offers "Check again" and no Confirm.
- The tests prove it. The same create, update and workflow have Confirm without `card` and lose it with
  `card`, open and begun. An `action` is drawn in every state with its words and its buttons, without a raw
  key. The two new states are in the table of states of an ordinary proposal.
- Ordinary proposals (no `card`) are as before: `ofTurn` is false, so `complete` has its old value. Their
  title always has a name or null, so the heading takes the old branch; `workflow && name` equals
  `name !== null`, because an empty name was made null already. The record's place is left out for the new
  kind only.

No new finding.

Verdict: sound
