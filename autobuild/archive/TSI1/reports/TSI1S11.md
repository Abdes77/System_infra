STATUS: DONE

# TSI1S11: Isolation, by somebody who did not build it

16 attack cases in `packages/server/test/isolation/automations.test.ts`. Fifteen found nothing. One succeeded (attack 7) and is repaired.
No hole was found in code that is already in `main`.

Repaired: `packages/server/src/automations/with-version.ts`, `packages/server/src/automations/memory.ts`, both found by attack 7

- **The attack.** An automation that throws `new VersionFailure(<text>)` got that text, unchecked, into the audit entry `automations.unit.failed` (`detail.code`)
  and into the message of the error. The case failed with `"code": "The zqalpha crew repairs roofs"`, a sentence of the page.
- **Reach.** Only the tenant's own text in its own audit log, never another tenant's. Nothing in the product throws `VersionFailure` yet; it is the interface the next automations use.
- **The repair.** The constructor lets through only what has the form of a code (`safeCode`: letters, digits, `_ . -`, at most 64), else `error`. `logFault` had this
  check already; both now share it.
- **What it does not do.** It checks the form, not the meaning: a single word or an id handed in as the code would still pass, as in `logFault`.

## Done when

1. **The three test files pass, with a case for each attack.** `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/isolation/automations.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/tables.test.ts`:
   `516 tests passed in 3 files`, `tsi1 tests ok`. Two small edits to the new test file came after that run; it was run again alone (16 passed) and all three files are in the full run below.

   | Attack | Cases | What they show |
   | --- | --- | --- |
   | 1 | 4 | 35 statements on the five tables all end in 42501; B's ids of other kinds, closed and deleted tenants; versions never in use |
   | 2 | 4 | the unit of B's page; `noteRun`; `noteQuiet`; job events of A that name B's or C's source or page |
   | 3 | 2 | same key, unit and number in A, B and C; a `results` that answers with units of B and C |
   | 4 | 1 | the totals; under `split` it asserts that B lies in database `b` |
   | 5 | 3 | A's state, also with the platform away; a switch set by staff; a deleted tenant |
   | 6 | 1 | owner, member and support session on the client API and the staff API (cookie and bearer), an API key on `/api/v1`, all nine procedures |
   | 7 | 1 | log lines, audit entries, outbox, platform events and staff audit |

2. **Split.** `node autobuild/steps/tsi1-checks.mjs split packages/server/test/isolation/automations.test.ts`: `16 tests passed in 1 files`, `tsi1 split ok`.
3. **The line `Repaired:`** is above.
4. **The first case of attacks 2, 3 and 5 fails without its guard.** Each guard was taken out, the case run, and everything put back; afterwards the files were identical (`cmp`), row-level security was on and forced, and the function had the same md5.

   | Case | Taken out | Result |
   | --- | --- | --- |
   | Attack 2, first | the tenant filter in `readSource` (`automation-run.ts`) | still passes: row-level security holds alone |
   | Attack 2, first | the same, and row-level security of the three tables | fails: A's figure is `raw: 3, value: 1.5`, not `null` |
   | Attack 2, `noteRun` (extra) | the comparison of tenants in `noteRun` | fails: `promise resolved "undefined" instead of rejecting` |
   | Attack 3, first | the tenant filters of `DUE` and `WRITE` (`results-job.ts`) | still passes: row-level security holds alone |
   | Attack 3, first | the same, and row-level security of `automation_units` | fails: A's job is handed `only-b`, `only-c`, `u1`, `u1` |
   | Attack 5, first | `w.tenant_id = p_tenant` in `automation_state` | fails: A's state says `base: true` |

   So attacks 2 and 3 have two guards each, and their cases go red only when both are gone.
5. **`pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate`**: not run; they are marked (gate).
6. **Typecheck, lint, check.** `node autobuild/steps/tsi1-checks.mjs static`: exit 0 for all three (59 s, 11 s, 145 s). Then the full run on the final code, 78,889 tests passed and none failed:

Verify: exit 0 in 2260 s

The first full run was red (exit 1 in 2338 s) through one test, caused by this step: `packages/server/test/support/staff-member.test.ts` wants `afterAll(removeSupportStaff)` on a line of its own in every file that makes support staff.
The new test file was corrected and the whole run repeated.

## For the reviewer: judged, not changed

- `automation_content` answers the texts of any version by number, also of one that was refused or never in use. It gives format, content and hash, not the author, state or number of versions. The texts belong
  to the platform, not to a tenant, and the contract (B) says "one row or none", so it is pinned by a test and not narrowed. If a later track puts anything of a tenant into a version, this has to be judged again.
- `noteQuiet` called with a transaction of B writes B's own row: it takes the tenant from the transaction and has no other. It accepts only the reasons the definition names.
- The functions trust the tenant id they are given (`docs/contracts/tenancy.md`, section 3), so whoever runs SQL as `erp_client` can read B's two switches and set B's totals. That is the accepted row CF-8.
- Not attacked: the portal app. Attack 6 names the client app and `/api/v1`.

Deviations:
- `packages/server/test/isolation-jobs/automations.ts` and `isolation-inputs/**` are unchanged. Their entries already name B and C, and the new cases cover what they leave to a stand-in (real totals, a hostile `results`).
- The cases of `knowledge.extract` use a stand-in for the platform, because its key is shared by all tests (TSI1-common). The other cases use the real functions with made-up keys.

Skipped: none. No live check belongs to this step.

Rule 14: no search; isolation is platform-specific code. No dependency added.

For the documents:
- The code of a `VersionFailure` must have the form of a code; anything else is recorded as `error`.
