# Review of TUI08S05 (b4eae5f33..cd5e5e9cb)

Two problems in product code found and repaired, and gaps in the tests filled.

**Full verify after this change: not run, still open.** Product code and the catalog changed, so the step waits for a new full verify; the orchestrator schedules it and has its line written here. This report deliberately has no line of the form the gate looks for.

## Found and changed

1. **Medium: a limit of 0 was shown as if it allowed nothing, while the platform reads it as "no value".** `fairUseOf` and `quotaLimit` count from 1 on. A plan with "AI tokens per month: 0" (also `records.count`, `storage.bytes`) has **no limit at all**; `imports.schedules` 0 gives 10, `roles.perUser` 0 gives 200, `workflows.*` and `config.*` 0 give their defaults. The page took the 0, showed "0" and said nothing. The brief wants 0 accepted, so it still is. Now the row shows "No limit", "Default: 5,000" or "The platform's own limit" for such a 0, and the field of a value says what 0 does.
2. **Low: `aiRequests` had no name.** The AI procedures read it from the plan (`limits.aiRequests ?? 200`) and the runbook names it. Now "AI requests per day", in the list to add from.
3. **Tests that were missing** (`plans.test.tsx`, 8 new cases, and a ninth from S07a): loading and error with "Try again" of the plan page (the brief asks for a named case per state; the shared part was no reason, because the page chooses the text and holds back its button itself); the 0 in the page and against the code that reads it; stale twice; "Take the newest values"; the plan names of the customer pages read again; the question for the least seats. No expectation of the step was changed or removed; one key was added to a list.

One line added to `docs/DECISIONS.md`. States of `/plans/$planKey` now: loading=the page of one plan, loading: names what is loading and offers no change; error=the page of one plan, error: says so, and "Try again" shows the plan.

## One answer to 0 for both staff pages (second round)

My first repair had a function of its own (`zeroNote`, texts `plansPage.zero*`). TUI08S07a, built later, already had one, so mine is gone and S07a's is brought forward: `zeroMeaning`, `zeroHelp`, `zeroValue` in `limit-names.ts`, texts `admin.limitZero`. They ask `fairUseOf` and `configLimitsOf` themselves.

- **Added to it:** a third answer, `platform`, for the four `workflows.*` limits. S07a was silent there, which was wrong: `workflowLimitsOf` counts from 1. The admin app may not import the server, so it knows the keys and not the figures; a test compares the keys with the server's file.
- **The silent keys, checked against the code that reads each:** `seats`, `aiRequests`, `email.perDay`, `email.domains_max`, `email.external`, `org.unitsMax`, `org.groupsMax`, `org.unitsPerUser`, `money.entities` and `limits.enforce` take 0 as it stands. S07a's silence is right for all ten. A test holds the full list, so a new key must be decided.
- **Identical with the joined tree `/home/user/tui08-j`:** `limit-names.ts`, `plan-limits.tsx`, `plans.test.tsx`, and the catalog objects `plansPage` and `limitZero`. `zeroMeaning` is exported for S07a only; it comes along to keep the file identical. S07a adds nothing to these.
- **Only in the joined tree (uncommitted):** `views/tenants/plan.tsx`: the question before a plan change says "The platform's own limit" for a workflow limit at 0 or unset, and lists no change between the two; two new cases in `tenant-plan.test.tsx`. Also three limit names in the catalog (`api.calls_month`, `api.keys_max`, `webhooks.deliveries_month`): `main` brought those keys, and "every known limit key has a name" was red there before I touched it. `limitZero` moved in the catalog to right after `limitNames`, its place here, so a merge cannot leave it twice.

## The shared verify, read from its log

`.tmp/TUI08-shared-verify2.log`: typecheck, lint and check ok; 77,985 passed, 1 failed, `exit 1 in 2937 s`. The one red is `Test timed out in 5000ms` in `packages/server/test/csv/legal-entity.test.ts`, no assertion. In the shared verify before it the same file passed. The step's eight code and component test files, its browser test and its two catalog objects are identical on 3113935c6. That test loads nothing of this step: the step's only files outside `apps/admin` and `e2e` are the two catalogs of `packages/i18n`, which no server source imports. The "3 of 3 alone" I did not repeat (it needs the database). This log covers the step as built, not my change.

