# Review of TUI05S11b (R11b, independent, did not see the work)

Verify: the shared full verify named in the step's report ran after this review, on the reviewed files.

Verdict: the step as built opens no new leak. The older leak the builder reported (point 5 of the order) is real. It was proven, mended and tested here.

## Found and changed

1. **MUST, older than the step: a hidden field that the draft moves to another PUBLISHED type the caller reads was shown.** The draft accepts the move; only publishing refuses it (`type_changed`). New tests on the code as built: 8 red. An administrator and a reader could check `x_to_deals`, published on a type nobody reads, on the deals, and also a new calculated field over it. This held with the feature `builder` off too, where the person cannot read the draft elsewhere.
2. **MUST, the same cause: a published field hidden because it is calculated from a hidden field was shown once the draft rewrote its formula on the same type** (`x_rewritten`). This is condition (b), "also when the draft changed its fields".
3. **SHOULD: a version published during the request that drops the moved field made it look like a new one**, so it was shown for that one request.
4. **SHOULD, a test that depended on the clock:** "without records.formulas" used an app whose tenant state is kept for 30 s. On a slow run it was read again and the test went red (it did here). It now turns the feature off and on again itself.

Mend for 1 to 3, in `packages/server/src/procedures/formulas.ts` only: `draftPolicy` now also hides, on every type the caller reads, each field the published rights hide on the type it is published on (`keptBack`). This happens before `effectivePolicy`, and with or without `builder`. While a version changes under the request, fields that version does not hold are hidden too. It never shows more than the built code did. A template field that the workspace had removed and takes back on the same type answers as before (tested, so nothing working was lost). `callerHolder`, `publishedHolder`, `hiddenFor`, `visibleSchema`, the contract, the output and the error codes are untouched.

Cost: with `builder` off, one more small version query per check (with it on there was one already). No new SQL text.

Also changed: two lines in `docs/DECISIONS.md`, half a sentence in `docs/ARCHITECTURE.md`, and 28 more tests in `formulas-draft-types.test.ts` (107 now). No frozen contract file changed.

## The four conditions

Each fault was planted in a throw-away copy inside tui05-iso.sh and taken out; none was ever in the worktree. 23 faults, each turned at least one test red.

**(a) Without `config.edit.data`: today's answer. Holds.** On the code from before the step the answer is FORBIDDEN (403), byte for byte the same for a draft-only type and for a type of nothing; that test passes on the old and the new code.
- Grant taken off the procedure: red "without config.edit.data: FORBIDDEN, as for a type that does not exist".
- Grant not asked in `draftPolicy`: red "adds none for a holder without config.edit.data" (unit test; through the API the procedure refuses first).
- `builder` gate forgotten: red "without the feature builder: like a type that does not exist".

**(b) A published type keeps its published rights. Holds after the mend**, not before (findings 1 and 2). By name, by type id and in every message. A field cannot be asked for by its id: a formula resolves names by key only (read in `check/resolve.ts`).
- Rule widened to every type: 23 red, among them "a published type ...".
- Own document forgotten: 20 red. Template layers forgotten: 4 red ("of a template layer", "of a switched-off feature").
- Tombstones forgotten: red "adds none that stands in the tenant document in any form" (unit test only).
- Moves to a published type forgotten: 8 red ("kept on the published deals ...").
- Moved field always shown: 18 red. Always hidden: 11 red. Judged by the new type: 11 red. Judged by the plain policy: 3 red (`x_rewritten`, `x_moved_computed`).
- Restored field hidden: 3 red. Removed field shown on another type: red "hides a field that stands in the published stack ..." (unit test only).
- Version not compared: 2 red. New type added while it changes: 1 red. Unknown field shown while it changes: 1 red.
- Rights of the request (preview) used: red "a preview, read-only as a role that hides the amount ...".

**(c) Another workspace's draft-only type: not found. Holds.** Drafts are one per workspace, not one per person, so there is no other person's draft.
- A draft kept across workspaces: red "from another workspace: its administrator does not find the type, nor its fields".

