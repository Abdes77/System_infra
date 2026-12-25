# TADVS00: review

One fault in the step's own repair, mended. The free half read as one piece holds for tenant isolation; no other product code was changed.

**Could it be merged into `main` as it is? Yes for isolation and safety, not without work:** the key is off everywhere and granted to
nobody, and with it off the job writes nothing. But the merge has conflicts (list below), and KAD20 and KAD21 have to be measured again
after it. `advertising.workflows` stays ungranted until TADVS05B is in `main`.

Changed after the full run: `packages/workflow/src/scope.ts`, `packages/workflow/test/scope.test.ts`,
`packages/server/test/isolation/advertising-tadv.test.ts`

## Found and changed

1. **Should be fixed: a run of a later build failed on an older one at its first formula.** The step split the shape of a body into one for
   reading and one for writing, but gave `scopeAt` the one for writing. Its only callers are a running step (`plans.ts`, `env.ts`, `notify.ts`,
   `updateRecord.ts`), with the body the run was started with. So with a topic, or only one name in `where`, that the older build does not know,
   the step had no variables at all: also `input.<name>` of a known topic and the saved records were gone, and the run ended with
   `definition_stale`. The report says such a run "goes on there"; it did not once a step had a formula. `scopeAt` now reads by
   `workflowBodySchema`.
   - The new test in `advertising-tadv.test.ts` (a second "case 9") failed before (`definition_stale`) and passes now.
   - `scope.test.ts` asked for an empty scope with an unknown topic. That line held the fault, so it was corrected: `input` without
     names. Beside it: a later name in `where` takes nothing away, saved records stay, and a body that is no body still gives `[]`.
   - What can be saved or published did not change: `treeIssues` and `workflowIssues` do not call `scopeAt`.
   - What stays: a formula that names an **input** the older build does not know still ends the run with `definition_stale`, because
     the older build cannot know its type. An admin can retry such a run on the later build.
   - Documents: one sentence in `docs/ARCHITECTURE.md`, one line in `docs/DECISIONS.md`.

## Found, not changed

- **KAD20 can end without a reading.** My first measurement after the change did: "the work ended after 98 kills that count", exit 1. 75 kills had
  hit no event job, and the events ran out before the hundredth that counts. No count was wrong and nothing was recorded. The
  second measurement, on the same code, passed. This is the tool's sharing out of the events; a change of the tool voids the proofs,
  so it is `TADV-F4` in `autobuild/FINDINGS.md`, for TADVS09C.
- The report's line that the draft operations use the closed shape is true at the API (`draftOpSchema`). A caller inside the server that
  gives `applyDraftOps` such a body now gets it into the draft with the issue `invalid_workflow`, where it was refused before. Every publish
  still refuses it, and no product path does this.
- The first test of "case 1" took 4.6 s alone; the track's rule is under 5 s. It has its own limit of 60 s, so it does not fail for it.

## Checked

- **Isolation, over `git diff origin/main...HEAD`:** the tenant is always the job's; the index and `publishedConfig` are keyed by it; no
  id of a payload is looked up; `startRun` refuses a transaction of another tenant; the audit row and the events hold topic, ids and codes.
  An input is a text, so it cannot be the id of a record to change.
- **The attack cases of the brief:** each is a test and asserts what it says; those written past the check really change the stored document.
- **The wider reading shape:** strict but for topic and names; `__proto__` in `where` stays in the stored document, is refused at a
  publish and never holds; an unknown name never holds, so such a workflow does not start. The other readers (`refs.ts`, `publish-check.ts`,
  `workflow-check.ts`, `procedures/workflows.ts`, the editor) are right with it, and publishing is refused by `stackIssues` in every case.
- **Contract:** `docs/contracts/configuration.md` 2.10 and 4.2 still hold; this step changed no frozen file.
- **Documents:** no sentence says that a sender exists; the line about the key is first in `Merge notes:` and stands in `docs/RUNBOOK.md`.
- **Merge notes:** tried again against `origin/main` f4948a84c, which is newer than the builder's, without merging. The files in conflict are the
  ones the notes name (`autobuild/FINDINGS.md` had none before my line). The changes of `main` to `triggers.ts` and `principal.ts`
  do not touch events, by reading.
- **Rule 7:** no copied file. No stub, no weakened test.

## Run, on the code as it is now

- `tadv-checks tests` with the four paths of the brief: 100 files, 2,401 passed, 2 skipped (as before), ok
- `packages/api-contract`, `packages/builder`, `isolation/workflows.test.ts`: 46 files, 531 passed
- `frozen.mjs --reviewed`: ok. `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2522 cases). `pnpm kpi:k2 --gate`: exit 0, 13003 of 13003
- `tadv-checks proof KAD20 TADVS00`: second measurement exit 0 in 691 s, seed 424822: 5,958 runs expected, all five counts 0, 100 kills that count
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `clean`, `free`, `scope`: ok
- The full `pnpm verify` was not run, as the brief says for this review.
