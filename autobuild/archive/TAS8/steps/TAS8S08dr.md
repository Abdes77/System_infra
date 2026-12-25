# TAS8S08dr · Who reacts to a saved record

## Outcome

An unasked save could send a mail nobody saw, or do by a field what the assistant may only do with a question (cancel a booking, close a conversation). So a save is unasked only when nothing reacts to its type and event. Whatever acts on saved records registers itself.

**`packages/server/src/assistant/reactions.ts`** (no imports but types): `registerRecordReaction(name, (ctx, typeId, event: 'created' | 'updated') => Promise<boolean>)` (a name twice with another function throws); `reactsTo(ctx, typeId, event)` asks every entry, true when one is; an error counts as true; an empty registry is true.

Each entry is registered **at module level in the file that reads the records**; those files import only `assistant/reactions.ts` (no cycle). `assistant/index.ts` imports them all, so the registry is full in every process that asks; without that a web process would answer "nothing reacts".

| Name | File | True when |
| --- | --- | --- |
| `workflows` | `jobs/workflows-trigger.ts` | the tenant has `workflows.core` and `recordTriggersOf(tenantId, typeId)` has an entry whose trigger names the event, without looking at its `fields` and `when`, so rather once too often |
| `schedule` | `schedule/sweep.ts` | the type is the booking type the tenant's schedule is bound to (`readScheduleBinding`, `scheduleTypeIdsOf`): the sweep polls saved bookings and frees or moves their time, which `schedule.cancel` (`always`) does with a question |
| `inbox` | `inbox/sweep.ts` | the type is one of the types the inbox is bound to (`readBinding`, `typeIdsOf`: conversation, message, lead): what `inbox.*` does with a question |
| `formula.recompute` | `jobs/formula-recompute.ts` | never; the reason stands in a comment: it writes computed values and reaches nobody |
| `records.links.apply` | `jobs/record-jobs.ts` | never; the reason in a comment: delete rules only, no event of a save |

**The check** `tools/checks/assistant-actions.mjs` also reads `packages/server/src` and `packages/server-admin/src` and fails for a file that reads record events and does not call `registerRecordReaction`, or that calls it and is not imported by `assistant/index.ts`. Reading record events is: `onEvent(topic, …)` or a key of `outboxHandlers` whose topic starts with `record.` or is a wildcard that covers it
(`record.*`, `*`, `.*`), or the texts `record.created`, `record.updated` anywhere in code. **It fails closed**: a topic it cannot resolve to a text (a constant is followed in the same file and through a relative or `@erp/*` import to an exported `const`; a template or call is not) is an error that says: name the topic as a constant text, or register. The topics of today
(`BILLING_NOTICE_TOPIC`, `INBOX_MESSAGE_STAGED`, …) must all resolve. Code that **polls** saved records on a schedule cannot be seen by a check: `docs/HOWTO.md` says that it registers too.

**Fixtures**: one more case folder, `reactions/`, that breaks each rule above at once (direct topic, constant from another file, `record.*`, `*`, unresolved template, registered but not imported), with the whole sorted report as its `expect.txt` and the fake contract file of `rows/`.

**`docs/HOWTO.md`**: section "Tell the assistant that something reacts to a save": who registers (readers of events **and** jobs that poll saved records), where, with an example, and what `false` needs as a reason.

## Read

- `packages/server/src/workflows/triggers.ts` lines 40 to 110; `packages/server/src/jobs/{workflows-trigger,formula-recompute,record-jobs}.ts` (heads and register functions); `packages/server/src/cron.ts`
- `packages/server/src/schedule/{sweep,binding}.ts` (lines 95 to 150 of `binding.ts`), `packages/server/src/inbox/{sweep,binding}.ts` (heads; lines 140 to 200 of `binding.ts`)
- `tools/checks/assistant-actions.mjs`, `tools/checks/lib.mjs` (`tokens`, `sourceFiles`), `tools/checks/fixtures/assistant-actions/rows`; `grep -rn "defineSchedule(" packages/server/src` once: look for another job that polls saved records and acts for people, and register it too

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/{reactions,index}.ts`; one registration in each file of the table; the check and the new fixture; `docs/HOWTO.md` (one section); `packages/server/test/assistant/reactions.test.ts`

## Do not change

- What the jobs do; the row rules of the check and the `rows/` fixture's meaning; `decide.ts`, `decide-*.ts`; frozen files.

## Tests to write

- Each entry with its own world: a workflow on created, on updated, disabled, unpublished, with the feature off; a bound and an unbound schedule; an inbox bound to three types and an unrelated type; an entry that throws; an empty registry.
- The two cases the owner of the rule fears, by name: "an unasked update cannot cancel a booking" and "an unasked update cannot close a conversation or change a lead": a permit covers the change, `reactsTo` is true, `decide` says `ask`.
- In a fresh process that imports only `assistant/index.ts` the registry holds exactly the names of the table.

## Done when

- `pnpm test packages/server/test/assistant packages/server/test/workflows/triggers.test.ts packages/server/test/schedule` passes
- `node tools/checks/assistant-actions.mjs` passes on the repository and names no unresolved topic; the HOWTO section exists
- the time of `pnpm check:selftest`, run once on its own, stands in the report as a line `Selftest: <seconds> s`: at most 55 (its limit
  is 60; it took 43 to 49 before the track). Above that make this step's fixtures cheaper, never the limit larger
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S08dr.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S08dr.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Look for a reader the check cannot see (a topic built from parts, `processOutbox`, a job that polls records), for a process in which the registry is not full, and for a type the schedule or inbox acts on that `bindings` does not name.

## Out of scope

- Webhooks and the parts 43 and 44 (they register their own when they come).
