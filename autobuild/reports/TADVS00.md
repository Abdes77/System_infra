STATUS: DONE

# TADVS00: the free half together

The review of the combined diff found one real fault, now mended: a published event workflow with a topic this build does not know made
the tenant's **whole** configuration unreadable. The other attack cases held on the code as it was.

**The fault.** `parseConfigDoc` checks every body with `workflowBodySchema`, which refused an unknown topic, or an unknown name in `where`.
In a trial every job of the tenant that reads its configuration failed (`workflows.event-trigger`, `workflows.arm`, `formula.reconcile`, ...).
Every page reads it through the same function. It would have come true on the first rollback after a later topic was added.
**The repair** (`packages/workflow/src/schema.ts`): `workflowBodySchema`, for reading, takes such a trigger; the new `workflowInputSchema` is
the closed shape as it was. The operations on a draft, `treeIssues`, `workflowIssues` and `scopeAt` use the closed one. So `add` refuses at
the API and a publish is refused, as before. The workflow never starts. No frozen contract file changed.

**Done when**
- `tadv-checks tests packages/server/test/advertising/reach packages/workflow packages/config packages/server/test/workflows`: 100 files,
  2,400 passed, 2 skipped (the two `ERP_KW=1` measurements of `test/workflows`, as before), `tadv-checks tests: ok`
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2521 cases, 0 failed; ... tenant jobs covered 50 of 50)`, ten more cases than before
- `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (13003 of 13003 matrix cases pass, 0 fail ...)`
- `tadv-checks proof KAD20 TADVS00`: measured again, exit 0 in 730 s: 10,000 events, 5,480 runs expected, 0 missing, 0 double, 0 in another
  tenant, 0 with a wrong input, 0 unnamed; 100 kills that count
- `tadv-checks clean: ok`, `free: ok`, `scope: ok`; `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tadv-checks save TADVS00`, last, first full run:

Verify: exit 0 in 1603 s (1560 test files, 59627 tests)

**The attack cases** (`packages/server/test/isolation/advertising-tadv.test.ts`, 10 tests)

| Attack | What is held |
| --- | --- |
| Events of A, all seven topics, with B's record, run, workflow and tenant ids in every member | A's own workflow runs and writes them as text into A's record; nothing of B changes (fingerprint of all its tables). `accountId` gets these ids too: there is no account table yet |
| A workflow that takes an input for the id of a record to change | cannot be published (`invalid_formula`): an input is a text |
| The same workflow id published in A and B | an event starts it in its own tenant only |
| A workflow of A that names a role of B | refused at publishing (`missing_ref`); written past the check, the run ends with `role_gone` |
| `__proto__`; 1 MB of text; 10,000 members | no input; 200 characters; the listed members only |
| A closed tenant | nothing is written |
| A topic in capital letters, as an event and in a workflow | starts nothing; the workflow beside it runs |
| A published body with an unknown topic, and one with an unknown name in `where` | the other event workflow and the scheduled one start; a publish is refused with `invalid_workflow` at both |

Read without a finding: the job, `startRun`, the index, the step job's keys, the two migrations, the check at publishing, the lists.
Left as it is: a run that a **newer** build started for a topic an **older** build does not know goes on there without a check of the topic's key,
because the older build does not know the key. Ending it would fail right runs in every rollout.

Rule 14: nothing generic in this step, so no search and no package.

Deviations:
- The repair touches files outside "Owns", only to hand the second shape on: `packages/config/src/{index.ts,format/index.ts,format/schema.ts}`,
  `packages/api-contract/src/schemas/config.ts`, `packages/server/src/ai/builder-help.ts` (builder help still shows the names per topic).
- Two tests changed. `packages/workflow/test/schema.test.ts` asked the reading shape to refuse an unknown topic; it now asks the writing shape, and
  what the reading shape takes and still refuses is tested beside it. `exports.test.ts`: the exact list has one name more.
- `docs/WORKFLOWS.md` got one point on this and `docs/DECISIONS.md` one line. A sentence in the review of TADVS03 is out of date: a topic
  added later no longer stops an older build. A build older than TADVS03 (no kind `event`) still refuses the configuration.
- `docs/ARCHITECTURE.md` also has the file `event-input.ts` and a paragraph on the two shapes.

Provides:
- `@erp/workflow`: `workflowInputSchema: z.ZodType<WorkflowBody>` (writing); `workflowBodySchema` (reading). `@erp/config`: `workflowObjectInputSchema`.
- `docs/HOWTO.md`, "Offer an event to workflows"; `docs/RUNBOOK.md`, "Turn a feature on or off for one customer": the line about the key.

Plan changes needed: (read against `origin/main` fccd63fb6; of TADVS09D, 10A and 10B only a search was made)
- TADVS01B: T09A **is** in `main` (`accessContext`, `RequestContext.apiKey`, `ApiPrincipal.kind` and `roleId`, `role-access.ts`), and the exact list of
  `public.test.ts` has ten procedures. TADS and TADI are not: no `adsReport`, `ads_platforms`, `ads_lead_days` or sender of an event. TADH's keys are in.
- TADVS02B: none.
- TADVS05B: the line to take out of `docs/RUNBOOK.md` is the paragraph that starts "**`advertising.workflows` is not to be granted". Before it goes, no
  build older than TADVS03 may serve or be the target of a rollback.
- TADVS06: the context comes through `accessContext`; the "else" falls away.
- TADVS07: the branch "T09A is not in `main`" falls away: both cases are built, no line `For T09A:`.
- TADVS08: none.
- TADVS09C: `countStatements` is then in `packages/server/test/support/statements.ts` (merge notes). TADV-F3 in `autobuild/FINDINGS.md` is for this step.
- TADVS10A: `docs/ARCHITECTURE.md` (seven jobs) and the section in `docs/HOWTO.md` are there; only what changed after the pause is left.

Merge notes:
- **`advertising.workflows` is not to be granted to any tenant before TADVS05B is in `main`**
- From a trial of each file against `origin/main` fccd63fb6 (nothing was merged). Conflicts, and how to join them:
  - `packages/config/src/features.ts`: keep `main`'s entries, put ours last. `packages/api-contract/test/contract.test.ts`: the same in the exact list, and
    ", then the event workflow key advertising.workflows" at the end of the keys in its title.
  - `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`: take `main`'s side of the filter; `startsWith('advertising.')` holds our key.
    Our comment line may stay.
  - `packages/server/src/procedures/workflows.ts`: `main`'s `roles` with `isMemberRole`, our `noPerson`; the comment needs both changes.
  - `packages/config/src/format/schema.ts`: `main`'s imports, and `workflowInputSchema` beside `workflowBodySchema`.
  - `packages/server/test/workflows/triggers.test.ts`: `main` moved the same statement counter to `test/support/statements.ts`. Take that import, change it in
    `advertising/reach/statements.test.ts` too, and delete our `test/workflows/statement-count.ts`.
  - `tools/contract-frozen.json`: `docs/contracts/configuration.md` joins without a conflict but gets a new hash: take `main`'s manifest, then
    `pnpm contract:record` and its "merge of" line (ours a741f35c..., `main`'s ab3cf6e1...). `docs/HOWTO.md`, "How to change a frozen contract".
  - `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FINDINGS.md`, `autobuild/kpi.json`: both sides.
- No conflict: `packages/server/src/workflows/index.ts` (`main` did not change it); `publish-check.ts` (we did not: its new rule on portal roles holds for event
  workflows too); `public.test.ts` (ours only from TADVS06). Migrations: ours 4190 and 4191, `main` has 4100 and 4101.
- After the merge the records of KAD20 and KAD21 are void. That of KAD21-events is void already, because product code changed here; TADVS09C measures it again.

Size: about 65 + 560 lines, and 50 lines of documents

Skipped: none; no live check belongs to this step.
