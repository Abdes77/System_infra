# Independent review: workflows (permissions and isolation)

The number in square brackets is the row's line in `autobuild/FABLE_OWED.md` of main 2efc83bb8. Findings that are
still open carry no steps here (order 685); chain E's chain session has them.


Second look on Fable, by a reviewer who did not see the work, at the code as it stands in main 20ffb91152. Nothing was
repaired. Every test run went through the shared lock; the throw-away tests and the planted faults were removed again.

Verdict: no high finding. One medium, two low, one low about the
tests. Isolation between tenants, the secret and replay rules of incoming calls, who decides an approval, the principal at
every step and the publish and rollback checks held against what was tried.

## Verdict per row

- [40] T08CS08, `workflows.check` (hidden fields answered as missing ones, another tenant's ids, the preview header): sound.
- [41] T08CS09, the hardening pass (every path by which a workflow or a role reaches a published version): sound.
- [98] T08ES01, the tables: sound.
- [100] T08ES03, the step job: finding WF-1, finding WF-4. The rest sound.
- [101] T08ES04, record steps: sound; see WF-1.
- [102] T08ES05, record triggers and chain depth: sound.
- [103] T08ES06, wait, notify and e-mail steps: finding WF-1. The rest sound.
- [104] T08ES07, approvals, the part left unread before (the approval step and the escalation): finding WF-2. Who decides,
  the escalation and the step itself: sound.
- [106] T08ES08, connector steps, no credential in any output: sound.
- [107] T08ES09, schedules: sound.
- [108] T08ES10, incoming calls (secret, tenant from the host, replay, body): sound.
- [109] T08ES20, the procedures of incoming calls: finding WF-3.
- [111] T08ES21, the engine together: sound.
- [112] T08ES13, retention: sound.
- [114] T08ES14, leak, latency and the whole flow: sound (run without the long measurements).
- [115] T08ES15, the hardening of the engine: sound.
- [117] T08ES18b: not judged again here. The upgrade check was read in an earlier Fable review and was not to be read twice;
  the helpers it takes from the publish check were read here and are sound; its own tests were not run here.

## Open findings

- WF-3: workflows; medium; reproduced.
- WF-1: workflows; low; reproduced for one step type, read for two others.
- WF-2: workflows; low; reproduced.
- WF-4: tests of the step job; low; reproduced (a planted fault stays green).

All four are new: none is in the findings lists or the threat model.

## What was read

The engine (`packages/server/src/workflows/` and its step runners, all files), the six workflow jobs, the procedures
`workflows`, `approvals`, `workflowHooks`, `connections` and `publishing`, the route of incoming calls, the role access and the
member access, the removal of a member, the rules of a draft edit, the call function of the connectors (its cleaning) and the
update of a connection, the three notification kinds, the job runner's account rule, the store's publish, rollback and
version writes in both storages, `rolesOf`, `coverIssues`, the reads and issues of the workflow check of the configuration
package, the step registry of the format package, the tenant migrations 0820 to 0826, design part 8 (2.22 to 2.44, 4.5,
section 5), permissions.md (1.2, 2.11, 2.12), the reports of T08CS09 and T08ES15, the threat-model rows on workflows and the
recorded findings.

## What was run

- As found: 36 test files (workflow engine, procedures, isolation), 898 tests passed, 2 skipped, none failed.
- Throw-away tests: 4 files, 5 tests, removed afterwards.
- Planted faults: 33, in TypeScript of the review worktree only. 30 turned a test red. 2 stayed green alone because a second
  check behind them still holds; planted together with it, red. 1 stayed green: WF-4.

## Not looked at

- The upgrade check and the upgrade notice (read on Fable before).
- The findings PD-F1 to PD-F6 and AP-F1, which are repaired elsewhere, and the role and field checks of a publish beyond
  its workflow part.
- The gate for outgoing calls and the connectors beyond the cleaning of an answer and the update of a connection; OAuth.
- The portal's own API, the assistant's start of a workflow, the client screens.
- The long measurements (`ERP_KW=1`) and the K1 and K2 gates as whole suites.
- The workflow check of the configuration package line by line (its reads and issues were read, its cache and scope not in full).
