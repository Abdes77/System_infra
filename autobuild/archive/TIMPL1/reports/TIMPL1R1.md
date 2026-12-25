STATUS: DONE

The closing repairs of track TIMPL1. `main` was not merged. Nothing was committed.

**Read this first: a decision is needed before anyone runs tests on this machine's own PostgreSQL.** `4032` was edited, as the brief asks, and the
migrator refuses an edited file in every database where the old one ran. On this machine that is `erp_dev`, `erp_test`, `erp_multi_platform`,
`erp_moved_platform`, `erp_e2e` and `erp_rehearsal`. The brief allows rebuilding `erp_dev` and `erp_test` **only**. I rebuilt those two and left the
others alone. But the setup of every vitest run also migrates `multi` and `moved`, so any test run on the machine's server now stops with
"migration platform/4032_intake_profile_offers_profile_idx.sql was applied before and its file has changed since". My runs therefore used a private
PostgreSQL 16 (empty data folder, own network and mount namespace, port 5432 inside it), which is stopped and removed. Whoever may decide
it can rebuild the local test databases with:

    node --input-type=module -e "import { psql } from './tools/db/lib.mjs'; for (const d of ['erp_multi_platform', 'erp_multi_a', 'erp_multi_b', 'erp_moved_platform', 'erp_moved_tenant', 'erp_e2e']) psql('drop database if exists ' + d + ' with (force)')" && pnpm db:setup

`erp_rehearsal` is rebuilt by its own command on every run. In a container that never ran the old `4032` nothing is needed.

Verify: exit 0
Verify time: 2027.5 s
K1: 0 leaks, 3,070 cases, 0 failed; tenant tables 106 of 106, procedures 250 of 250, jobs 54 of 54 (`pnpm kpi:k1 --gate`, exit 0)
Attack cases changed: three in `leaving.test.ts` and `review.test.ts`, because the rule changed (old and new assertions under S1); none in `attack.test.ts` or `packages/server/test/isolation/intake-profiles.test.ts`
Deploy: five additive platform migrations (4030, 4031, 4032, 4033, 4034), no variable, no step by hand

## M1: a half-built index of 4032

`4032` now says `create index concurrently if not exists`. `invalid-index.test.ts` has no list of real files, so it was not touched. The new
`packages/db/test/migrate/intake-profiles-index.test.ts` runs the text of `4032` and of `4034` in a scratch schema: a writer holds the table, the build
breaks off, the index is invalid; the next run drops it and builds a valid one.

- Failed first: yes. With the old text the second attempt ended with `relation "intake_profile_offers_profile_idx" already exists`.
- The instruction to drop the index by hand is out of `docs/BUILD_REPORT.md`. `1100` and `1101` were not touched.

## S1: the text leaves with the workspace

`deleteTenant` (`leaveShelf` in `packages/server-admin/src/procedures/delete.ts`) calls `platform_api.intake_profile_withdraw` for each published offer of
the workspace and then deletes all its offers. There is no copy of the rule.

- Failed first: yes. Run against the old code, `leaving.test.ts` alone: 5 failed, 5 passed. Four showed the profile still published with the text. The fifth, the deleted
  workspace put back from a backup, failed for a reason of the test itself (`changed_since:storage_state`: it did not yet put the workspace's storage row
  back), so that case was **not** shown to fail because of the old rule.
- **Order of the locks**, written in the comment of `leaveShelf`: the workspace's own rows, the lock of the shelf, the row of the workspace, offers and
  profiles, then what goes by cascade. A withdrawal takes shelf, row, offers; staff take shelf, offers; an offer takes the row alone. Nobody who holds the row asks for the shelf.
- **No ring, proven** in the new `locks.test.ts`: a withdrawal inside a session that holds the shelf while the deletion waits for it; withdrawal and deletion of one workspace
  in both orders; two deletions that share one text; two deletions that each change an offer of the other; a publish and a deletion in both orders. To see that this
  can fail, I put the row before the shelf for one run: PostgreSQL answered `deadlock detected`. That change was taken back.
