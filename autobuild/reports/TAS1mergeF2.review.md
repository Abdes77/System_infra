# Independent review of merge d4fc9d55ea (TAS1 5c9817c9c7 + main ebb138158a, base ac70546eec)

Read only, from the commits. No tests, typecheck, build or database were run.

## Findings

### 1. SHOULD: the assistant's roll-back does not say which version the user saw

Place: `packages/server/src/assistant/rules/builder.ts:34-39`, against `builder.rollback` of
`packages/api-contract/src/contract/builder.ts:59-77` (changed in main).

Proof. Main gave the procedure a guard, and says what happens without it:

    expectedVersion: z.number().int().optional(),
    ... Left out, it is not checked, and a version published meanwhile by somebody else stops being the live one.

`rollback` of `packages/config/src/server/tenant-store.ts` compares only `if (expectedVersion !== undefined && ...)`.
The row of the assistant is the one from before that change:

    about: 'Makes an earlier published version the current setup again, for everybody.',

The model is given this sentence and the schema, in which the member is optional, so nothing asks for it.
Nobody else would notice: a proposal waits up to 60 minutes (`PROPOSAL_MINUTES`), and the hash of the card
does not change when a colleague publishes, because the card has no row for the version
(`card.ts:49`: `SAYS_NOTHING = ['commandId', 'expectedVersion']`). A Confirm then takes the colleague's
version out of use unseen. It is always asked, needs the right to publish, and can be rolled back again.
This is no step back against TAS1 before the merge; main made the repair possible.

Smallest repair: let the `about` of the row ask for it ("... Give expectedVersion, the newest version of
builder.versions."). Surer: `checkAction` (`assistant/propose.ts`) refuses `builder.rollback` without
`expectedVersion` as `invalid_input`, with a test: proposed on version 2, a colleague publishes 3, Confirm
answers `conflict` and 3 stays live. `repeat: 'once'` stays right, as for `finance.periods.lock`: the
contract still takes a call without the version.

## Checked, no finding

1. Rows. `builder.rollback` is the only procedure of the client contract that main changed, and none is new;
   the other contract change is the staff contract, which the assistant does not reach. What main tightened
   for roles handed on: `signin.ssoSave`, `scimTokenCreate`, `directoryMapSet`, `webhooks.create`, `update`
   and all of `apiKeys` are `never`; `webhooks.resume` is `always` and its row is still true.
2. Checks that moved.
   - `runAction` calls the same handlers as a request (`callAsUser`), so the new judgement in the transaction
     (`holdingPublished`, `withCoverage`, `actingAs`) holds for the assistant's `webhooks.resume` too; the
     handler needs only `t.actor` and `t.db`, which the assistant's context has. TAS1 imports nothing that
     main removed or renamed (`coverageOf`, `heldRoles` of `scim/mapping.ts`, `holderNow`).
   - Start of a workflow: the assistant asks `checkButtonStart` for the proposal and `startButton` for the
     start, both main's. Another role's workflow is now `not_found`. The tool still answers the one refusal
     `forbidden` for all; a confirmed one is stored `failed` with `not_found` and answered 403
     (`procedures/ai.ts:162`, `from === 'action'`), as for one that is not there. No path of the turns, the
     resume or the clean-up tells the two codes apart. `startedRun` is still asked first, so a run that was
     started is found also after the role is gone.
   - Sign-out, the check of the build and the staff gate change only `POST /api/auth/sign-out` and the
     portal's sign-out; the assistant uses neither.
   - `assistant_mode` keeps its 4 s limit; its query has no parameters, so `typedTexts` changes nothing.
   - File storage: a 404 other than `NoSuchKey` now throws. `files/stored.ts` lets it through to be tried
     again, where it said `damaged` before. `picture_busy` does not concern the assistant: its pictures are
     cut, never decoded.
3. Tests and KPIs. In `actions.test.ts` both changes are whole: main's case expects `not_found` for both
   workflows, TAS1's import of `showParts` is from `shown.ts`. No other test, injection case or script of
   TAS1 expects `FORBIDDEN` of a start with another role's workflow. The worlds of TAS1 call none of the
   functions whose parameters changed. KAS10 waits for the statements `tenant_runtime` and `assistant_mode`,
   whose texts are the same. The diff of the merge against TAS1 in `packages`, `tools`, `apps` and
   `package.json` is main's diff, line for line.
4. Run files. `plan.json`, `state.json`, `SPEC.md` are TAS1's; the diff of `autobuild/archive` against main is
   empty; no file of main is deleted; no conflict marks; `docs/DECISIONS.md` lost no line of main.

To run, not a finding: `pnpm typecheck` now begins with `tsc --noEmit -p tools` (new in main), which for the
first time reads `tools/kpi/assistant/*.ts` and the test support they import
(`packages/server/test/assistant/{permit-support,turns-support,support}.ts`). Read by eye they hold no error
that was seen, but only that command proves it.

Verdict: sound

## Second look: f5b20d72d0, the repair of finding 1

Read only again; no test was run, the counts in `TAS1mergeF2.md` are the builder's. No MUST, no SHOULD.

1. The gap is closed on every path.
   - Propose: `use_action` is the only way a proposal of kind `action` comes about, and it always passes
     `checkAction` (`turns/proposals.ts:86`); the old chat proposes none (`proposeChecks`: no turn, `noAction`).
     Missing or `undefined`: `refusalOfMissing`; `null` or a text: the contract's schema.
   - Card, card hash, "yes": the row's own card shows `toVersion` and "Replaces version", a `note` still gets
     its row from `otherRows`, and the sentence of "yes" is made of the same rows. The hash does not follow the
     live version and need not: the stored version goes to the handler with the input.
   - Confirm, by press, "yes" or a repeat, runs the stored input, and main compares the version under its lock:
     `CONFLICT`, stored `failed` with `conflict`. Going on gives the model the stored input unchanged.
   - Unasked: never, the row is `always` and has no `covers`.
   - Left: a proposal stored before the commit, for at most 60 minutes. The feature is off; nothing to do.
2. `needs` is in the right place and is no second one. `serverMade` is the opposite, `ids` and `covers` say
   something else, and a required member of the contract would have changed main's API. One function
   (`neededOf`) serves the schema for the model and the check, so they cannot differ.
3. A proposal that was right before and is refused now: only a roll-back without the version, which is the
   purpose. The refusal says where to get it, and whoever may roll back may read it: `config.publish` is one of
   `CONFIG_GRANT_KEYS`, which `builder.versions` asks for; that list is newest first, so a cut keeps the newest.
   No other row has `needs`, and `givenSchema` is unchanged for them.
4. The four reasons are true, by the code. `finance.periods.lock`: the card's `old` is read anew
   (`lockedThrough`), and a lock only moves forward (`not_later`). `money.packs.apply`: `applyPack` takes the
   shipped version of the entity's country and writes nothing when it is there. `org.unitSave`, `org.groupSave`:
   `version_required` whenever `id` is given; without `id` it is a create. The versions that are required but may
   be null (settings, knowledge) are no gap: null means "there is none yet" and is compared.
5. The tests prove what they say: the refusal with its issue, no row and the schema; a real publish by a
   colleague between proposal and press, with the list of versions unchanged; the good case; `card_changed` for
   the period with the handler not reached. `rules.test.ts` reads the contract, so a new optional version fails
   it. Its limit: members at the top of an input whose name ends in "version" or "rev".
6. Texts: `assistant.card.replacesVersion` is in the server's catalog, in `en.json` and in `ar-XB.json`. No
   contract, frozen file, plan or state changed.

Verdict: sound
