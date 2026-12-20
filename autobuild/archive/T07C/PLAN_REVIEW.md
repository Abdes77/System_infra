# Plan review of track T07C

## Round 1

Three read-only critics in parallel (completeness and architecture, step design, model/effort/cost),
each on Opus at `high`: no agent runs on Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the
owner", 9 December 2026). The coordinator sent 34 findings to the planning agent. Every finding was
applied; none was rejected. `node autobuild/ab.mjs validate` reports no errors and no warnings
after the changes (10 steps).

Step ids after the round: T07CS01, T07CS02a (timeline entries, split from the store), T07CS02b
(comment store), T07CS03, T07CS03a (KC1, split out), T07CS04, T07CS05, T07CS06, T07CS07, T07CS08.
Milestones: M1 data and core (S01, S02a, S02b), M2 API and KC1 (S03, S03a), M3 notifications and
the hook (S04, S05), M4 hardening, acceptance and documents (S06, S07, S08).

### Model and cost critic

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| C1 | MUST | `models` listed `fable`; the retry ladder and rescue would climb to it | Applied: `models` is `["haiku", "sonnet", "opus"]`; reason recorded as a `- T07C plan:` line in `docs/DECISIONS.md`. |
| C2 | MUST | `verify_timeout_s` 900 too tight (verify about 720 s) | Applied: 1,000, the `verify` limit of `tools/accept/suites.json`; recorded in `docs/DECISIONS.md`. |
| C3 | MUST | Every brief: verify takes about 12 minutes; narrow tests first, verify in the background | Applied: a "Long commands (builder and reviewer)" section in every brief (in T07CS07 for its own long commands), which also covers `kpi:k1`, `kpi:k2`, `kpi:k4`. |
| C4 | SHOULD | KC1 short form by default, full with `COMMENTS_KPI=1` | Applied in T07CS03a; the `- T07C plan:` line on KC1 says so. |
| C5 | MUST | Accept step review null | Applied (T07CS07). |
| C6 | SHOULD | Accept step on sonnet at medium | Applied (T07CS07). |
| C7 | SHOULD | Accept step `skip_verify` | Applied: its first command runs `verify`; the brief says so. |
| C8 | SHOULD | Hardening runs K4 where repair is possible | Applied: `K4_STEP=T07CS06 pnpm kpi:k4 --gate` in T07CS06; K4 stays in acceptance for the record. |
| C9 | SHOULD | KC1 as its own step after the procedures | Applied: T07CS03a (sonnet at high, opus review at medium), owning the test, the `.env.example` line and an additive `0722` with its Drizzle description only for a missed target; checks `COMMENTS_KPI=1`, `check:migrations`, at most one `0722`, `kpi:k1 --gate`; a `0722` is named in its report so T07CS06's K4 covers it. |
| C10 | SHOULD | T07CS01 on sonnet at high | Applied: the brief dictates every column, check, index and grant; the independent Opus review at high stays. |
| C11 | SHOULD | Split timeline entries from the store, earlier | Applied: T07CS02a (sonnet at high, opus review at medium) holds the feature key, `defineActivityKind`, `logActivity`, the `activity` catalog and `activity.test.ts`; T07CS02b (opus at high) keeps the store. |
| C13 | SHOULD | Accept: red e2e or a11y is BLOCKED, never DONE | Applied in T07CS07 item 5. |

