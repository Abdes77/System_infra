# Independent review (second look on Fable): access-policy

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Main at 2efc83bb8, read as it stands, with permissions.md, configuration.md §5.8 to §5.11 and design part 12,
2.6 to 2.15. The reviewer did not see the work being made.

Verdict: the rows are sound for what they claim. One new finding is open (AP-F1, medium). Two findings that
were recorded before are still open in main (T12D-F4; the entry of 21 December 2026 on made files). Nothing of
severity high.

## Verdict per row

- [49] sound. The sub-path gives constants, types and one pure function; it imports types only.
- [54] sound. Link-rule branches on both record layouts and both storage settings; five planted faults red.
- [85] sound. The array form of `in` means the `or` of the equalities, null and negation included; two planted faults red.
- [177] sound. The keep rule of views in the resolution and the `views.core` rule of `draftApply`; three planted faults red.
- [178] sound. A view reaches a person only through the resolved configuration (members, the preview's own rule, the portal only with roles, a public link never), and a draft only through `draftApply`; the expansion runs in the browser and its query goes through the record store.
- [472] sound. Every path from a stored role to a policy goes through the one expansion with the schema of the same stack; the cache is kept per stack object, audience and role set; three planted faults red.
- [474] sound. Role shape check, the `access.rules` gate and `roleVarsUsed` for named actions; three planted faults red.
- [475] sound. `allows`, the export listing, the CSV export and every server path that makes a file (PDF, report file, e-mail, screen copy) read under the export rule; six planted faults red. See "Findings open" for made files.
- [476] sound. The resolved `export` answer says no more than the policy; a personal or hidden condition is opaque; one planted fault red.
- [480] finding AP-F1. The matrix and its reference model are independent of the code: the model imports types only and builds no policy; four planted faults red.
- [481] sound. Tags and actions matrices; both models import types only; six planted faults red.
- [482] sound. `access.explain`: another tenant's user and record are not found; nothing an admin cannot see is named or given away by `holds`; four planted faults red.
- [483] sound. The step changed no source file (one test file); its flow test passes and went red under a planted fault.
- [485] sound. Report files are built under `export`; `print.outputAttach` and the download need `export`; permissions.md §3.11 matches the code; three planted faults red.
- [492] sound. Roles in the name of someone who is no member, the invitation hooks and `members.*`; three planted faults red.
- [493] sound. Units and groups go with the membership on every way out and before every way in; two planted faults red. See "Findings open" for T12D-F4.
- [691] sound. Staff are asked for the feature key at a rollback and the refusal names it; one planted fault red.
- [715] sound. K10R2 and K11R2: the row errors of an import name only fields the importer may see now; one planted fault red.

## Findings open

| Id | Area | Severity | How found | Known or new |
| --- | --- | --- | --- | --- |
| AP-F1 | permissions inside one workspace | medium | reproduced | new |
| T12D-F4 | org units and groups | medium | read | known |
| FINDINGS.md, 21 December 2026 (T12D merge review) | made files | low | read | known |

## What was read

`packages/permissions/src` (policy, tags, vars, delegation, contract, the server side of role assignments and of
units and groups); `packages/records/src` (store: condition, get, access, actions, rights, totals key and
memory, list; sql: compile, field-sql); `packages/config/src` (server/loader, format/stack, format/document,
format/refs, resolve, member-policy, access-rules, hidden-reads); `packages/server/src` (delegation,
auth/left-roles, the invitation hooks of auth/instance, auth/allow-list, access-explain, config-edit-rules,
role-access, print/access, reports/may-export, reports/export, share/copy, print/email, the notify step, and the
procedures members, org, access, print, csv, reports, publishing, builder); `packages/server-admin/src/
procedures/tenant-config.ts`; the delegation oracle whole and the imports of the tags and actions oracles.

## What was run

35 test files, 7,458 tests, all green on the clean tree, each run through the shared lock: the `in` list and
link-rule suites of `packages/records` (129), the tags, actions and delegation matrices with their unit suites
and the store's named actions (6,834), the expansion cache, role variables and member suites (75 and 57), the
explain and rollback suites (54), the export-action and print suites (44), and the flow, import, views and
feature-gate suites (265). One throw-away test for AP-F1, removed again; the worktree is clean.

## Planted faults

40 planted, 40 turned red: 7 in the SQL of conditions and link rules, 6 in tags and the delegation rule, 4 in
named actions, 4 in the expansion cache and `roleVarsUsed`, 4 in role and unit clearing, 4 in `access.explain`,
2 in the staff rollback and the import errors, 3 in the export paths, 4 in views and the resolved answer, 2 in
the role shape check and the `access.rules` gate. One of them (units and groups after a removal) was green in
the first six files chosen and red in the two org suites that pin it.

## Not looked at

The publish side of the delegation rule and the formula checks of a publish, the portal policy and public
links, the directory and single sign-on paths beyond their clearing of leftovers, the write path, history,
computed fields and stored totals of the record store, the scoped index plan of `list`, the client. No browser
suite was run.
