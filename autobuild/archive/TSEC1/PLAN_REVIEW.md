# Review of the plan of track TSEC1

The plan was written by one planning agent and then read by critics that did not write it.
Round 1 gave 26 findings and three decisions of the track session. This file says what was
changed, what was left as it was, and where the plan departs from `autobuild/SPEC.md`. The spec
itself was not edited.

## Deviations

Read by every builder. Where the spec and this section differ, this section is the plan.

1. **Eight steps, not four.** The spec's outline has four. The plan has: the test helper
   (TSEC1S01), the attack case (TSEC1S02), the catalog test (TSEC1S03), the repair (TSEC1S04),
   `TEMP` (TSEC1S05), the security register (TSEC1S06), the documents (TSEC1S07) and the
   acceptance (TSEC1S08). The catalog check and `TEMP` are different risks (a test, and a
   grant); the helper is reviewed before the case leans on it.
2. **Both tests are written before the repair.** The spec puts the catalog check after the
   migration. Here it comes first and is protected, so the gate of TSEC1S04 cannot pass
   without QSEC1.2: `pnpm verify` runs the catalog test. TSEC1S02 and TSEC1S03 fail
   `pnpm verify` by design (`skip_verify`); their gates prove each test red on today's
   functions and able to turn green.
3. **The rules cover more than `prosecdef`.** Every function that is `SECURITY DEFINER` or
   sets a `search_path` is in scope: `platform.signup_insert` runs inside `signup_create` with
   a path of its own, `platform.template_versions_guard` is a trigger function, and
   `tenant_fn.protect` sets `pg_catalog` alone. 23 functions in the platform database and 2 in
   a tenant database, where the spec counts the 22 definer functions.
4. **The hole cannot be shown for a tenant function.** The spec asks to prove it "for at
   least `usage_add` and one tenant function". The only tenant definer function,
   `tenant_fn.purge_tenant`, already ends its path with `pg_temp`; only its types are
   unqualified. The case proves the hole for `platform_api.usage_add` and reports for each
   tenant database that no shadow ran and why.
5. **Three frozen changes, not one.** Besides `docs/contracts/tenancy.md` §3: the frozen test
   `packages/db/test/contract/platform-api.test.ts` pins the old path in one constant; §9 of
   the contract gets the row of `withTempObjects` (both in TSEC1S04, review
   `autobuild/reports/TSEC1S04.review.md`); and, if `TEMP` is revoked, §1.1 gains "nor `TEMP`"
   (TSEC1S05, review `autobuild/reports/TSEC1S05.review.md`). Each has its record line.
