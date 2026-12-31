# Review of TUI05S11c (R11c, independent, did not see the work)

Verify: the shared full verify named in the step's report ran after this review, on the reviewed files.

Verdict: the hole is closed. No fault found in the product code, and I changed none of it. I added 11 tests and two lines in `docs/DECISIONS.md`. Two older gaps of the shared rule `draftPolicy` stay open (section "Open"); they were there before the step, and `formulas.check` has them too.

## Is the hole closed in every form?

Yes, for every field the published configuration holds and hides. Three separate runs:

1. **Through the API, 24 bodies per field.** Trigger fields, trigger condition, `old.`, condition, wrong type, value key and formula, button and schedule workflows, a created record and its variable, a variable of the same name, a target by formula, e-mail recipient, subject and body, notice, approval, AI instruction, connector input, wait, reverse relation, four uses in one formula. For six hidden fields (moved, rewritten, from another type, calculated from each, not touched), as the callers who may not see them, `builder` on and off. Each answer is byte for byte the one for an id and a name of nothing: same codes, order, paths, positions and number of issues.
2. **Without the API, 6,000 random bodies.** Two drafts were compared: one that moves, rewrites and chains hidden fields (a field of a removed type, one from the template, references in both directions, calculated fields up to four deep and across relations, a hidden label field), and one that holds none of them. The answers are the same 6,000 times. With the old policy 3,159 of them differ.
3. **A workflow stored in the draft** is answered as the same body given in the call.

Time, 80 calls each, order swapped every time: hidden 72.8 ms, missing 75.5 ms (medians, busy machine). This rules out a large difference, not a small one.

`draftPolicy` and `keptBack` are moved word for word: a script compared the whole block with its comments (4,114 characters) and the three constants with `HEAD~1`. No import cycle: `draft-policy.ts` imports only `publish-check.ts` and packages.

## Full rights and staff

2,160 answers were recorded on the new and on the old code and compared.

- Full rights and staff: byte for byte the same, `builder` on and off, for each field that is moved, rewritten, calculated or new.
- One difference, and it is the meant one: a workflow on the type that is only in the draft is now known to `full`, `admin` and `model` with `builder` on. Staff knew it before; with `builder` off it stays unknown.
- For the callers with hidden fields only the answers that named a hidden field changed.

## The new type, and who reads the draft

`workflows.check` asks for `config.edit.workflows`, `formulas.check` for `config.edit.data`. Run: with `builder` on, `builder.draftGet` gives the whole draft (200, with the new type and the moved field in it) to a holder of `config.edit.workflows` alone, and to one who also holds `config.edit.data`; with `builder` off both get 404.

- So the new type tells nobody anything they cannot read already.
- A holder of `config.edit.workflows` alone is still told it does not exist. That protects nothing and is a small gap in use. The brief asks for the rule of `formulas.check`, so I left it, with a line in DECISIONS.
- It also means that what this step hides matters most while `builder` is off, when the person cannot read the draft elsewhere.

## An unchanged template workflow

Run on the old and the new `workflowCheck` with a template workflow that names a hidden field at three places. The CRM template has no workflow, so this was run without the API. The answers are the same on both, so it was so before the step.

| In the draft, with the workflow's exact id and body | Answer |
| --- | --- |
| nothing changed, only the label changed, or the field became calculated | no issue |
| hidden field removed | `unknown_name` and `missing_ref` where the workflow names it |
| hidden field given another type | `type_mismatch` with its position |
| hidden field moved to another type | `unknown_name` |

- **What can be learned:** that a hidden field which this workflow itself names was removed, moved or given another type in the draft, and that the body asked with is the exact one. No value, no new name, no other field: with one member of the body changed, or another id, the answer is the ordinary one.
- **By whom:** a holder of `config.edit.workflows` who has the exact body. With `builder` on they read the draft anyway. With it off, `workflows.list` and `runGet` do not give a body (read in the contract), so they must have it from before.
- **Not mended:** the design asks for it (part 8, 2.26: "Template objects the tenant did not change are exempt"). A line in DECISIONS says so.