- Not examined further: rings among the other tables of a deletion, which have nothing to do with the shelf and were there before.
- **What a workspace that uses such a profile by signature sees afterwards:** the search no longer returns the profile, with no error and no reason, so the next file of that
  kind is mapped as if the profile had never been there. Plans already made from it stay as they are. A workspace whose own offer stood behind
  it with another text sees that offer go from `published` back to `offered`. Today nobody is affected, because nothing calls the shelf yet.

The changed cases:

| File, case | Old assertion | New assertion |
| --- | --- | --- |
| `leaving.test.ts`, "deleting: a workspace takes its offers with it and leaves those of another" (now "takes all its offers with it, and those of another stand") | the profile's row is unchanged, `published` with A's text, and still answered by signature; A's word is in the table of profiles; B's offer behind it is unchanged | the profile is `withdrawn` without a body and not answered; A's word is in no table; B's offer behind it, which has another text, is `offered` again with its text; B's open offer is unchanged |
| `leaving.test.ts`, "deleting: after it, the other workspace can still take the profile back" (now "a profile stays while another workspace offers the very same text") | the profile stays after the deletion though B's text differs, and goes when B withdraws | the profile and B's offer are unchanged when B offers the **same** text, and go when B withdraws |
| `review.test.ts`, the four seeded runs | a text and a published profile without an offer were allowed once a workspace that offered the text had been deleted | no exception: every text and every published profile needs a standing offer (stricter) |

New cases: the only offerer deleted; a retired profile; two offers of one workspace; the deleted workspace put back from a backup. The restore refuses a
workspace that has no row, so that last test puts its platform, sign-in and storage rows back by hand, as an operator would have to, and then runs a real restore.

Corrected: the design (L9 and the table of section 7), ARCHITECTURE, RUNBOOK, THREAT_MODEL (a word in one row, one new row), BUILD_REPORT and code comments. The TIMPL1S05 line
in `docs/DECISIONS.md` stays as history; the new line there gives the old rule, the new one and why.

## S2: what only the caller can prove (no code)

The four functions have no caller in product code. Five things therefore are **not proven** by this track, and stand now at the end of `autobuild/specs/TIMPL/SPEC.md`:

1. the server passes the session's own tenant, never one from an input;
2. no offer is made in a support session;
3. the header is checked as the file has it, before it is normalized;
4. the sharing setting is obeyed, also in the job;
5. the offer id comes from `newId()`.

## N3: a wait with a limit, a search with a limit

New migration `4033_intake_profiles_limits.sql`.

- `platform.intake_profiles_lock_tenant` locks the row of the workspace, waits 5 seconds at most, puts the caller's `lock_timeout` back and answers `SHELF_BUSY`. The code is in
  `PlatformErrorCode` and in the list of `platformApi`. Withdrawal and deletion both use it. `erp_client` may not call it.
- `tenants.delete` answers `CONFLICT` with the reason `shelf_busy`. The deletion asks for the row once **before** it cancels at Stripe or removes anything, so a held row leaves everything in place.
- **What is not whole:** if the row is taken only later, after the workspace's own database has been emptied, the platform transaction is undone whole but the records are already gone.
  Records and platform rows are in two databases, so no transaction covers both. Running the deletion again finishes it; a test shows that. This was so before for any late failure.
- Only the wait for the row of the workspace has the limit. A withdrawal can still wait without one, holding the shelf, in one odd case: another workspace's offer with the very same id that is not committed yet.
  That lasts as long as that one statement, unless SQL runs as `erp_client` (threat model, point 4).
- `intake_profiles_by_signature`: more than 20 signatures, or one that is not 64 lower-case hexadecimal characters, finds nothing and raises no error. Tested with 21, 100,000, 63, 65 and a million characters, capitals, a line end and a null.
- Failed first: yes. The withdrawal waited until the test's own `statement_timeout` ended it; with 21 signatures the profile was found.

