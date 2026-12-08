# Review of the plan of track T11C

The planning agent wrote the plan. Three read-only critics that did not write it then read the
plan, the briefs, `autobuild/SPEC.md`, `docs/design/part-11.md` and `autobuild/PLANNING.md`
(`autobuild/CHAIN.md`, step 4):

| Critic | Model, effort |
| --- | --- |
| Completeness and architecture | Fable, high |
| Step design | Opus, high |
| Model, effort and cost | Opus, high |

The track session merged their round 1 findings into twenty points and passed them to the
planning agent. This file says what was done with each one. Afterwards
`node autobuild/ab.mjs validate` reports `valid`: eight steps, no error, three warnings,
answered at the end.

## The plan after round 1

| Step | Title | Builder | Review |
| --- | --- | --- | --- |
| T11CS01 | Tables and uptime source | opus, medium | opus, high |
| T11CS02 | Stripe stand-in, server exports, credit text, CLI shell | sonnet, high | opus, high |
| T11CS03 | Compute, apply, monthly run | opus, high | opus, high (money) |
| T11CS04 | Staff procedures and permissions | opus, high | **fable, high** (permissions, independent) |
| T11CS05 | Staff page and browser test | sonnet, high | opus, high |
| T11CS06 | Integration: a whole month against the stand-in (integrate) | opus, high | opus, high |
| T11CS07 | Acceptance: run and record | sonnet, medium | none |
| T11CS08 | Documents | sonnet, high | none |

## Round 1 findings and what was done

### Structure and models

1. **Retries could reach Fable. Done.** The ladder in `ab.mjs` moves attempts 3 and 4 to the
   strongest tier listed, and `models` must list `fable` for the review of T11CS04. So
   `max_attempts` is 2: the same model, then the same model with the failure explained.
   - **A step that fails twice goes to rescue.** The rescue is a replan on opus, never a retry
     on Fable. Fable builds nothing in this track.
   - **The third review try.** `ab.mjs` sends it to the strongest tier. For a step that does not
     change permissions (every step but T11CS04), the session runs that try on opus at high.
   - **When Fable is at its usage limit.** The review of T11CS04 runs on opus at high and is
     owed in `autobuild/FABLE_OWED.md` (CHAIN.md, "When Fable is at its usage limit").
2. **The old T11CS02 was split in two. Done.**
   - **T11CS02** (sonnet high, opus review): the stand-in routes, with paging, idempotent
     replay and conflict, invoice planting, a renewal that uses the balance, and
     `total_excluding_tax` and tax on its invoices. Also the four `@erp/server` exports, the
     catalog text of a credit, the stand-in tests, and the CLI shell tested with fakes.
   - **T11CS03** (opus high, opus review): the schedule, compute, apply, run and their tests.
     Step 02's tests are protected in it. The review stays on opus because CHAIN.md keeps
     Fable for isolation, sign-in and permissions.
3. **The old T11CS03 was split in two. Done.**
   - **T11CS04** (opus high, Fable review): the contract, `roles.ts`, `audit.ts`, the handlers,
     `permissions.test.ts` and the updates to the existing list tests. Its `why` names the
     opus fallback and the owed Fable look.
   - **T11CS05** (sonnet high, opus review): the page, router, sidebar, catalog,
     `e2e/db.ts` helper and browser test. T11CS04's files and tests are protected in it.
4. **T11CS01 gets a review, opus high. Done.**
   - The review compares 1105 with design 3.3 column by column, and checks that no token or
     response body reaches an error or a log.
   - The migration adds `revoke delete on platform.service_credits from erp_admin` (the
     precedent is `staff_audit` in `0002`).
   - The schema test expects 42501, and the step writes one `- T11CS01:` line.
   - Checks: grep for the revoke and for the DECISIONS line.
5. **Integration step (T11CS06). Done.**
   - Effort high, review opus high.
   - The permission files are protected: `roles.ts`, `contract.ts`, `audit.ts`,
     `procedures/index.ts`, `procedures/credits.ts`.
   - A check confirms they are unchanged since the last `T11CS04:` commit.
   - The `runMonthlyCredits` grep allows `packages/server-admin/src/index.ts`, and the brief of
     T11CS03 makes that root export explicit.
   - The cap is tested with a paid April invoice of 1999 plus 500 tax under a 100 % band:
     fee = credit = 1999, state `computed`.

