# TAS1S03d · after TAS8: the clean-up of turns

Covers Q46.24, Q46.39. Build: opus, high. Needs: TAS1S04.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

Turns that nobody ends are ended, and rows go after a day. Built after TAS8 because the text "stopped" stands in its server catalog.

**Job `assistant.turns.expire`** (`packages/server/src/jobs/assistant-turns-expire.ts`), registered with the other jobs, queue `bulk`, feature `core` (a tenant that lost `assistant.core` must still be cleaned), in two forms:

1. **Daily** (86,400 seconds, one a tenant, on the pattern of `jobs/ai-conversations-expire.ts`): at most 500 rows a run, a full batch answers `again`. **Ending**: the ids are read **without a lock**, then one `endTurn` a row with no other transaction open: it locks conversation, turn and proposals itself, and a batch that held the turn would make it wait for its own caller. A row somebody else took meanwhile (`TurnLostError`) is passed over. **Only the deletion** uses `for update skip locked`, turn before proposal, and looks at `owesEnd` again under the lock. First it ends rows past `expires_at` that are `working` without a live lease, **or `cancelled` and still owe their end** (`owesEnd` of `store.ts`: a proposal of the turn has no conversation yet); then it deletes rows past `expires_at` that are ended **and owe nothing**, **and in the same transaction the proposals of those turns that never got a conversation** (they would stay for ever, with their input; P14).
2. **For one turn**: `storeInTurn` queues the same job with `{ turnId }` for 15 minutes later (`enqueueJob` with `runAt`) in the transaction that stores the **first** proposal of a turn. If the turn is then still `working` with no live lease, or `cancelled` and owes its end, it is ended. So a save whose tab was closed is told within 15 minutes, and not only with the user's next message (P3). Turns without a proposal queue nothing.

- **The job is no user** (S21): it runs no action, no read of records and no model. A `running` proposal with evidence (`carriedOut`) becomes `confirmed`; another stays, and is shown as `unknown` for `once` actions, to be pressed again for the others. It writes through `endTurn` with `lease: null` (`lockLeft`), the turn's own `user_id`, its **own** `access_digest` as `digest` and its grounds; never a digest worked out by the job: that would open the conversation to a user whose rights have changed since. They are still told of the save, and of nothing else (`savedParts`, TAS1S03c). No text but the question and the catalog's, in the user's language if it is stored somewhere cheap to read, else the tenant's.
- One bad row is logged by its id and passed over; the rest goes on (P8).
- Statements use `(tenant_id, expires_at)`; no work for a tenant without due rows beyond one small read.

- **`owesEnd` is asked in a statement of its own after the row lock**: in one statement with the lock it reads `ai_proposals` as they were before the wait. The form for one turn passes `freeForMs` in its `LeftTurn`; for a turn past its day it plays no part.

## From the second review of the tables

- `ai_proposals` is exported and readable by `erp_admin`, also a row that has no conversation yet and only a `turn_id`. Leave rows with `conversation_id is null` out of the tenant export (`packages/server-admin/src/lifecycle/export.ts`; this step owns the change and its test beside "export-delete"), with the least possible code. If the export has no place for a condition on a table and one would need a new mechanism, change nothing and accept it in one DECISIONS line with the reason.
- After a restore of the whole database, turns come back with passed leases and a passed `expires_at`: a test that the job ends and deletes such rows, told where they saved something.
- From TAS1S03c: `endTurn` throws `TurnLostError` for a row somebody else took: skip it, no error. It sets the user of the turn on its writes itself; give the job's actor in `EndPort`.

## Read

- `packages/server/src/jobs/{ai-conversations-expire,assistant-files-sweep}.ts` and where they are registered; `packages/jobs/src/enqueue.ts`; `packages/server/src/assistant/turns/{end,store,proposals}.ts`; `docs/HOWTO.md`, "Add a job"; the README of `packages/server/test/isolation-jobs`

## Owns

- The job, its registration, one call in `packages/server/src/assistant/turns/proposals.ts`; its isolation case; new `packages/server/test/assistant/turn-expire.test.ts`

## Do not change

- The conversations' job; `@erp/jobs`.

## Done when

- Run twice at once and killed between two batches: the same result, no row ended twice
- **Cancelled after a save, the cancelling call killed before the end, in a new and in an existing conversation: told, and never deleted untold**
- Left with a save, with an open proposal, with nothing: each as TAS1S03c says; the proposals without a conversation are gone with their turn, those with one stay
- **A role changed between turn and job: the conversation is closed when the user opens it, says that something was saved and shows no value, text or open card**
- **Nothing waits for itself**: 20 rows to end in one run with a `lock_timeout` of 2 seconds: all ended; a turn that comes to owe its end between the read and the deletion: not deleted
- One poisoned row among 501: the other 500 are done, the job does not fail for ever
- A turn that is still being worked on, or just taken by `continue`, is left alone by both forms; end against job against cancel 200 times without `40P01`
- Its isolation case: a run for tenant A touches nothing of B; `pnpm kpi:k1 --gate` counts the job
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
nohup setsid bash .tmp/tas1/verify.sh TAS1S03d > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas1/verify-TAS1S03d.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas1/verify-TAS1S03d.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; more than 1,000 s is no failure of this step. After a later edit of code run it again: the gate refuses a log older
than a changed file. A red test caused by an earlier step of this track is repaired here (unless its file is protected) and named under `Deviations:`; one that has nothing to do with the track and is
red twice is `STATUS: BLOCKED` with its name. Report lines the gate looks for stand alone, from the first character: `Verify: exit 0 in <n> s`. The report also has `Rule 14:` and `Reuse:`.

## For the reviewer

You did not see the work. Ask what this job could do that the user of the turn may not do any more. Look for a row that comes back every day. If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: the full run is the builder's, in its log, it takes 17 to 27 minutes (not four), and the acceptance
step runs it once more on the final code. Flag as MUST a second implementation of something the repository already has.

## Out of scope

The measurement with a million rows (S10b).

## Rules for this step

- **Rule 14 and 15:** the job queue of `@erp/jobs` is the tool; build no timer of your own. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S03d: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