6. **"No backslash" is a body rule (2e) and two patterns are rewritten.** The spec says "same
   bodies". `\d` becomes `[[:digit:]]`, which is PostgreSQL's own definition of `\d`, and `\.`
   becomes `[.]`: each pattern accepts exactly the text it accepted before, whatever the
   locale. The rule is kept because a caller's `standard_conforming_strings = off` changes
   what a backslash in a body means (T14R's test has the same rule). The gate of TSEC1S04
   compares every new body with the old one under exactly these rewrites.
7. **Body rules beyond the spec's list**: no type before a string literal (2d), column
   definition lists (2f), no `xmltable` or `json_table` (2g), no cursor parameters (2h), no
   statement that defines a type-bearing object (2i), no `is of` (2j); and for the path, every
   entry must exist, never be `"$user"`, and be a schema in which only its owner may create.
8. **`TEMP`.** The expected decision is to revoke it. Where `erp_migrator` does not own the
   database (a hosted one) the migration only warns, and a restored or copied database has
   `TEMP` for `PUBLIC` again: `docs/HUMAN_TODO.md` item 3.1 gets one line, and TSEC1S06 records
   an open finding of severity low. `pnpm isolation:probe` is not changed (see finding 20).
9. **A shared check changes.** `STEP_ID` in `tools/checks/findings.mjs` is widened so that
   `TSEC1S04` is a step id, with its unit test. The spec does not name the register; the
   finding is recorded there as F-17 because it is where the owner reads security findings.
10. **Acceptance runs more than the spec lists**: `pnpm kpi:k4 --gate` (`autobuild/CHAIN.md`
    asks it of every track that adds a migration; also in the gates of TSEC1S04 and TSEC1S05),
    `pnpm test:split` for the database tests and the case, `pnpm test:e2e` run by the gate
    itself, and a copy of the test database in which one function gets its old path back and
    the case must fail. `node tools/checks/report.mjs` is not a check: it failed before this
    track with `no row for suite kpi:jobs`.
11. **The attack runs through the local superuser.** `withTempObjects` connects as
    `local_superuser`, grants `TEMP` inside one transaction that is rolled back, and switches
    to the app role with `set local session authorization`. Every privilege check is the app
    role's; the role itself creates the temporary objects. It is the only way the case works
    both before and after `TEMP` is revoked.
12. **Fable may build on a late attempt.** `max_attempts` is 4, as `autobuild/CHAIN.md` fixes
    it; the third and fourth attempt of a step go up the model ladder and may reach Fable.
    Accepted, although the track's rule is that Fable builds nothing.

## Round 1

Decisions of the track session: the commit trailer names Claude Opus 5.5 (applied);
`max_attempts` stays 4 (deviation 12); rule 2e stays (deviation 6: the rewrites accept exactly
the same inputs).

| # | Finding | Result |
| --- | --- | --- |
| 1 | plpgsql compiles once per session | Applied: a baseline session, then shadow sessions in which shadows and controls come before any call; a control with a plpgsql declaration (`v date;`) |
| 2 | `withTempObjects` serialises on `pg_database` | Applied: `lock_timeout` of 30 s in the helper, short sessions, explicit Vitest timeouts, a file under a minute; the helper's test and the case run in one invocation (TSEC1S02 check 4); single-file runs are wrapped in `timeout 180`, the suite-wide run in `timeout 840`; TSEC1S05's brief says the same |
| 3 | `skip_verify` hides breakage of shared files | Applied as TSEC1S02 check 4: the isolation suite and the database tests in one run, in which only the new case may fail (Vitest's `--exclude` does not work with this configuration, so the report is read instead) |
| 4 | Compare outcomes, not row counts | Applied: SQLSTATE and message, or success; a database is visited once |
| 5 | Control case with a fixed title | Applied with other numbers: over all databases the client reaches at least 20 definer functions (21 less `signup_create_staff`), the admin at least 22; the gate requires the case present and passed |
| 6 | Scratch copy with `TEMP` revoked | Applied; timeout 600 s |
| 7 | Roles | Applied: every `erp_…` role that does not own the functions, and `PUBLIC` may execute none; the case runs under `pnpm test:split` in TSEC1S04 and TSEC1S08 |
| 8 | The helper as its own step | Applied: TSEC1S01, protected from TSEC1S02 on |
| 9 | Report per tenant database | Applied (deviation 4) |
| 10 | The gate of the repair passes without QSEC1.2 | Applied by order: the catalog test is TSEC1S03, before the repair, protected; the conditional `0091` repair is gone; Fable reviews the repair, opus the catalog test |
| 11 | Same bodies as a gate check | Applied: TSEC1S04 check 3 builds a database without the `009x` files and compares arguments, result, language, owner, grants and normalised bodies of every function in scope |
| 12 | Wider protect | Applied in TSEC1S04, TSEC1S05 (all but `testing.ts`) and TSEC1S06 |
| 13 | Fresh and existing order | Applied: the same check builds a database from all files in name order and requires it equal to `erp_test` |
| 14 | K4 in the repair and `TEMP` steps | Applied |
| 15 | `withTempObjects` in tenancy §9 | Applied in TSEC1S04, same record line |
| 16 | Forms rule 2 misses | Applied: rules 2f to 2j with pure cases and one gate plant (a column definition list); 2d reads non-composite types only |
| 17 | Path entries | Applied: part of rule 1, three gate plants |
| 18 | Probe reads the findings | Applied: each plant needs a finding of the expected rule that names `tsec1_probe.f()`; the correct function must not be named |
| 19 | Model of the catalog step | Applied: opus at high, reviewed by opus at high |
| 20 | The revoke is lost silently | Applied as an open finding (F-18, low, citing `docs/HUMAN_TODO.md` item 3.1) and §1.1 gains "nor `TEMP`". Not in the probe: `docs/RUNBOOK.md` calls every probe defect a security incident that stops releases, which is too much for a second lock on a database whose owner has not yet run one statement; F-18 hands the probe to a later track |
| 21 | Security register | Applied: TSEC1S06 (F-17 closed by TSEC1S04; `STEP_ID` widened with its test) |
| 22 | The recipe's example | Applied as a review: TSEC1S07 is reviewed by opus at medium, which runs the example through the catalog test |
| 23 | Proof cell and `findings --schema` | Applied in TSEC1S07 and TSEC1S08 |
| 24 | The gate runs the browser suite | Applied; the builder runs it once too, with a blocking wait |
| 25 | Acceptance does not depend on the documents | Applied: it depends on TSEC1S01 to TSEC1S05 and reports the status of TSEC1S06 and TSEC1S07 |
| 26 | A fourth planted leak in the K1 self-test | Not applied: the self-test samples three kinds of leak for some four hundred cases and is not kept per case, and a fourth fault changes `tools/kpi/k1-selftest.mjs` and `faults.ts`, outside the spec. In its place the gates of TSEC1S04 and TSEC1S08 give one function its old path in a copy of the test database and require the case to fail naming it. Left to the chain session |

`node autobuild/ab.mjs validate` after round 1: valid, no error, no warning.