### Behaviour (brief of T11CS03, with named tests)

6. **Budget and pages. Done.**
   - Compute and apply take `{ budgetMs, after }` and work in tenant-id order. They answer
     `done` and `next`; the run takes and answers an opaque `resume`.
   - `computed_at` and `applied_at` are set only when the last page is done.
   - The procedures answer `next`, and the page calls again until `done`.
   - Test: 300 stand-in customers under a small budget over several calls. A `- T11CS03:`
     DECISIONS line hands this over to T11D.
7. **Races. Done.**
   - `withMonthLock` is one transaction holding `pg_advisory_xact_lock` over the Stripe call.
     Compute, apply, setUptime, hold, waive and setSchedule all take it.
   - Apply's final update guards on `state = 'computed'` and on `credit_minor` equal to the
     amount sent.
   - A transaction found at Stripe is reused only if its amount and currency match; otherwise
     the tenant fails with `amount_mismatch`.
   - `writeSchedule` clears `computed_at` of every month not yet applied.
   - Tests in `races.test.ts`: waive during apply, compute during apply, and two applies in
     `Promise.all` give one transaction.
8. **Recompute and catch-up. Done.**
   - From day 2 the run recomputes on every call until `applied_at` is set. On day 5 it
     recomputes right before applying, so a tenant that failed on day 2 is credited then.
   - `pendingCreditMonths(now)`: the up to three last complete months not yet applied, oldest
     first. The run takes the oldest that is not skipped.
   - Both are in `run.test.ts`.
9. **The uptime source throws. Done.** The run falls back to the stored row. Without one it
   raises `uptime_failed`, which the run reports as a skip. Tested.
10. **Fee rules. Done.**
    - When `total_excluding_tax` is null, the fee is `total` minus the tax. If neither is
      known, the tenant fails with `fee_unknown`.
    - Lines covering more than 31 days: I judged proration unsound under the spec's rule
      ("invoices created in the month"). A yearly invoice would credit only the month it was
      issued in, and its other months would get nothing.
    - So such a tenant fails with `period_over_month`. The product sells only a monthly price
      (`docs/HUMAN_TODO.md` 5.3). A `- T11CS03:` DECISIONS line and a test record it, and
      T11CS08 adds to item 12.3 that only monthly prices are credited.
11. **Expected results. Done.** The brief holds the band table (99.9 → 0 none, 99.8999 → 10,
    99.0 → 10, 98.99 → 25, 95.0 → 25, 94.99 and 0 → 50) and the rounding cases (1999 at 25 %
    → 499; 1 at 10 % → 0 none; JPY 10000 at 25 % → 2500; the 100 % cap).
12. **Where customers come from. Done.**
    - `CreditsDeps.customers` (default `tenantCustomers()`) is threaded through compute, the
      run and the CLI, so tests do not walk the shared database's customers.
    - Closed tenants are included; deleted ones have no organization and so no row.
    - `tenantCustomers()` lives in `packages/server-admin/src/auth/customers.ts`.
    - `@erp/server` exports only `stripeClient`, `createStripeClient`, `customerOfTenant` and
      the `StripeClient` type.
13. **Audit of the automatic path. Done.** The run and the CLI write `platform.staff_audit`
    rows: action `credits.compute` or `credits.apply`, the staff id or null, and
    `detail.source` set to `auto` or `cli`. `--apply` needs `--staff <id>`, which is stored in
    `applied_by`. `staffAudit` is widened to accept a null staff id.
14. **The credit's text comes from a catalog. Done.**
    - The key is `serviceCredit.description` in `packages/server/src/emails/locales/en.json`,
      read by `serviceCreditText(month, lang = 'en')` in
      `packages/server/src/emails/service-credit.tsx` and exported from `@erp/server/emails`.
      English is the platform's default language. Tested.
    - It is the server's catalog, not `@erp/i18n`, because neither `server` nor `server-admin`
      may import `i18n` (ARCHITECTURE section 2).
    - The file is `.tsx` because `check:literal-text` counts an email key as used only from
      `.tsx` files in that folder.
