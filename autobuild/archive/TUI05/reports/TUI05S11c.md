STATUS: DONE

Verify: exit 0 in 3176 s

*Orchestrator:* this is the shared full verify of S11c and S22 (board order 159), on the reviewed step and main 3ba862cac: 98,082 tests passed. Every other run named in this report is the builder's own, before the review and that merge.

## What was built

- `packages/server/src/procedures/workflows.ts`: `check` takes the caller's rights from the new local function `draftHolder`. It gives `callerHolder`'s holder with the policy of `draftPolicy`, asked as `formulas.check` asks it: the published version, `settled`, the feature `builder`. Staff stay `null` (the whole draft). `workflowCheck`, `visibleSchema`, contract, output and error codes are unchanged.
- `packages/server/src/workflows/draft-policy.ts` (new): `draftPolicy` and `keptBack` with their two constants, moved out of `formulas.ts`. A script compared the two functions with their comments to HEAD: the same text. `formulas.ts` imports `draftPolicy` from there and exports it on.
- `packages/server/test/workflows/check-draft-rights.test.ts` (new, 81 tests, all through the API).
- Three lines in `docs/DECISIONS.md`, one sentence in `docs/ARCHITECTURE.md` at `workflows.check`.

## Commands (final files, in tui05-iso.sh through `heavy`)

| Command | Exit | Result |
| --- | --- | --- |
| the new test file on the unchanged code of HEAD | 1 | 26 failed, 55 passed |
| `pnpm test` on the brief's five files plus `workflows/portal-roles`, `procedures/workflows`, `isolation/workflows` | 0 | 8 files, 257 passed; the seven existing files are unchanged |
| the new test file, once per planted fault (12) | 1 each | table below |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | 0, 0, 0 | |
| `node autobuild/steps/tui05-checks.mjs asserts TUI05S11c` | 0 | the new file has no `fc.assert` |

## Red on the unchanged code

20 of the 26 are the hidden fields: moved (`x_to_deals`, `x_from_company`), rewritten (`x_rewritten`) and calculated from one of these, each with `builder` on and off. Two of them:

```
builder off > flow: the hidden field ...c1011 (x_to_deals) does not exist
AssertionError: x_to_deals {"when":"x_to_deals > 0"}: expected [] to not deeply equal []
builder off > flow: the hidden field ...c1014 (x_rewritten) does not exist
AssertionError: x_rewritten {"when":"x_rewritten > 0"}: expected [] to not deeply equal []
```

The old code answered "no issues" for a field the caller may not see. One more is the hidden field during a publish. The other five expect a type that is only in the draft to be known; that is the wider half of the rule, not the hole.

## Done when

| Item | Test |
| --- | --- |
| Hidden field moved; calculated field rewritten; `builder` on and off | "with the feature builder on / off": "the hidden field ... does not exist". Seven bodies per field (formula, wrong type, `trigger.fields`, key and formula of a value), each compared byte for byte with an id and a name of nothing |
| Full rights and staff get today's answers | "the field ... is known", for `full` and `staff`: green on the old code too |
| Another workspace | "in another workspace", both directions |
| Refusals without grant or feature | "without config.edit.workflows: FORBIDDEN", "without workflows.core: NOT_FOUND" |
| A preview role changes nothing | "a preview in the header changes nothing", four headers, four callers |
| A type only in the draft, both sides | "a record type that stands only in the draft": known with `config.edit.data` and `builder`; unknown without either |
| A version published during the request | the last two tests |
| Existing tests | the 257 above. The full verify is the shared run |

## Planted faults

| Fault | Red tests |
| --- | --- |
| the old policy again | 26 |
| `settled` forgotten | 2 |
| `builder` always on | 1 |
| `builder` always off | 5 |
| the draft taken for the published configuration | 26 |
| staff judged as nobody | 13 |
| the request's (preview) policy in place of the published one | 22 |
| moved fields not kept back | 26 |
| published rights without calculated fields | 7 |
| `config.edit.data` not asked | 1 |
| published types count as new | 1 |
| in the draft, calculated from a hidden field forgotten | 6 |

## For the reviewer

- The change does not only hide more. As the brief says, a type that is only in the draft, with its fields, is now known to a holder of `config.edit.data` with `builder` on. Before, only staff could check a workflow on such a type.
- An unchanged template workflow is still checked against the whole draft (design 2.26, `unchangedTemplate`). Asking for it with its exact body can therefore still tell whether a hidden field that the template's own workflow names was moved, removed or retyped in the draft. Its body is fixed, so no other field can be asked for. Read, not run; left as designed.
- Each check of a member costs one more small read of the version number and works out the draft's schema twice. Not measured here.

Deviations: no full `pnpm verify` (the rule for working ahead). The first version of the new test file had two mistakes of its own, both mended before the runs above: it expected `COUNT` to be allowed in a workflow, and one test was too long for the 5 s limit, so it was split. The limit was not raised.

Skipped: none.