**(d) A new type over a published hidden field: it stays hidden. Holds.**
- Published hidden list dropped: 7 red ("for each purpose, reader: amount in ISBLANK(x_deal.?)" and others).
- New type added after `effectivePolicy`: 11 red. `effectivePolicy` left out: 11 red.
- An issue code that differs for something hidden: 47 red.

The DECISIONS line quotes "checked against the caller's draft" and says the change brings the procedure to it: yes.

## The question of the order

With `builder` on, `builder.draftGet` gives every holder of `config.edit.data` the whole draft and its layers, so the new type tells them nothing new. With it off, the only change against the time before the step is that more is hidden.

- **Roles in the draft:** the caller's draft roles giving themselves everything changed nothing (run).
- **Row rules, `all`:** row rules do not matter, as the check answers no records. `all` never comes out of `buildAccessPolicy`; an entry made from it keeps its hidden list (both read, not run).
- **Staff:** with a support session, the whole draft, as before. I did not run a staff member without a support session by hand; a call without a member session is 401.
- **No session, API key:** both 401, the same for a real and a missing type (run, with a made-up key). A holder without a user has no grants and reads no type.
- **Portal member:** a portal role gives no grants and no member policy (read); the isolation suite passes.
- **Odd ids:** `__proto__`, `constructor`, an upper-case id and an empty id are 400; the same words as names are unknown names or syntax errors (run).
- **Chains and totals:** new type to unreadable type to readable type, and totals over the unreadable type: the answer of a missing name (tests added).
- **Different pins:** a type that only a newer template version in the draft has counts as new; the same person gets that layer from `builder.draftGet` (read, not run).
- **Removed, published without, then added again:** counts as new, with only the draft's own content (read).
- **Time:** medians of 60 calls, in ms, two rounds: hidden type 55 and 62, no type 53 and 51; hidden name 61 and 69, missing name 67 and 67; moved field 73 and 67, missing 65 and 68. The noise is larger than any steady difference; the machine was busy, so this rules out a large difference, not a small one. The built code took about as long (52 to 71).

Point 6 (`builder` off, a draft-only field on a readable published type is accepted): unchanged, not worse; a test now records it (`x_deal_new`).

Forms, and state kept in the browser: the step has no screen and keeps nothing on the client, so those questions do not apply.

## Open

- `workflows.check` filters its draft with the same published rights (`visibleSchema`), so a hidden field moved to a readable published type is probably shown there too. Read, not proven; outside this step. It deserves its own order.
- For the orchestrator: the shared full verify, the `autobuild/FABLE_OWED.md` row, and `pnpm kpi:k1 --gate` after a prune and a vacuum. None was run or written here.
- The builder's report still says 79 tests and lists the moved field as not repaired; this review replaces both.

## What I ran (all through `heavy` and tui05-iso.sh)

| Command | Exit | Result |
| --- | --- | --- |
| step's test file on the code before the step, `-t "who gets no answer"` | 1 | 3 passed, 1 failed as expected (the new type is not known there) |
| step's test file, new tests, on the code as built | 1 | 99 passed, 8 failed (findings 1 to 3) |
| the brief's three test files, first mend | 1 | 125 passed, 2 failed (finding 4, and a unit test whose sample document is not valid; the mend now reads the document only when needed) |
| the brief's three test files, final files | 0 | 127 passed |
| step's test file, once per planted fault (23) | 1 each | every fault red |
| `pnpm test packages/server/test/isolation` | 0 | 68 files, 3,614 passed |
| `pnpm test` on `contract/preview-rights.test.ts`, `packages/api-contract/test`, `packages/server/test/api-keys` | 0 | 23 files, 359 passed, 1 skipped |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, final files | 0, 0, 0 | |
| probe (draft roles, odd ids, no session, key, times), mended and built code | 0, 0 | not kept in the repository |

After the isolation, contract and fault runs only the title and table of one test changed; the product code is the same. The step's file has no `fc.assert`.

## What I read