## Run

- `pnpm test --project browser apps/admin --maxWorkers=1`: 14 files, 295 passed (286 before).
- `pnpm test packages/i18n --maxWorkers=1`: 8 passed. `pnpm typecheck`, `pnpm lint`: exit 0. `pnpm check`: `check ok`.
- In the joined tree: `apps/admin` 22 files, 520 passed (before: 509 passed, 1 failed, the missing names); `packages/i18n` 9 passed; `tsc --noEmit` of `apps/admin` without an error.
- Not run: `pnpm test:e2e e2e/admin/plans.spec.ts` (needs the database, which this review was told not to use). The builder's log shows 2 passed, before my change. That test touches no limit.

## Parts removed one at a time

Red, with (one of) the cases that caught it:

| Removed | Red |
|---|---|
| words for 0 in the row; help at the row's field; help in the add form | a 0 that the limit does not take as "none" is said |
| all workflow limits; one of them; roles per user; the silence for a real 0 | what is said of 0 is what the platform reads |
| joined tree: 0 of a workflow limit in the plan question; its words | a workflow limit at 0 or unset is the limit of the platform |
| question for a feature | a feature: asks with the number of workspaces |
| question for a limit | a limit: asks; "Cancel" sends nothing |
| most and least seats asking; policy asking | seats: asks; the policy: asks |
| publish question; retire question | publishing asks also when nobody is on the plan; retiring: asks |
| `expectedVersion: 'new'` | is created not public, active |
| the form's own version (the page's newest instead) | an answer for a feature / a limit with a newer version |
| merge after `stale`; the newest value in words | stale: overwrites nothing |
| `plan_exists` at the key; language of a refused text | plan_exists; a refused description |
| 0 accepted; negative refused | a limit nobody knows can be changed, to 0 too |
| a held limit added again | adding a limit that the plan has already |
| second click guard of the limits | a second click before the answer |
| focus back after a limit | works without a pointer |
| new plan put in the list | is created not public; plans-link: one request |
| one change after the other | plans-link: two changes of one plan |
| unknown features; "does not exist"; "could not be loaded" | a feature nobody knows; a plan that does not exist; the page of one plan, error |
| no request without permission; switch disabled | no permission; read-only |
| name of `workflows.active`, of `aiRequests`; default 200 | every known limit key has a name; the default of roles per user |

The rows on 0 and on `aiRequests` were tried on the final code, the others before the second round, which did not touch what they remove.

Green at first, red after the new cases: least seats alone; what was typed kept over a second `stale`; the plan names read again. "Take the newest values" had no case; with its new one, removing it is red.

## Only read

- Callers: `/plans` and `/plans/$planKey` in `router.tsx` load afresh on every visit, so the number of workspaces is that of the visit. `storePlan`, `planScope`, `limitName` and `limitDefault` are used in `routes/plans` only.
- Server (`plans.ts`): the version is compared under the row's lock; `plan_exists`, `stale`, `plan_in_use` and each field issue have words at the right place.
- `trialRequiresCard`: no such field exists in the contract, in the server, on 3113935c6 or in the history of any local branch. S14 speaks only of an offer's trial with or without a card. The form sends exactly the fields of `planSaveInputSchema`, and `plans.save` writes only those columns, so a further column would stay as it is.
- No floating `fc.assert` and no unawaited `page.` or `expect(locator)` in the step's lines.

## Left as it is

- `plans.setLimit` and `plans.setFeature` take no version: a limit a colleague changed meanwhile is overwritten without a word (builder's deviation, true). It needs a change of the contract.
- A feature or limit refused because the permission was taken away says "The change was not saved. Try again."; true, but trying again will not help. Low; an existing case fixes this text.
- `webhooks.endpoints`, a limit `main` brought (0 counts as 0), has no name yet; it is shown by its key. The server part does not exist on this branch.
- Nothing copied from elsewhere; no frozen contract file changed.
