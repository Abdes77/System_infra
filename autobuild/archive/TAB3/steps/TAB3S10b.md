# TAB3S10b · Seven alert rules

## Outcome

Staff are told when a winner waits, was put into use, went back, turned worse or could not be taken back, when nothing could be given out, and when a watch is silent. Nothing needs an answer to stay safe; an alert disappears by itself when its condition is gone.

## Read

- autobuild/steps/TAB3-common.md
- docs/HOWTO.md "Add an alert rule"; packages/server-admin/src/fleet/alert-rules.ts lines 1 to 145 and from `FLEET_RULES` (packages/server-admin/src/lifecycle/alert-rules.ts holds the rules of another track, evaluated after these); src/fleet/alerts.ts lines 1 to 130; src/fleet/locales/en.json; test/fleet/alert-rules.test.ts lines 1 to 120
- the alert that is there already for these tests: `figuresMissingRule` (`experiment_figures_missing`) at the end of packages/server-admin/src/experiments/figures.ts, its texts in en.json, its lines in alert-rules.test.ts and text.test.ts (TAB2S07a)
- packages/db/migrations/platform/{4300,4320,4323}_*.sql and the migration of TAB3S08a (columns, and the index on `undo_refused_at`); the events the watch writes: packages/server-admin/src/experiments/watch.ts and steps/

## Owns

- packages/server-admin/src/experiments/alerts.ts (new), one line per rule in `FLEET_RULES`, texts in src/fleet/locales/en.json; packages/server-admin/test/fleet/experiment-alerts.test.ts (new); added codes and the numbers of rules in tests that list them (alert-rules.test.ts: today `FLEET_RULES` holds eight, the last two `finder_canary_missing` and `ads_wrong_account`; text.test.ts, whose table names every rule; packages/server-admin/test/lifecycle/alert-rules.test.ts, where the default part evaluates thirteen), the list in the comment at the head of alert-rules.ts and in docs/RUNBOOK.md only where a check asks for it

## Interfaces

**TAB2's rule stays as it is**, in its file, with its code, texts and hour; yours stand after it in `FLEET_RULES`; where between or after the rules of other tracks does not matter. No code of yours begins with `experiment_figures`, and none of your rules says anything about results or figures: `experiment_worse` tells what the watch wrote down, not what the totals say. Two alerts may be open for one test at once, theirs and one of yours; the keys differ by the code.

This step reads tables and events, nothing of the procedures (packages/server-admin/src/procedures/experiments.ts). A stop by staff is the outcome `stopped` with the code `by_staff`, no return. A text that says where to look points to the test by its id, never to a procedure of TAB3S10a, which is built after this step.

| Code | Severity | True while |
| --- | --- | --- |
| `experiment_waits` | warning | a test is in `waits` (platform row; for a tenant's its index row) |
| `experiment_applied` | warning | a version the AI or a kind put into use is watched (index row `watching`: whoever applied it) |
| `experiment_returned` | warning | a test ended as `returned` in the last 7 days |
| `experiment_worse` | warning | a watched winner has an event `worse` since `watch_from`; for a tenant's test the code `engine.worse` in the last 24 hours |
| `experiment_undo_blocked` | warning | an apply that was not undone has `undo_refused_at` in the last 7 days (whenever it was applied); for a tenant's the code `engine.undo_blocked` in the last 7 days |
| `experiment_none_allowed` | critical | a touch of version `a` in the last hour whose code does not begin `engine.`, any kind, with or without a test (what the text says: below) |
| `experiment_watch_silent` | critical | an open platform test watched by the engine has `watched_until` in the past, or null and was started more than 5 minutes ago |

- A rule reads everything of the platform, in a test also the rows of the files beside it: `ctx.tenantIds`, when given, restricts the rows of tenants, and the tests look only at their own keys.
- One rule file, one helper for "the platform's row or the index row". Every rule is one statement over platform tables, `subjectKind` `platform`, `everySeconds` 60 for the two critical ones and 300 for the others, at most 200 conditions, ordered by id.
- The key is `<code>:<test id>`; without a test `<code>:<id in test_id>`. Params: `test` (uuid, the name TAB2's rule gives it), `tenantId` (uuid, only for a tenant's test), times and counts. **Never a kind, subject, name or limit code**: `raiseAlert` allows only numbers, times, ids and closed lists; the text says where to look.
- A tenant's silent watch has no rule: `watched_until` lies in the tenant and rules read platform tables only. It is safe by itself (after 3 hours `a` is given), and a job that fails raises `jobs_failing`, but only from 20 open failures over all tenants on (`JOBS_FAILING_OPEN`). Write both into the file's comment and into the report: TAB3S14a judges whether that is enough.
- **A winner that a limit stops at the apply** (TAB3S09a): the tick reports it each time and never confirms the test, so on the platform `experiment_watch_silent` is what staff hear, an hour later. Its text therefore names both causes, a watch that does not run and one test it cannot get past, and says that everybody has the old version meanwhile. A case with such a test at 59 and at 61 minutes. In a tenant the job fails instead: the point before this one.
- `experiment_none_allowed` is raised by a refusal only: a failed read counts no touch (TAB3S06a).

- **What `experiment_none_allowed` says.** A limit refused the old version. Without an open test, while one runs or waits, and while a test is paused (from the save of a tenants' list to the next hourly run), nothing was given then. Only while a winner is watched the winner stands in (`chooseVersion` since TAB3S09b): people are served, but there is nothing to go back to, and a return would leave them with nothing. The tables cannot tell the two apart, so one text says both, and what to do: change the list, or put a version into use that keeps it. It is the only sign of finding 5 of TAB3S07: a case for each of the two, with a tenant's index row in `watching`.
- The codes `engine.worse` and `engine.undo_blocked` name the winner (TAB3S09b); no other rule counts them as refusals.

- `experiment_undo_blocked` also covers a test that ended as `stopped` with the code `changed_since` (somebody changed what was in use while it was tested, so the winner was not put into use): staff are told once. With a case.

## Done when

- `needs TAB3S10b` passes; `pnpm test packages/server-admin/test/fleet packages/server-admin/test/lifecycle/alert-rules.test.ts` passes
- the gate runs the tests of `packages/experiment-rules`, KTB 6 and its planted faults in any case; a rule you need is added there (TAB3-common.md, "Rules"), never written into a file of this step
- `experiment-alerts.test.ts` has for each rule: the condition at its border and none beside it; platform and tenant; key and params; no unfilled placeholder in title or body; one email for a warning and a critical one; the alert resolves when the condition goes; a mark planted in kind, subject and content is in no alert; the plan of each statement uses an index on 10,000 touches and 1,000 tests
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

For each rule: what makes it true for ever, what makes it miss its case (a test that ended, a row without a test, a tenant that was deleted), and does the text tell a staff member what happened and that nothing has to be done to stay safe?

## Out of scope

- New columns, screens, a rule about figures (TAB2 has built it).
