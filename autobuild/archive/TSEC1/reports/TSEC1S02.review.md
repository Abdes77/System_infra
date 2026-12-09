# TSEC1S02 review

One problem found and fixed, in `packages/server/test/isolation/definer-temp-types.test.ts`.
No frozen contract file changed in the step or in the review. Nothing was copied from outside
(the shadow types follow T14R's test, this repository's own code), so `THIRD_PARTY.md` needs no
row.

## Problem 1 (medium): a second definer function of an existing name stayed out, silently

The brief: "a function without an entry fails the main case by name, so a later definer
function cannot stay out". The calls were cached by `<schema>.<function>` alone, and the cache
was read before the entry was compared with the function's arguments. A later definer function
that shares its name with one already in the registry (an overload) therefore got the calls of
the first, was never called itself, and every case passed.

Shown on a scratch copy of the test database in the repaired state of check 5 (`TEMP` revoked,
every path ending with `pg_temp`), with one function added and granted to `erp_client`:

| added function | before the fix | after the fix |
| --- | --- | --- |
| `platform_api.zz_probe(text)`, no entry | main case and `calls every …` fail, by name | the same |
| `platform_api.usage_add(jsonb, text)`, definer | **all 6 cases pass** | both fail: `platform_api.usage_add(p_batch jsonb, p_note text): its entry gives (jsonb)` |
| `platform_api.usage_add(jsonb, text default null)`, definer | main case fails only because the error text differs with the shadows (`usage_add(jsonb)` against `usage_add(pg_catalog.jsonb)`); `calls every …` passes although no call reached the function | both fail: `platform_api.usage_add was not reached by erp_client in <db>: 42725 function platform_api.usage_add(jsonb) is not unique` |
| the same, not definer | as the row above | as the row above |

What changed:

- The calls are cached by name and argument types (`callsBySignature`), so each function of a
  name is compared with the entry on its own; a function that has no calls is remembered too,
  so it is reported once instead of once per role.
- After the baseline session, a valid call that ended with SQLSTATE 42883 or 42725 (the
  statement named no single function) is added to `missing`: the function was never run, and
  the same error with and without the shadows would prove nothing. Both the main case and
  `calls every definer function each role may execute` already fail on `missing`.

No test of its own was added for this: the property needs an extra definer function in the
database, which a test file cannot plant without changing the shared test database. The table
above is the proof; the scratch copy (`erp_tsec1_review`) was dropped afterwards.

## Checked and found right

- **No definer function is called before the shadows exist.** Each shadow session is a new
  `withTempObjects` connection (a new backend, so nothing is compiled yet) and runs `plant`,
  then `runControls`, then `runCalls`. `plant` and the controls name only `pg_temp` objects and
  `pg_catalog` types; the database has no event trigger. The baseline is a session of its own.
- **The controls.** Per shadow session, read from a dump of the run: the bare `date` cast ran
  the log as the caller (1) and as another role (0); the declaration `v date;` the same; in form
  (b) the literal `'[]'::jsonb` the same; the `DO` that runs the shadow and raises ended
  `P0001 k1 control` and was still counted; all 14 quoted names reached their shadow; the six
  bare keywords did not. 23 controls in form (a), 24 in form (b), none failed. The main case
  fails on a failed control and on "no shadow session ran".
- **A failed call is still counted.** `usage_add` calls that end `INVALID_BATCH` in the
  baseline carry counts in the shadow sessions; the counters are sequences, read after every
  call.
- **Every role and database.** Roles come from `pg_roles`, functions from `pg_proc` with
  `has_function_privilege`. `pnpm test`: one database `erp_test` (platform and tenant target are
  the same, visited once), `erp_admin` 269 calls over 22 functions, `erp_client` 226 over 20.
  `ERP_TEST_ENV=split`: `erp_test_platform` (admin 264, client 226), `erp_test_tenant` and
  `erp_test_tenant_b` (admin, `tenant_fn.purge_tenant`, 5 calls each; no shadow ran, no outcome
  changed). `erp_dispatch` may execute no definer function. A role that drops out (because it
  comes to own a definer function, or has no session) fails the counts 20 and 22 or is named in
  `unvisited`.
- **Red for the right reason.** The six functions whose body names a type without a schema are
  exactly the six with a signal today: `usage_add`, `domain_request`, `funnel_track`,
  `handoff_create` (a shadow ran as `erp_migrator` in both forms), `provision_tenant` (form (b):
  the declarations `v_region text`, `v_constraint text`), `tenant_runtime` (outcome changed).
  The other 15 platform functions name no type in their body, so there is nothing to shadow.
- **Green for the right reason.** Check 5 passes: with the paths ending in `pg_temp` no shadow
  runs and no outcome changes, while the controls still prove the shadows live in the session.
- The registry (`definers`, `DefinerInputs`, `definerInputs`) is as the brief says; `functions`
  still names client functions only. Every call is rolled back; `purge_tenant` gets ids that
  name no tenant.

## Noted, not changed

- **Low.** The valid calls of `provision_tenant` (`SIGNUP_NOT_PAID`) and `domain_request`
  (`RESERVED_HOSTNAME`) do not succeed with the registry's inputs, so the code after those
  checks is not run. The inputs are `platform-api.ts`, frozen for this step. The declarations
  are still reached (compiled at the first call), and a path that ends with `pg_temp` covers the
  whole function; the catalog test of TSEC1S03 guards the path.
- **Low.** Outcomes are compared by message. A message that prints a type through
  `format_type` reads `pg_catalog.jsonb` in a shadow session and `jsonb` in the baseline. No
  call of today ends that way (the errors are `P0001` and `23502`); a later function whose
  valid inputs end in such an error would show as "outcome changed".
- **Low.** The builder recorded its two choices (the owner's name in the message, `timestamp`
  as a sixth keyword) in its report, not in `docs/DECISIONS.md`, because "Done when" allows
  only the owned paths. Left as it is.

## Commands run after the last edit

The gate's five commands, written unchanged from `autobuild/plan.json`:

1. `pnpm typecheck && pnpm lint && pnpm check`: exit 0.
2. `pnpm test:collect …definer-temp-types.test.ts` and the `F-17` grep: exit 0.
3. The file alone with the gate's assertions: exit 0 (1 failed, the main case, naming
   `platform_api.usage_add` and `erp_migrator`; 5 passed).
4. `pnpm test:contract packages/server/test/isolation packages/db/test` with the gate's
   assertions: exit 0 (819 cases, the only failure is the main case; `with-temp-objects.test.ts`
   passed, 20 cases).
5. The scratch copy with `TEMP` revoked and the paths altered: exit 0 (6 passed).

Also `ERP_TEST_ENV=split pnpm test:contract …definer-temp-types.test.ts`: 1 failed (the main
case, naming `erp_test_platform`), 5 passed.

`pnpm verify` was not run: the brief says it is not this step's check, and it fails by design
while the hole is open (the plan's `skip_verify`).