The difference between the functions of `4030` and `4033`. Owner, `search_path`, rights and all other checks and their order are the same; the grants are written again:

    intake_profile_withdraw
    -  perform 1 from platform.tenants t where t.id = p_tenant_id for no key update;
    -  if not found then
    +  if not platform.intake_profiles_lock_tenant(p_tenant_id, false) then

    intake_profiles_by_signature
    -   where p.state = 'published' and p.signatures && p_signatures
    +   where cardinality(p_signatures) <= 20
    +     and not exists (select 1 from unnest(p_signatures) as s
    +                      where s is null or s !~ '^[0-9a-f]{64}$')
    +     and p.state = 'published' and p.signatures && p_signatures

## N5: the staff list of offers

`4034_intake_profile_offers_state_idx.sql`: index on `(state, offered_at, id)` where `offered_by is not null`, built concurrently with `if not exists`. The index alone was not enough: the list was ordered by `id`, which
there meant the text of the answer, so PostgreSQL still sorted. The query now names the column; the order is the same. Proof: with 8,000 offers and no planner setting changed that favours an index, both the first and a later page show `Index Scan using intake_profile_offers_state_idx` and no sort.
The test plans with the values given (`force_custom_plan`); a plan PostgreSQL might reuse for all values was not looked at.

## N6: the title of the seeded case

"every order of leaving" is now "seeded random changes of the shelf, two at a time", and each case says what is checked after each of 30 pairs. The comment says that four seeds are a sample, not all orders.

## N7: the recorded result of verify

`pnpm accept:run --only verify` ran out of its 1,000 s again (1001.1 s). `docs/acceptance/suites.json` records `fail` with `timedOut`, written by the tool; the limit was not raised. The tool also rewrote `570.0` as `570` in another entry.
The plain `pnpm verify` before it ran to its end with no failed test.

## N1, N4: notes

- N1: the design says that signatures and the name of a profile outlive a withdrawal, and that "the text" is the body and the unfamiliar headers.
- N4: `autobuild/FINDINGS.md`, TIMPL1-F1: the limit of 1,000 offers a workspace never resets.

## Commands

| Command | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each; `check` again after the last change of a document |
| the track's tests with those of deletion, restore, migrate and the isolation inputs | the run over 37 files had 1 failure of 1,029 (below); after its repair the migrate tests and `outside.test.ts` passed (80 tests), and the full verify covers all |
| `pnpm verify`, alone, on a server built from nothing (`.tmp/timpl1/TIMPL1R1.log`, JSON `.tmp/timpl1/TIMPL1R1-verify.json`) | exit 0, first run: 1,905 test files passed and 28 skipped, 77,858 tests passed, 51 skipped, 0 failed |
| `pnpm kpi:k1 --gate` | exit 0 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |
| `pnpm accept:run --only verify` | `fail`, 1001.1 s, timed out |

What failed on the way, all from this step's own work and repaired: `outside.test.ts` met the scratch table of the new index test, which named a tenant (the column is left out now); CF-1 refused a `lock_timeout` clause on the new function
(it is set and put back inside); cases that waited out the limit held the one shelf lock against other test files (they have databases of their own now). No failure known to come and go under load appeared.

Deviations:
- The runs used a private PostgreSQL, not the machine's (top of this report). On the machine's server only `erp_dev` and `erp_test` were rebuilt.
- The brief names `docs/design/part-40-changes.md`, `autobuild/specs/TIMPL/SPEC.md` and `autobuild/FINDINGS.md`; the general rules close them to a step. The brief was followed, for exactly what it names.
- "N3: a deletion must fail whole" holds for the platform transaction, and for everything when the row is held at the start; see "What is not whole".

Reuse: nothing generic was built, so nothing was searched for or copied. The withdrawal function, `createScratchLayout` and the restore helpers of the tests were reused.

Skipped: none. K2, K4 and `pnpm test:e2e` were not asked for and not run. This changes a function of tenant isolation, so it needs an independent review by somebody who did not build it before it merges.
