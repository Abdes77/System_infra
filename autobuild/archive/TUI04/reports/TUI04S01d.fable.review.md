# TUI04S01d: independent review of the change to permissions (Fable)

Independent review (docs/REQUIREMENTS.md section 12); I did not see the work. Subject: the rights
code of TUI04S01d as it stands on HEAD `9272b24841`, mainly what the step review changed itself
(`3768ca977`): `packages/server-admin/src/config/upgrade-check.ts` and what it calls or is called
by (`publish-check.ts`, `upgrade.ts`, the rollout files, `procedures/upgrades.ts`).

Verify: not run (I was told to run no full verify; the tests of the area are below)

In one sentence: the check does what `configuration.md` 10.7 says and every planted fault but one
turned a test red; finding 1 stands open, so the first owed question is answered "not everything".

## Findings

### 1. Low to medium, open: one kind of value that the store hides by inheritance is not followed

- Where: `shownBy` in `upgrade-check.ts`, so every run as the triggering user it serves: an
  unchanged workflow the tenant holds, one the write changes too, and one of staff's alone.
- What: `docs/contracts/permissions.md` 3.10 (`effectivePolicy`) names three kinds of field whose
  value carries another field's value; `shownBy` follows two, though its comment claims all the
  inputs. Clause 10.7 (a) and (c) name the same two, so the contract is short by the same kind.
- Proven by a run (a scratch test, taken out): for one pair of stacks the upgrade check gave no
  issue, publishing refused the same pair for a publisher who cannot see the source field, and
  the same workflow run as a role was refused by the upgrade check.
- Why not higher: it needs a template version of one shape under a tenant-held workflow that runs
  as the triggering user, the value is carried only in a narrow case, and the keys are off.
- Not repaired, as told. The exact change (one line in `inputsOf`), the test that is red before
  and green after (tried on a copy: 148 of 148), and the words 10.7 needs are in my answer to the
  coordinator, not here: the fault is open and the repository public. The clause is frozen: the
  repair needs its record line and a review by one who did not write it.

### 2. Test gap, low, open: the middle reference of a path of two references is unproven

- Taking out the line of `shownBy` that reports each reference walked left 107 of 107 green (the
  first reference is also an own read; no test has a path of two). The code is right, by a scratch
  case. Wanted: one case with two references beside "a field reached through a reference".

### 3. The owed questions, each answered by a run or by the code

- **What a computed field newly shows.** Followed: own fields, system names, a reference and the
  field behind it (one and two hops), computed fields in a chain, a rollup with its link field,
  measure and condition, a number pattern; from a placeholder, a recipient formula,
  `trigger.when`, `old.<field>`, a saved record, a watched trigger field; a plain field that
  becomes computed; a text field that becomes a reference (its label field). Not: finding 1.
- **A role's conditions.** A changed value, a removed condition, an unhidden field: refused
  (`coverIssues`). A new condition over a visible field passes (it narrows); over a hidden field,
  a computed field that reads one, or through a hidden link field of a branch: refused. The same
  condition whose field starts to read a hidden value: a notice, no refusal (TUI04S01e, the chain
  session's decision of 25 December 2026). As the contract says; nothing new found.
- **Skipping the check.** No way found. `commitVersion` with `source: 'upgrade'` has one caller,
  `upgradeOne`, behind the check; a rollout wave applies through `applyUpgrade` and rolls back
  through `rollbackUpgrade`, whose check runs under the store's lock in both storages; planning
  blocks on the same issues. A rollback in the builder is the publish check's (older, 7.14).
- **Names in refusals.** Issues carry ids and body paths only; a rollout keeps ids and no message
  from tenant data; the console adds names for staff with `config.edit`. A refusal writes nothing.
- **Tenant data.** The check is pure; its callers read versions, draft, old values and acting keys
  through the tenant's own database. The plan cache is keyed by schema content, no record data.

## Planted faults (each alone; the file put back, sha256 equal)

| Fault | Red |
|---|---|
| `shownBy`: rollup inputs / rollup condition / target fields of a path taken out | 2 / 2 / 2 of 107 |
| `shownBy`: no depth / number pattern out / own reads out / the references walked out | 3 / 3 / 19 / **0** (finding 2) |
| a changed role not seen / unchanged workflow not judged / staff's alone not judged | 7 / 13 / 5 |
| names of a role's run out / formulas out / the closure of the step review out | 1 / 5 / 5 |
| holder is the role after / a body that was off counts / conditions on the policy as built | 7 / 15 / 2 |
| `conditionIssues` out / `coverIssues` out (147) / `upgradeOne` ignores the issues / the rollback check does not throw | 6 / 18 / 12 of 40 / 8 of 44 |
| rollout planning drops the workflow issues / the plan ignores the staff opener | 1 of 49 / 3 of 138 |

## Commands and reading

- `pnpm exec vitest run packages/server-admin/test/upgrades`: 3 files, 147 passed; the three
  `publish-check*` files of `packages/server/test/workflows`: 57 passed; `rollouts/plan.test.ts`
  and `rollback.test.ts`: 9 passed. About 40 scratch pairs of stacks in a test file, deleted.
- No full verify, browser suite or commit. `autobuild/kpi.json`, `docs/KPI_LOG.md` and `docs/acceptance/suites.json` were changed by another process meanwhile, not by me.
- Read whole: `upgrade-check.ts`, `publish-check.ts`, `upgrade.ts`, the step's brief, report and
  three reviews; in part `classify.ts`, `store/computed.ts`, `service.ts`, the rollout files.

VERDICT: change `shownBy` to follow the third kind of permissions.md 3.10, with its test and the words of 10.7

## Afterwards (the track session, 31 December 2026)

Finding 1 is repaired as asked, with the words of 10.7 and its record line, and read by another
reviewer: `TUI04default.review.md`. Finding 2: the case with two references stands in
`upgrade-check.test.ts`.
