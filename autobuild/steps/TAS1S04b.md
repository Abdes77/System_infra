# TAS1S04b · after TAS8: the stop reaches a running turn

Covers Q46.34. Build: opus, high. Needs: TAS1S04.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

After staff switch the assistant off, or take the key from one tenant, no model request starts and no save runs later than 10 seconds (all tenants) or 30 seconds (one tenant). TAS1S10b measures it (KAS10).

- **`ctx.features` is fixed when a request starts**, from a cache of 30 seconds, and a call then works for up to 25 more: together too long (S15). So `TurnDeps.state` reads the tenant's state again through the runtime reader (`packages/server/src/middleware/runtime.ts`): its cached value **before every request to a model** (each step, the first of a fallback run, the request for a permit), past the cache before each save (`state({ fresh: true })`). **Asked twice for a save**: when it is decided and again inside `confirmProposal`, after the lock and before `running` (TAS1S06b, S08); no save trusts an earlier look. `featuresOn` needs `assistant.core`, `ai.chat`, `ai.history`, `ai.actions`, and the tenant's status and billing state must still allow it. Find out how a handler reaches the app's reader and give it to `TurnDeps` in the one way the request context already uses; no second cache and no import of `billing/` or `auth/`.
- The mode comes from `assistantMode()` (TAS8: a cache of 5 seconds and at most 4 for a read).
- `turns/call.ts` declares `AssistantMode` a second time: use the type of `assistant/mode.ts` (`import type`).
- `off` or features gone: outcome `stopped`, code `assistant_off`, ended as TAS1S03c does, with what was saved. `read_only`: the turn goes on, nothing may be saved or proposed. `ask_always`: everything is asked.
- **`assistantFiles.add`** (TAS9, in `main`; it does not ask the switch today): with the mode `off` refused before anything is stored or read, `VALIDATION` with `{ path: '', code: 'assistant_off' }`, in the form its other refusals have. In `read_only` and `ask_always` it stays open: the user puts a file of their own into their own question, no data of the workspace changes. `get` and `remove` stay open in every mode: one's own file, and a user must be able to take it back.
- **`ai.ask` and `ai.converse` are not refused**, though they do not ask the switch either: the old chat stays as it is for tenants without `assistant.core` (design D17), it saves nothing by itself, and its stop is the key `ai.chat`. The switch stops the assistant, not the chat; a test pins that, and the RUNBOOK says it (TAS1S15), so that nobody who presses `off` believes that every model call has ended. `ai.actionConfirm` is TAS1S06b's. `voice.*` is not in `main`: its track adds the same (one line in the report under `For TAS3:`).
- **The front door** (P17): where limits are enforced, `packages/server/src/limits/front-door.ts` counts a request as in flight while its model thinks, so four thinking turns make a tenant's fifth request, `cancel` too, wait 2 seconds and get 429. Limits are not enforced today, and `docs/HUMAN_TODO.md` 12.T06C-3 leaves that rule to the owner. So change nothing there: prove the present behaviour with a test in observe mode (`cancel` passes while four turns think), and add to 12.T06C-3 one sentence that the assistant is a reason to settle it before `LIMITS_ENFORCE=1`.
- From TAS1S04: `depsOf` in `procedures/assistant.ts` is the one place where `state` is made. `model-callers.test.ts` names `runCall` once, as a call of a request; a job that starts the model adds its own check there.

## Read

- `packages/server/src/middleware/{runtime,context,tenant-state}.ts`; `assistant/mode.ts`; `packages/server/src/assistant/turns/{call,work}.ts`; `procedures/{assistant,assistant-files}.ts`; `limits/front-door.ts` (its head)

## Owns

- The wiring of `TurnDeps.state`; refusals in `procedures/assistant-files.ts`; one sentence in `docs/HUMAN_TODO.md`; new `packages/server/test/assistant/turn-stop.test.ts`

## Do not change

- `middleware/runtime.ts`'s cache time, `limits/**`, TAS8's `mode.ts`, what `assistantFiles.*` does while the assistant is on.

## Done when

- With a clock of the test: mode changed before the first step, in a tool, after a proposal, between two steps, and during a model request that then falls back to the second model: no further request and nothing proposed; the turn ends `assistant_off` and tells what was saved and what is still open. (The moment between a begun save and the save itself: TAS1S06b and S08.)
- The key of one tenant taken away one second after its state was cached, during a long call: no request and no save after 30 seconds; another tenant goes on
- `read_only` and `ask_always` between two steps
- `assistantFiles.add` with each of the 4 modes: refused in `off` only, with no row and no job left behind; `get` and `remove` answer in all; with the assistant on its suite passes unchanged
- `ai.ask` and `ai.converse` answer in all 4 modes as before; without `ai.chat` they are refused
- `cancel` answers while four turns of the tenant think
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S04b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S04b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S04b.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Add the times up from the switch to the last possible request, with every cache just filled. Look for a save that asks the state only at the start of the call. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

The stop at a confirm (S06b), the measurement (S10b), staff screens.

## Rules for this step

- **Rule 14 and 15:** this is special to the product (rights, asking, limits, audit), so no package search is needed; the loop is the AI SDK through `runModelSteps`, never one of our own. Reuse the functions named here; never write a second copy. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S04b: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