`CLAUDE.md`; `docs/REQUIREMENTS.md` section 12; `autobuild/RULES.md`; the brief; the conditions; the builder's report (opened after I had read the code and formed my view and the plan of the mend, before I wrote the new tests). In `packages/server/src`: `procedures/formulas.ts`, and parts of `procedures/builder.ts`, `procedures/workflows.ts`, `workflows/caller-holder.ts`, `workflows/publish-check.ts`, `context.ts`, `middleware/context.ts`. Parts of `packages/config/src` (`ops.ts`, `format/stack.ts`, `server/loader.ts`), `packages/permissions/src/policy.ts`, `packages/records/src/formula/classify.ts`, `packages/formula/src/check/resolve.ts`, `packages/api-contract/src/contract/{formulas,builder}.ts`. The tests `formulas-draft-types`, `formulas` (procedures and isolation), `preview-rights`, and their support files. `draftPolicy` and `formulaCheck` have no caller outside `formulas.ts` and its test.

## Second review

By R11d, who saw neither the building nor the first review. I read the code and formed my view before I opened this file.

Verdict: the mend is right. No fault found in `formulas.ts`, and it is unchanged. One property test was added to `formulas-draft-types.test.ts` (108 tests now): it caught two planted faults that the other 107 tests did not.

### Does it only ever hide more?

Yes, with one harmless addition to the wording of the question. The new test makes 600 random published stacks (a template layer, own objects, removed ones), drafts (fields moved, rewritten, removed, taken back, new; new types) and policies. It compares the answer with the filter of before the step, and with rights worked out in the test without `effectivePolicy`. While I built it, it ran over 3,000 samples.

- Without the grant `config.edit.data`, without `builder`, or while a version changes: nothing is visible that was hidden before.
- With all three in order, what is newly visible is: a type only in the draft with its fields, **and a calculated field on a published type the holder reads, when it reads such a new type or field** (for example `COUNT` over the new type). That is one step wider than "its own new fields". It shows nothing hidden: the test proves that a calculated field that is shown reads only what is shown. A calculated field whose formula cannot be planned can also appear, but only for a holder from whom nothing at all is hidden.
- A field hidden where it is published is never visible, on whatever type.

### Does it refuse something it should not?

No false refusal found. In the test each field that is no longer shown has a reason: it, or something its formula reads, is kept back by the published rights. A holder who sees all that is published keeps the whole draft. Through the API: an administrator still sees a rewritten field, a field moved between two types they read, a new field, and a template field taken back.

Two refusals are meant, and stay until the draft is published:
- A calculated field that was hidden because of its published formula stays hidden after the draft gives it a harmless formula. Condition (b) asks for this. The formula of the field itself can still be checked; only other formulas cannot name it.
- A template field that the workspace had removed, taken back on ANOTHER type, is hidden, also from somebody who sees everything. Publishing refuses that move anyway (`type_changed`).

### Cost and time

- One more read of the version number (`select published_version from tenant.config_state`, tenant schema only) per check: 1.9 to 2.9 ms. The stack itself is cached per version. No SQL joins platform and tenant.
- `draftPolicy` works out the published configuration again for each check, not cached: 2.2 to 2.6 ms on the CRM template. A whole check took about 70 ms on this busy machine, so I left it.
- Staff return before this read.
- Hidden against missing, 200 calls each, order swapped every other time, medians in ms: type 68.0 and 70.3; name 70.5 and 67.5; moved field 70.2 and 69.4. No steady difference. The code does the same work before it looks at the type or the formula asked for, so there is no cause for one.

### Planted faults

17, each in a throw-away copy; every one turned a test red.

| Fault | Red tests |
| --- | --- |
| a removed field taken back on any type is shown | 1 (only the new test) |
| moved fields forgotten for a policy with `all` | 1 (only the new test) |
| unknown fields shown while a version changes | 2 |
| each new field counts as kept back | 11 |
| published types left out | 9 |
| the role's own hidden list dropped | 8 |
| the plain policy used for the published rights | 4 |
| the layers alone read with the workspace's document | 4 |
| the caller says the version is always settled | 3 |
| the caller says `builder` is always on | 1 |
| `effectivePolicy` left out in the caller | 11 |
| new types added while a version changes | 2 |
| a role's rule for a new type overwritten | 2 |
| the hidden fields kept between two calls | 8 |
| the policy returned unchanged when only fields were added | 3 |
| a field that stayed on its type not judged | 3 |
| published calculated fields not known as published | 3 |

### workflows.check

**Proven: it shows both.** Older than this step, not mended here.

