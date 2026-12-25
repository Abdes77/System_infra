# Independent Claude review: repairs 1 of chain F (25 December 2026)

Branch `claude/chain-f-repairs-1`, compared with fccd63fb6. Reviewed twice by a reviewer who did not see the work: at ae842749b2 (CHANGES NEEDED) and, after the builder's answer, at e1ae8d012a.

Verdict: **APPROVED**, with four points to follow (below).

## The contract clauses reviewed

- `docs/contracts/permissions.md`: §2.14, the new (e), the option `applied` and `coversChangedConditions` over a hidden field; §3.10, a default that reads something hidden hides its field.
- `docs/contracts/configuration.md`: §5.5, a field whose default reads a hidden field is left out whole; §7.3, `lastFields` of the publish check; §7.14, the formulas of record types, `fieldsShown` and `fieldsFilled`, a field that comes back judged by the versions that held it as a field with the roles of each, a template's formula judged when the workspace had taken it out.

No file under `test/contract` changes. The clauses say what the code does; the code was attacked, not only read.

## What was done

- First look: three faults (R1-1 to R1-3) reproduced end to end as a member who edits record types and publishes; 22 faults planted, 5 caught by no test.
- Second look: R1-1, R1-2 and R1-3 run again as before, with variants (another kind under the id, another record type in between, another formula, `block`, `cascade`, another target): all refused, no hidden value read. 18 faults planted in the repaired code, the 5 once uncaught among them: all 18 caught, each restored (hashes compared).
- The change's own tests and their neighbours: 74 files, 2140 tests. Ten failed in two files the branch does not touch (`publish-delegation.test.ts` of the server, `resolve-cache.test.ts`), each beginning with a test over its 5 s limit on a machine under load; alone both files pass, 23 of 23.
- A private database in namespaces of its own; never the shared cluster; `pnpm verify` not run by the reviewer.

## To follow

The builder named four open points. All four were run and are true; all four are true before this branch as well, the first and the fourth more widely there (the base has no such check at all). None is made by this change. The repository is public: the steps are with the coordinator.

| No. | Severity | Area | Close |
| --- | --- | --- | --- |
| R1-10 | SHOULD, high | The check of a publish, a field that comes back, and the roles a member may take | next repair; reproduced, a hidden value read; needs three grants and a fitting role |
| R1-11 | SHOULD | The check of a publish, a new field | next repair; reproduced, a yes or no; one step does what two steps are refused |
| R1-12 | LOW | The record store, links to a deleted record | an order of its own; reproduced; needs a deletion |
| R1-13 | LOW | `records.uniqueStatus` | an order of its own; reproduced; needs the grant `customize` |

R1-5 of the first look (tests with several publishes under the default limit of 5 s) stands as it was.

The full report: `autobuild/reviews/chain-f/R1-repairs-1.md`.
