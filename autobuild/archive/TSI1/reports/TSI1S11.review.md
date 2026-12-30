# TSI1S11 review

Two problems found in this track's own code or tests, both repaired. No hole found in code that is already in `main`. No frozen contract file changed. Nothing was copied from elsewhere (no new `THIRD_PARTY.md` row is due).

I did not see the work. I read the brief, the common rules, the contract, the whole diff, `packages/server/src/automations/**`, `knowledge/automation-run.ts`, `knowledge/extract.ts`, the staff's reads and procedures, `queue-results.ts`, and migrations 4401 and 4402.

## Found and changed

1. **The repair of attack 7 closed the attack, not the hole (low; the tenant's own audit log).** `VersionFailure` refused a sentence, but an id of another tenant or the name of a website still had the form of a code and went into the audit entry and the message. And only the constructor checked: a `code` set on the error afterwards went into the audit entry as it was.
   - `packages/server/src/automations/memory.ts`: a code has letters, digits and `_` only, no `-` or `.`. `logFault` shares the form, so its log lines are narrower too.
   - `packages/server/src/automations/with-version.ts`: the code is checked again where the audit entry is written.
   - What stays: a single word or a bare number still passes. The form cannot tell what it means. Nothing in the product throws `VersionFailure` yet.
   - New case: `TSI1 attack 7: neither an id, nor an address, nor a text passes as the code of a failure`.
2. **Two attacks were missing (no hole behind them).**
   - `TSI1 attack 6: a portal user of A ...`: the report said that the portal was not attacked. All nine procedures, on the portal and in the client app (404) and on the staff API with the portal's token as cookie and as bearer (401).
   - `TSI1 attack 5: runs of A, B and C at once in one process ...`: 24 runs whose answers come in another order than asked, then the same from memory with the platform away. The existing cases ran one tenant after the other.

Product code changed by the step and this review together: `packages/server/src/automations/memory.ts`, `packages/server/src/automations/with-version.ts` (attack 7).

## The new cases fail without their guards

Each was taken out, the file run, and put back (compared with `cmp`).

| Taken out | Result |
| --- | --- |
| the tenant in the name of a remembered state (`stateName`) | the new case of attack 5 and the first one fail |
| the check where the audit entry is written | the new case of attack 7 fails |
| the narrower form of a code | the new case of attack 7 fails |

For the portal case I took out no guard. Its control is `portal.me`, which answers 200 with the same session.

## Judged, not changed

- `automation_content` tells the text of any version by number: the platform's own text, and the contract says so. It must be judged again if a version ever holds something of a tenant.
- The cases of attacks 2 and 3 go red only when the tenant filter and row-level security are both gone. The report says this plainly. I did not repeat those trials.
- `lifecycle.sweep` on the units of A, B and C is already in `isolation-jobs/lifecycle.ts`.
- `isolation-jobs/automations.ts` names B and C and compares the totals sent, so leaving it unchanged is right.

## Checks after the changes

- `tsi1-checks.mjs tests` on the three files of "Done when": 519 passed, exit 0 (19 in `automations.test.ts`)
- `tsi1-checks.mjs split packages/server/test/isolation/automations.test.ts`: 19 passed
- `tsi1-checks.mjs tests packages/server/test/automations`: 186 passed in 8 files
- `tsi1-checks.mjs static`: typecheck, lint and check exit 0
- Not run: the full `pnpm verify` and the two KPI gates, as TSI1-common.md asks of reviewers. The builder's full run was on the code before these changes.