Steps, through the API:
1. Publish a type `x_secret` that no role reads, with the number field `x_to_deals`; and on deals the calculated field `x_rewritten` = `IF(ISBLANK(amount), 1, 2)`.
2. The caller holds `config.edit.data` and `config.edit.workflows`, and reads deals without `amount`.
3. Ask `workflows.check` for a record workflow on deals with `trigger.fields` = [stage, the field's id] and one condition step `x_to_deals > 0` (then the same with `x_rewritten > 0`).
4. In the draft: move `x_to_deals` to deals, and give `x_rewritten` the formula `1 + 1`. Ask again.

| Asked | Before the draft | With the draft |
| --- | --- | --- |
| `x_to_deals` | `unknown_name` at the step, `missing_ref` at `trigger.fields.1` | `{"issues":[],"features":[]}` |
| `x_rewritten` | the same two issues | `{"issues":[],"features":[]}` |
| `amount` (control) | the same two issues | the same two issues |
| a name and id of nothing (control) | the same two issues | the same two issues |

The answer was the same with `builder` on and off. With it off, `builder.draftGet` answered the caller 404, so they cannot read the draft there. `formulas.check` with the same rights and draft answered `unknown_name` for both fields. A type only in the draft is still unknown to `workflows.check`.

What it tells: that the field exists on that type in the draft, and its type through type errors. Never a value.

Other callers, read and not run:
- `webhooks.ts` uses the published configuration only: not affected.
- `workflowPublishIssues` (`builder.publish`) judges with `hiddenFor` over the stack being published. A moved field is refused by `type_changed`; a rewritten one is really visible once that publish is done. Not the same fault.
- `print/load.ts` and `workflows/plans.ts` do not judge a draft. `server-admin/src/config/upgrade-check.ts` is staff's.
- `ai-builder.ts` reads the draft without this filter, but asks for the feature `builder` first.

Suggestion for the order: `draftPolicy` can serve `workflows.check` as it is. With `builder: false` it only hides more; whether new types should be known there is a decision of its own.

### Open

- `workflows.check` needs its own order (above).
- The shared full verify, the row in `autobuild/FABLE_OWED.md` and `pnpm kpi:k1 --gate`: not run or written by me.

### What I ran (all in tui05-iso.sh)

| Command | Exit | Result |
| --- | --- | --- |
| the property test alone, 3,000 samples | 0 | 1 passed (an earlier run was red through a gap in the test's own list of reasons, not in the code) |
| `formulas-draft-types.test.ts`, unchanged code | 0 | 108 passed |
| the same, once per planted fault (17) | 1 each | table above |
| the property test at 600 samples: unchanged code, then 5 of the faults | 0, then 1 each | |
| throw-away probe (`workflows.check`, cost, time), twice | 0, 0 | not left in the tree |
| final files: the brief's three test files, `isolation/workflows`, `workflows/check-procedure`, `workflows/publish-check-computed`, `packages/server/test/contract` | 0 | 11 files, 199 passed |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, final files | 0, 0, 0 | |

Not run: the whole isolation folder (the first review ran it, and the product code is the same since). The step's file has no `fc.assert`; `packages/server` has no fast-check, so the test uses its own seeded numbers and names the seed when it fails.

### What I read

`CLAUDE.md`, `autobuild/RULES.md` (reviewers), the brief, the conditions, the builder's report. In `packages/server/src`: `procedures/formulas.ts`, parts of `procedures/{workflows,builder,webhooks,ai-builder}.ts`, `workflows/{caller-holder,publish-check,plans}.ts`, `context.ts`, `middleware/context.ts`, `print/load.ts`. In other packages: parts of `config/src/format/stack.ts`, `config/src/server/{loader,tenant-store}.ts`, `config/src/workflow-check.ts`, `records/src/formula/{classify,plans}.ts`, `server-admin/src/config/upgrade-check.ts`. The step's tests and `workflows/check-procedure.test.ts`.


*Orchestrator, 24 December 2026:* this review was made before the step came onto the branch, by an agent that had not seen the building. The commit of the step, 583f067de, holds the reviewed state with its repairs: all 3 files outside `autobuild/` and `docs/DECISIONS.md` were compared byte by byte and are the same.
