# TAS8S08dr review: who reacts to a saved record

One problem found and repaired, in the check. No product code changed, so no full `pnpm verify` was
run (the brief's rule for the reviewer).

Order of reading: I opened the builder's report together with the brief, before the diff and before I
had findings of my own, which the brief asks not to do. I then checked its claims against the code
instead of relying on them, but this review was not blind to the report.

## Found and repaired

1. **Medium: readers of events the check did not see** (`tools/checks/assistant-actions.mjs`). Only
   `onEvent` was refused under another name. These passed without a finding, although the check must
   fail closed:
   - `import { processOutbox as deliver }`, `import { registerOutboxHandlers as give }`,
     `import { outboxHandlers as map }` followed by `map[topicOf()] = …`;
   - `const same = outboxHandlers`, and `registerOutboxHandlers` handed on as a value;
   - `import { registerRecordReaction as says }`: the file did not count as registering, so a job that
     polls and is missing from `assistant/index.ts` was not reported.

   All are errors now. Proof: the fixture files `reactions/…/jobs/renamed.ts` and
   `renamed-register.ts`, with six new lines in `expect.txt`; the imports and the alias of the map gave
   no finding with the check as it was. The repository itself has no such name.

`docs/HOWTO.md` (the step's section) and `docs/DECISIONS.md` (one line) say so.

## Limits that stay

- **The check asks once per file.** A second reader added to a file that registers already is not
  reported. This matters most for `record-jobs.ts` and `formula-recompute.ts`, which answer `false`.
  The brief defines the rule per file, so I left it and added a warning to the HOWTO.
- **Only an empty registry answers yes by itself.** A process that loads some of the registering files
  and takes `reactsTo` from `assistant/reactions.ts`, not from `assistant/index.ts`, could get a wrong
  "no". Nothing does so today; later steps should import it from `assistant/index.ts`.
- A stored binding that lacks a whole type key makes the entry throw, so every save of that tenant is
  asked. That is the strict side.
- A workflow run that already waits is not counted (the builder's line in `docs/DECISIONS.md`).

## Checked, no change needed

- Workflows: the entry uses the trigger job's index and event names. The request's features come from
  the same kind of reader as the job's, each with its own cache of up to 30 s.
- Schedule and inbox: the sweeps and the inbox code read records only of the types `bindings` names.
- Other readers: every `onEvent`, `outboxHandlers` and `processOutbox` use in the server packages. For
  the scheduled jobs I searched for record store reads and for reads of the outbox, and did not read
  each job in full; no further job that polls saved records and acts on them turned up.
- `records.create` and `records.update` call the store only; no notification hangs on them directly.
- Full registry: `assistant/index.ts` imports all five files, `packages/server` has no `sideEffects`
  flag that would let a bundler drop them, and a test proves the names in a fresh process.
- Topics built from parts, destructured or shadowed names, conditional and spread topics: tried by
  hand, all reported.
- The tests assert real outcomes, the two named cases included. No frozen contract file changed, no
  file was copied from elsewhere, no secret and no screen was added.

## Commands, on the final code

- `pnpm test packages/server/test/assistant packages/server/test/workflows/triggers.test.ts packages/server/test/schedule`:
  exit 0, 25 files, 621 tests passed.
- `node tools/checks/assistant-actions.mjs`: exit 0, 225 procedures, 5 files register, no unresolved topic.
- `pnpm check:selftest` on its own: `selftest ok: 206 fixtures of 38 checks`, 42 s (at most 55).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