15. **Better Stack time zone. Done.** The brief sends the month as UTC bounds where the API
    allows; otherwise a Deviations line. The HUMAN_TODO line of T11CS08 asks the owner to
    confirm the field names and the time zone.
16. **CLI pattern and HUMAN_TODO. Done.**
    - The CLI follows `tools/seed/index.mjs` lines 79 to 84: `commandEnv(target)`, then
      `Object.assign(process.env, localDbEnv(target))`, then `APP_ENV ??= 'development'`.
      Without `--target` it uses the process environment.
    - `docs/HUMAN_TODO.md` is protected in steps 01 to 06 (07 only reads it). Builders list
      skipped live checks under "Skipped", and T11CS08 writes the owner's lines.
17. **Months and rows. Done.** `CreditMonth.tenants` is a row count; rows come only from
    `credits.month`, paged.

### Permissions step

18. **List tests and shared-database safety. Done.**
    - `contract.test.ts` gains the group `credits` and support's `credits.read`.
    - `no-record-data.test.ts` uses inputs pinned so that no credits write succeeds there:
      `setUptime` 101, `setSchedule` with `[]`, `compute` answers `no_uptime`, `apply`
      answers `not_computed`, `hold` and `waive` answer `NOT_FOUND`.
    - Owner writes in `permissions.test.ts` run inside `creditsLock`, and `setSchedule` writes
      the default bands back.
19. **The K2 check was replaced. Done.**
    - The check of T11CS04 is now `pnpm test packages/server-admin/test/credits/permissions.test.ts packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server/test/isolation/staff.test.ts`.
    - Q11.37 and the KPIs now read: the staff rows are proved by those tests (KPI `K2S`), and
      K2 (the tenant matrix) is unchanged.
    - The acceptance report has a separate line `K2 (staff rows, T11C):`.
    - The K4 target is "K4 still passes with 1105 in the tree".

### Documents step

20. **Threat model. Done.** T11CS08 adds rows to `docs/THREAT_MODEL.md` (added lines only):
    - Actors: owner with `credits.manage`, support read-only.
    - Boundaries: balance transactions (key, look-up, ids and amounts only), the Better Stack
      token, and the automatic credit path, each proved by a test under
      `packages/server-admin/test/credits/`.
    - Checks: `node tools/checks/findings.mjs --schema` and a grep in `plan.json`.

## Deviations from the spec recorded

- **Eight steps, not six.** The spec's T11CS02 and T11CS03 were each split (findings 2 and 3).
  The integration, acceptance and documents steps are now T11CS06, T11CS07 and T11CS08.
- **`max_attempts` is 2 and not 4** (finding 1).
- **The page's components are in `apps/admin/src/routes/credits/`, not `packages/blocks-staff`.**
  That package may import only `@erp/blocks` (`.dependency-cruiser.cjs`, line 88), so it cannot
  use `@erp/ui` or the catalog. T11CS05 writes the DECISIONS line.
- **"The K2 staff matrix" does not exist in the code.** `pnpm kpi:k2` measures the tenant
  matrix only. The staff rows are proved by the tests of finding 19, and `tools/kpi/k2.mjs` is
  unchanged.
- **Additions to the design's procedure table.** `compute` and `apply` take `after` and answer
  `done` and `next`, and `compute` also answers `failed` (findings 6 and 17). T11CS04 writes the
  DECISIONS line.
- **"One capped tenant" cannot differ per tenant.** A band's percentage is at most 100, so
  `floor(fee × pct / 100)` never exceeds the fee. The cap is proved with a 100 % band (finding 5).

## Answers to the validator warnings

- **"No step of kind harden."** The security pass is covered by the independent Fable review of
  the permission step (T11CS04). The opus reviews of the money steps (T11CS02, T11CS03,
  T11CS06) cover the credit paths, and the threat-model rows of T11CS08 record the boundaries
  with their proofs.
- **"The last step should be kind accept."** The documents step follows acceptance because it
  reads its readings, and `pnpm verify` runs after it.
- **"T11CS03: brief is over 140 lines."** Compute, apply and the run share one lock, one paging
  scheme and one set of row states. Splitting them would make each side guess the invariants the
  other relies on (PLANNING.md section 5, "do not split when"). The brief is long because it
  writes those invariants down; the stand-in, the CLI shell, the procedures and the page are
  already separate steps.