## Other callers

Run through the API with the two drafts (moved and rewritten field). The caller holds `manageMembers`, `config.publish` and the edit grants, and reads deals without the amount. The same 34 questions were asked with the draft and after it was discarded: no answer differs.

| Caller | Result |
| --- | --- |
| `procedures/webhooks.ts` (`create`, `list`; roles, draft-only role, types; with and without the preview header) | Published configuration only. A role whose condition names `x_rewritten` stays `run_as_exceeds`; a role or type only in the draft is answered like none. `update` and `resume` use the same `roleIssues` and were not run |
| `api-keys/store.ts` (`apiKeys.create`) | the same |
| `workflows/plans.ts` (`stepEvaluator`, as this person) | hidden, moved and missing names all `definition_stale`; `stage` gives its value |
| `procedures/formulas.ts` `plans`, and `records.get`, with and without the preview header | no change |
| `print/load.ts` (`print.emailPreview` of a draft page that names both fields and the amount) | all three blank, in both kinds of preview |
| `workflows/publish-check.ts` (`builder.publish`) | see 1 |

No hole that gives somebody what they cannot read already. Three things for the record, none mended:

1. **`builder.publish` tells a moved hidden field from a missing one.** Steps: move `x_to_deals` (hidden) to deals in the draft, add a workflow on deals with that field and `x_to_deals > 0`, publish as the caller above. The answer is `type_changed` for the moved fields and nothing for the workflow; with a missing name it is also `invalid_formula` and `missing_ref` at the workflow. The publish is refused either way, and it needs `builder` and `config.publish`, whose holder reads the draft. The rewritten field published alone goes through, and is then really visible.
2. **`config.resolved` in a preview names `x_over_moved`**, the draft's new field calculated from the moved hidden one (not `x_to_deals`, `x_rewritten` or the amount). Steps: `config.resolved` with `x-config-preview: 1` as the same caller. A preview needs `builder` and a `config.*` grant, so this person reads the draft; the field is marked as not published. `withDraftFields` in `packages/config/src/resolve.ts` judges it by the draft's rules alone.
3. **`webhooks.create` tells about published things, draft or not.** A type the caller cannot read is accepted in `typeIds` (200) while an id of nothing is `unknown_type`; and the message of `run_as_exceeds` holds the ids of the type and the hidden field, which `apiKeys.create` leaves out. It needs `manageMembers`. Older than this step.

Read, not run: `offline/settings.ts` (published only), `connectors/uses.ts` and `data-sources.ts` (they read the draft, but not its fields), `ai-builder.ts` (needs `builder`), `server-admin/src/config/upgrade-check.ts` (staff).

## Open

`draftPolicy` knows a hidden field by its id in the version that is published now. So with `builder` off two forms still show a field, in `workflows.check` and in `formulas.check`. Both were run; the old code has no rule against them either (read).

1. **A rollback while the draft stays open.** Publish `x_later` on a type nobody reads; move it to deals in the draft: unknown to all, as it should be. Roll back to the version before it: the draft keeps the moved field, no published version in force holds it, and the check answers "no issues" to `flow`, `model` and `admin`.
2. **A hidden field made again under a new id.** In the draft remove `x_rewritten` and add a new field with the same key on deals: known to `flow` and `model`. The preview has a rule against just this (`withDraftFields`: "a hidden field made again under another id stays hidden").

Both are the case S11b already recorded as accepted: a field that is only in the draft, on a type the person reads, is known also with `builder` off. What it tells is that such a field is in the draft, and its type; never a value. I did not mend it, because the brief says `draftPolicy` is only moved, and a mend changes `formulas.check` too. Suggestion for an order of its own: with `builder` off, `draftPolicy` hides every field that the published version does not hold, as it already does for types. That closes both and the recorded case.

Also open: the shared full verify, and the row in `autobuild/FABLE_OWED.md`. Neither was run or written by me.

## What I changed

