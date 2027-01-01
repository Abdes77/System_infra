# TOF1S03b · One number of users for inviting and joining

Depends on: TOF1S03. Added by the chain session to Q42.106 of `autobuild/SPEC.md`: the users a running trial gives are users the company can really have.

## Outcome

A company in a running trial gets the number of users its trial promises: whoever it could invite can also join. Invitation and acceptance ask one function for the number of users in force. Paying companies, and companies without a trial, notice nothing.

Joining is whole: a person who cannot join for want of a free place finds the invitation still open and is no member; a person who joins has the roles of the invitation.

## Where it stands today

- `members.invite` takes the number from the request path, where a running trial's own number wins (`runtimeReader`, `allowanceIn`, `applyTrial` in `packages/server/src/middleware/allowance.ts:67`).
- Joining takes it from `seatLimit` in `packages/server/src/auth/instance.ts:496-502`: plan, overrides and bought seats (`tenantLimits`), without the running trial. When the trial's number is higher, the row is refused in `limitMembers` (`packages/server/src/auth/seats.ts`), although the invitation was sent.
- The seeded plan `standard` holds no `seats`, so the start values alone do not meet this. A plan to which staff give a number, or a trial with a card and few seats bought, does.

## How this step is worked

- **A refusal by a permission check ends that action.** Not by another tool, not in another form; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address. Comments, test names, the report and commit messages say what a customer gains and what the function does, never how a limit could be passed.
- **No offer is special:** the function reads whatever trial is running. No name and no number of the first offers in code; tests set their own.
- **Only the stand-in**, never Stripe; nothing is bought; no key is asked for.
- **Detached and patient:** long commands run in the background with output in `.tmp/`; no looking every few minutes. **No whole `pnpm verify` here**, by the builder or the reviewer. After the build the gate runs all tests of `packages/server`, `packages/server-admin`, `packages/api-contract` and `packages/db` in six parts (`autobuild/steps/tof1-gate.mjs`; its header says what runs after a review), so you do not run them all. Your own runs are `pnpm test packages/server/test/auth/ packages/server/test/procedures/ packages/server/test/billing/ packages/server/test/signup/ packages/server/test/sso/ packages/server/test/scim/`.
- **The whole run of the first three steps is GitHub's.** After this step's review the track session starts one run on the draft pull request over TOF1S01a, TOF1S03 and TOF1S03b. A green run there counts as the whole verify (board order 1031), so nobody repeats it here. You start nothing at GitHub; you write the line `Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S03b`.
- **They/them** for people. The checks in `autobuild/plan.json` and what they call stay as they are; no test is weakened.

## Read

- `packages/server/src/auth/instance.ts:485-505, 795-806, 895-1010` (what runs before and after an acceptance); `packages/server/src/auth/seats.ts` (whole; its header says why the number is read before the lock); `packages/server/src/auth/types.ts:48-58`
- `packages/server/src/billing/index.ts:95-166` (`limitsWithSeats`, `tenantLimits`); `packages/server/src/middleware/allowance.ts:44-116`; `packages/server/src/middleware/{runtime,tenant-state}.ts`
- `packages/server/src/procedures/members.ts:150-160, 310-400`; `packages/server/src/sso/membership.ts:78-112`; `packages/server/src/scim/provision.ts:40-83`
- `packages/server/test/procedures/members-seats-race.test.ts` (how to invite, accept and count); `packages/server/test/signup/start-values.test.ts` (a workspace in a trial, from S03)

## Owns

- `packages/server/src/billing/index.ts` (the function), `auth/instance.ts` (the default of `seatLimit`, and what runs around the acceptance of an invitation as far as "Joining is whole" needs it), `procedures/members.ts` (where `members.invite` takes its number), the comments of `auth/types.ts` and `auth/seats.ts` where they describe the number
- `packages/server/test/auth/seats-in-force.test.ts` (new); lines at the end of `docs/DECISIONS.md`

## Do not change

- `limitMembers`, `holdSeats`, the lock and what is counted under it; `applyTrial`, `limitsWithSeats`, `tenantLimits`; `billing_state` and every migration; the shape of `deps.seatLimit`; which people may invite

## Interfaces

- `seatsInForce(tenantId): Promise<number | null>` in `billing/index.ts`, null when there is no number: `tenant_runtime`, `tenantLimits` (plan, overrides, bought seats) and `billing_state`, put together by `allowanceIn` exactly as the request path does, read now and not from its 30-second copy. A tenant that does not exist: null, as today.
- The default of `seatLimit` asks it (null becomes infinity, as today). `members.invite` asks it too, for the look before and for the rule written with the invitation. `members.list` goes on showing the number of the request path.
- **The lock stays one:** both rows are written under `auth.seats:<tenant>` with the count taken there. The number itself is read just before, as today, because the holder of the lock must not wait for a second connection.
- Joining through single sign-on or the directory passes the same `membershipLimit` and so gets the same number; nothing is added there.
- An instance made with its own `seatLimit` (tests) keeps it for joining.
- **Sign-in change:** one `docs/DECISIONS.md` line: what changed, for whom, and that the review of this step and that of S05 cover it. No frozen clause names where the number comes from (`docs/contracts/tenancy.md` names only `seatLimit(tenantId)`). If `node tools/checks/frozen.mjs` disagrees, report `STATUS: BLOCKED` with the clause.

## Done when

- **first**, before any change of code: the test "a trial with more users than its plan: the invited person joins" is written and fails; its failing output stands in the report, and it passes after the change
- `seats-in-force.test.ts` also proves: a trial with a card and fewer seats bought than the trial gives; a trial with fewer users than the plan (its number holds for both); a trial whose offer says no number (the plan's holds)
- it proves that these are as before: a paid company with bought seats below, at and above the plan's number, a plan without a number, an override by staff, a company without a trial
- it proves that after the trial's end the plan's number holds, at once, for the next invitation and the next person who joins; nobody who is a member is removed
- several people who join at one moment never end above the number in force, in a trial too
- **joining is whole**, each with a test written before any change of code; the report says of each whether it was red or green then:
  - no free place at the acceptance: refused, no member row, the invitation still pending, no audit entry of a joining; when a place is free the same invitation works
  - the roles cannot be given once (the test makes the tenant's side answer with an error once): afterwards the joining is either wholly undone, with the invitation open, or a second try completes it with exactly the roles of the invitation; whether the inviter still covers them is asked then as today
  - what is decided on purpose today stays: roles that the inviter no longer covers, a member removed meanwhile, and a directory that decides the roles
  - if the second of these needs more than this step's files or a change of the library's own transaction, build the first alone and write the line `Not built: joining completed after a failed grant` with one neutral sentence; that is no reason for BLOCKED
- the report, comments, test names and the DECISIONS line state the behaviour that holds now, not what was missing before
- the existing tests of members, seats, sign-on and the directory pass unchanged
- every short command of this step in `autobuild/plan.json` exits 0; the gate runs the long ones
- the report `autobuild/reports/TOF1S03b.md` holds the lines `Whole run: GitHub's run on the draft pull request, ...` (as above), `Deploy: ...` (code only, no migration) and `## Closing block`

## Out of scope

- The numbers themselves (S03), the text a refused person reads, the staff page, what happens to members above the plan's number after a trial, and an offer without an end (second half; it changes `applyTrial`, which this function calls).
