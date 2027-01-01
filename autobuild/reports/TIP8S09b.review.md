# Review of TIP8S09b: The job that finishes an install, and the staff door

No fault in the behaviour of the code. One comment that would have misled a later step was corrected, and two missing tests were added.

## Found and changed

1. **Low: the description of `installLayers` was no longer true** (`packages/server/src/industry/install.ts`). It said that after `stale_base` the same command may be sent with a newer `expectedVersion`, without a limit. Since this step the job ends such a `planned` row after 60 seconds; from then on the same `commandId` answers a `ValidationError` with that code for good, and a new one is needed. The comment says so now. The behaviour is what the brief asks for and is unchanged. The page that installs (TIP4) has to know it.
2. **Low: `InstallOptions.signal`, new in this step, had no test.** New case in `packages/server/test/industry/finish.test.ts`: `kill: a run that is cut off gives the next person nothing, and the job ends it`. It passed without a change of code.
3. **Low: the staff door says that a command sent again after a stop gives the overrides that are missing, and no test held it.** New case in `packages/server-admin/test/layers/install.test.ts`: `override: after a stop behind the version the same command gives it`. It passed without a change of code.

## Read and found right

- **Rights.** A `written` row never goes through the door. Its asked sets are judged under the lock by what the acting person holds then; the admins' roles are the system's. The worker of the queue `interactive` runs as `client` and the admin worker takes only the queue `staff`, so the job cannot pass for the staff API and a staff command gives no asked role there. `plans.write` is the right that the contract gives `overrides.setFeature`.
- **The account.** The runner passes a closed workspace by before the handler; `records` runs in every other stage; the handler asks `accountOpen` for `planned` rows only. A `planned` repair is filtered out before anything else.
- **Races.** Each end is taken under the lock of the row from the state it was judged in, so a job beside a live call, or two jobs, leave one end. Both events are written in the transaction of what they belong to.
- **Overrides.** The look for an earlier one and the write are in one transaction under the lock of the company's row; a refusal after the version is named in the answer.
- **Scope.** No protected path and no frozen contract file changed. `packages/server/test/jobs/accounts.test.ts` is unchanged. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Known limits, not changed

- A call of staff that is still giving roles 60 seconds after it began can be overtaken by the job, which then names the sets not yet given as `forbidden`. Nobody gets too much; the answer says what is missing. Read from the code, not tried.
- A person who sends a command again with a newer `expectedVersion` in the very moment the job tries the old one can be answered `stale_base` and needs a new `commandId`. Read from the code, not tried.
- `platform.staff_audit` has no index for the question "did this command give this override". The builder wrote that down in `docs/DECISIONS.md`; it is asked once per override of a staff install.
- This step changes who gets which rights. Whether this review counts as the independent one `CLAUDE.md` asks for is for the chain session to decide.

## Commands run, after the changes

- `pnpm typecheck`, `pnpm lint`, `pnpm check`, side by side: exit 0 each.
- The four vitest folders of the gate, alone: 332 passed, 0 failed; `kill:` 19, `account:` 7, `staff:` 3, `override:` 5. The slowest case of the two files of this step: 0.91 s.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 4999 cases, tenant jobs 86 of 86.
- `node tools/checks/job-account.mjs`: exit 0.
- `pnpm verify`: not run, as the brief tells the reviewer. The builder's run ended with exit 0 before these changes, which are one comment and two tests.