- `packages/server/test/workflows/check-draft-rights.test.ts`: 11 tests (92 now). Ten are the places of a workflow the step's seven bodies left out (trigger condition, `old.`, button, new record, saved record, e-mail, notice, wait); one is a workflow stored in the draft. Faults 17 and 18 below are caught only by them. The file has no `fc.assert`.
- `docs/DECISIONS.md`: two lines. No product code, no frozen contract file, nothing for `THIRD_PARTY.md`.

## Planted faults

18, each in a throw-away copy inside tui05-iso.sh; every one turned tests of the step's file red.

| Fault | Red |
| --- | --- |
| 1 the old policy again | 37 |
| 2 `settled` forgotten | 2 |
| 3 the feature `builder` forgotten | 1 |
| 4 `builder` the wrong way round | 6 |
| 5 the draft taken for the published configuration | 37 |
| 6 the published schema given in place of the draft's | 31 |
| 7 staff judged as nobody | 13 |
| 8 the request's (preview) policy used | 2 |
| 9 `config.edit.data` taken as given | 1 |
| 10 `config.edit.workflows` enough for a new type | 1 |
| 11 `effectivePolicy` left out in `workflowCheck` | 16 |
| 12 a moved field shown | 30 |
| 13 a rewritten field shown | 17 |
| 14 a code of its own for a hidden field | 29 |
| 15 never settled | 23 |
| 16 administrators exempt | 19 |
| 17 a value of an unknown record looked up in the whole draft | 1 |
| 18 a workflow stored in the draft exempt | 1 |

## What I ran (all through `heavy` and tui05-iso.sh)

| Command | Exit | Result |
| --- | --- | --- |
| the brief's five test files, as built | 0 | 228 passed |
| the step's test file on the code of `HEAD~1` | 1 | 26 failed, 55 passed, as the builder reports |
| the brief's five test files, final files | 0 | 239 passed |
| `pnpm test packages/server/test/workflows`, final files | 0 | 35 files, 440 passed, 2 skipped (the timing tests of `ERP_KW=1`) |
| `pnpm test packages/server/test/isolation`, final files | 0 | 73 files, 3,831 passed |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, final files | 0, 0, 0 | |
| the step's test file, once per planted fault (18) | 1 each | table above |
| throw-away probes (API, random bodies, template, other callers, time), new code | 1, then 0 | the first run had one red through a mistake in the probe (a draft left from the test before); 11 passed over the next runs. Not left in the tree |
| the recorded answers on the old code | 0 | compared above |

Forms and state kept in the browser: the step has no screen, so those questions do not apply.

## What I read

`CLAUDE.md`; `docs/REQUIREMENTS.md` section 12; `autobuild/RULES.md` (reviewers); the brief; the review of S11b; `docs/design/part-08.md` 2.26 to 2.29 and 4.3; the builder's report, after I had read the code and written the probes. In `packages/server/src`: `workflows/{draft-policy,caller-holder,publish-check}.ts`, parts of `workflows/{plans,triggers,principal}.ts`, `procedures/{workflows,formulas,webhooks,builder,ai-builder,data-sources}.ts`, `context.ts`, `role-access.ts`, `print/load.ts`, `api-keys/store.ts`, `offline/settings.ts`, `connectors/uses.ts`. In other packages: parts of `config/src/{workflow-check,resolve}.ts`, `config/src/server/{loader,tenant-store,convert}.ts`, `workflow/src/{refs,schema,shapes,template}.ts` and its steps, `api-contract/src/contract/{workflows,formulas,builder,webhooks,print}.ts`, `permissions/src/contract.ts`, `server-admin/src/config/upgrade-check.ts`. The step's test file and parts of `check-procedure` and `publish-check-computed`.


*Orchestrator, 24 December 2026:* this review was made before the step came onto the branch, by an agent that had not seen the building. The commit of the step, d6824777d, holds the reviewed state with its repairs: all 5 files outside `autobuild/` and `docs/DECISIONS.md` were compared byte by byte and are the same.