### Step design critic

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| D1 | MUST | The merge rule ("newer of the oldest loaded times") contradicts its property test at a tie on a page boundary; history pages by version, not time | Applied: `mergeTimeline` now merges feeds in their server order, newest `at` first, equal times in feed order, and stops where a feed that has more has no loaded entry left (that feed is `next`). `FeedPage.entries` is everything loaded so far. Hand-written case `merge: a tie at a page boundary` added; recorded as a `- T07C plan:` line; requirement Q7.48's line in `plan.json` says "as corrected in the plan". |
| D2 | SHOULD | The `systemPolicy` grep matches comments | Applied: the check greps import lines only (`from '@erp/records/system'` or `.../records/src/system`). |
| D3 | SHOULD | Every grepped name verbatim in "Done when" | Applied: exports written `export (async) function`, `registerCommentsNotifyJob` (named and guarded like `registerNotificationsDeliverJob`), catalog keys, test titles, document headings and words. |
| D4 | SHOULD | Always-run check: no skip/todo/only/skipIf in the track's tests | Applied to every step (the track's test files that exist at that point). |
| D5 | SHOULD | Protect does not hold in the review phase | Applied: every step has an always-run check that `packages/*/test/contract/*`, `docs/contracts`, `tools/contract-*.json` equal the plan commit and are clean in `git status` (verified to fail on a stray file). |
| D6 | SHOULD | Protect other tracks' code; later steps protect earlier steps' tests | Applied: `packages/records/src`, `packages/permissions/src`, `packages/jobs/src`, `packages/db/src` (except `schema/tenant.ts` where a step owns it), `server/src/middleware`, `context.ts`, `auth/`, `notifications/**` (T07CS04 may change only `kinds.ts` and `locales/en.json`); each step protects the test files of the steps before it, and repairs add new test files. |
| D7 | SHOULD | K4 as its own acceptance command | Applied: `K4_STEP=T07CS07 pnpm accept:run --only kpi:k4 --strict` (2,400 s), out of the combined command; brief and checks agree. |
| D8 | SHOULD | Cross-step decisions written by T07CS01 | Applied as preferred: the planner wrote them now (19 `- T07C plan:` lines under `## Final build, track T07C` in `docs/DECISIONS.md`, part of the plan commit); T07CS01 writes only its own choices and its check counts the plan lines. |
| D9 | SHOULD | Named store test titles that a check greps | Applied: twelve `store: …` titles in T07CS02b (seven `activity: …` titles in T07CS02a, four `merge: …` in T07CS05). |
| D10 | SHOULD | = C9 and C4 | Applied with them. |
| D11 | SHOULD | Matrix greps and a K2 floor from the plan commit | Applied: the check greps `STORAGES`, `buildAccessPolicy`, `createRecordStore`, `commentRecipients`, refuses `vi.fn`/`vi.mock`/`vi.spyOn` and imports of `server/src/jobs/`; the matrix-folder count must be at least the plan commit's plus 40 (read with `git show <plan commit>:autobuild/kpi.json`). |
| D12 | SHOULD | `TimelineEntry` defined three times | Applied: compile-time equality (both ways) of the zod schema and the server type in `procedures/comments.ts` (T07CS03), and of the contract output and the blocks type without `pending` in `packages/runtime/src/data/timeline.ts` (T07CS05); `pnpm typecheck` fails on a drift. |
| D13 | SHOULD | `recipientAccess` is async; say why billing-stage runs | Applied: `(await recipientAccess(...))?.store ?? null` in T07CS04; T07CS03 says the billing-stage matrix calls every contract procedure in each stage. |

### Completeness critic

| Id | Level | Finding | Result |
| --- | --- | --- | --- |
| A1 | MUST | A HUMAN_TODO item to decide which plans hold `records.comments` | Applied: T07CS08 writes item `12.T07C-1 (from T07CS08)` after the last `12.T03-` item, with the `notifications.inbox` note and a `Confirm:` line; `docs/HUMAN_TODO.md` is unprotected for that step and a check greps the item. |
| A2 | SHOULD | `mergeTimeline` over N named feeds | Applied: `feeds: { name, page }[]`, `next` names the feed; tested with two and three feeds (T10D adds feeds of related records). |
| A3 | SHOULD | Hook `limit`, refusal `reason`, retry without answer with the same `commandId` | Applied in T07CS05 (`options.limit` in the key; `reason` from the first issue code; `MAX_WRITE_RETRIES` and `endedWithoutAnswer` as in `docs/ARCHITECTURE.md` 24.12). |
| A4 | SHOULD | = D3 | Applied with it. |
| A5 | SHOULD | The job name in the job file would load sign-in code into the store and the matrix | Applied: `COMMENTS_NOTIFY_JOB` lives in `packages/server/src/comments/jobs.ts` (T07CS02b); checks forbid any `jobs/` import from `packages/server/src/comments/` and any `server/src/jobs/` import in the matrix. |
| A6 | SHOULD | `comments_parent_idx` in `0720` | Applied: in the migration, the Drizzle description, the index-name test and the check; recorded as a `- T07C plan:` line. T07CS03a owns `packages/db/src/schema/tenant.ts` for a possible `0722`. |
| A7 | SHOULD | Isolation inputs: bodies, order, leak markers | Applied in T07CS03: order `list`, `create`, `edit`, `remove` with the reason in a head comment; `create` and `edit` carry a body with the tenant's subdomain and a mention token; the world's comment holds both so `leaksOf` sees a leak. |
| A8 | SHOULD | Matrix: how the own comment is seeded; "nothing written" by reading the tables | Applied in T07CS06. |
| A9 | SHOULD | Store paging test with equal times in both tables, pages ending in a tie | Applied in `store: paging 60 entries` (pages of 25 and 7). |

### Still open for the build

- The permission matrix imports server code by relative path from `packages/permissions/test/`;
  tests are outside the import rules and not typechecked, but no earlier matrix does it. If a check
  refuses it, the step reports it rather than moving the matrix out of the folder K2 reads.
- The four reviews that were to be Fable are four rows `| T07C | T07CS01 / 03 / 04 / 06 |` appended
  to the trunk table of `autobuild/FABLE_OWED.md` (that path holds the whole build's list, so the
  track's lines are table rows there; commits are filled at closing, when the track's own copy
  goes to `autobuild/archive/T07C/FABLE_OWED.md` as for T08C and T15X).
