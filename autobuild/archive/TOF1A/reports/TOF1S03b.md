STATUS: DONE

Built ahead in a worktree on the same base (31 December 2026), applied here unchanged and read against
the brief. Every result below is of this tree (1 January 2027, from 00:56 UTC), except where it says
"before the change": those runs were made in the worktree.

Left to the gate, not run by me:
- `node autobuild/steps/tof1-gate.mjs 1/6` to `6/6`
- `pnpm test apps/`

GitHub's whole run and the independent review come after this step.

Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S03b
Deploy: code only, no migration, no new variable, nothing to run by hand.

## What holds now

- `seatsInForce(tenantId)` in `packages/server/src/billing/index.ts` is the one number of users for
  inviting and joining: a running trial's own where its offer names one, else plan, overrides and bought
  seats. `members.invite` and the default of `seatLimit` ask it, read now. `members.list` shows the
  number of the request path, as before.
- Joining is whole. When the tenant's side answers with an error after the membership was written, the
  membership ends and the invitation opens again in one transaction of the sign-in store. The error
  stays the answer (500); the same invitation can be accepted again.

## Done when

**First, before any change of code** (31 December, 23:12 UTC): `pnpm test packages/server/test/auth/seats-in-force.test.ts`
gave 15 failed, 12 passed (27). The named test:

```
FAIL packages/server/test/auth/seats-in-force.test.ts > the number of users in a running trial > a trial with more users than its plan: the invited person joins
AssertionError: expected { status: 403, …(1) } to deeply equal { status: 200, code: undefined }
-   "code": undefined,
-   "status": 200,
+   "code": "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED",
+   "status": 403,
```

It passes after the change. The file has 28 tests now, all passing on this tree.

| Item | Test in `seats-in-force.test.ts` | Before the change |
| --- | --- | --- |
| trial with more users than the plan | "a trial with more users than its plan", "more users than the plan" | red |
| trial with a card, fewer seats bought | "a card and fewer seats bought" | red |
| trial with fewer users than the plan | "fewer users than the plan" | red |
| offer that says no number | "an offer that says no number" | green |
| bought seats below, at, above the plan's number; plan without a number; override; no trial | "the number of users without a running trial" (8 tests) | green |
| end of the trial, without and with a card; members stay | "the end of a trial" (2 tests, one app, so its 30-second copy is there) | red |
| several people at one moment | "people who join at one moment" (3 tests) | red in a trial (2), green without (1) |
| no free place, then a free one; no member row, no audit entry | "no free place" (2 tests) | red in a trial, green without |
| tenant answers with an error once: at either record, at the roles, at the directory's map | "the tenant does not answer once at ..." (4), "an invitation without roles" | red (5) |
| the inviter's cover is asked at the second try | "the second try asks again ..." | red |
| removed meanwhile stays removed | "someone removed meanwhile stays removed" | green |

One test was written after the code: "the tenant does not answer at the record of the end either". It
covers a branch of the undoing, so it has no red run.

**Decided on purpose, unchanged:** existing tests, green before the change (7 files, 106 tests) and
after it: `members-delegation.test.ts` ("lost while the invitation is being accepted", "an invitation
accepted while its member is removed", "roles somebody gave a new member ... stay") and
`scim/mapping.test.ts` ("someone an administrator removed gets nothing, until they are a member again").

| Command, on this tree, each a run of its own | Result |
| --- | --- |
| `pnpm test` with the six folders of the brief (`auth`, `procedures`, `billing`, `signup`, `sso`, `scim`) | exit 0: 218 files, 3,662 tests passed |
| `pnpm test packages/server/test/isolation/` | exit 0: 91 files, 4,916 tests passed |
| `pnpm test packages/server/test/network/` | exit 0: 6 files, 164 tests passed |
| `pnpm test` with `request-path/service-unavailable*`, `contract/auth*`, `security/F-04*`, `billing-stage/`, `background/invitation-email` | exit 0: 13 files, 203 tests passed |
| `node tools/checks/frozen.mjs` | exit 0: `frozen ok: 54 frozen files match the manifest` |
| `node tools/verify.mjs --only typecheck`, `--only lint` | each exit 0 |
| `node tools/verify.mjs --only check` | exit 0, with this report in place (only this line was filled in after it) |

No existing test was changed.

## For the reviewer

- **Audit log of an undone joining:** `invitation.accept` and `member.add` are recorded before the roles
  are given, and existing tests rely on that order. So a first try that fails at the roles leaves
  `invitation.accept`, `member.add`, `member.remove`; the second adds `invitation.accept`, `member.add`.
  If the tenant does not take the `member.remove` either, that is logged (`[auth] joining undone, the
  tenant not told`) and the entry is missing; the person is still no member.
- **Not covered:** see the next line.
- A cut-off join can need a second invitation (as before this step; given to the keeper).
- An error that lasts in the tenant keeps the person out until it is gone.

Deviations: none from the brief.

Use of existing code (rule 14): nothing generic was written, so nothing was searched.

NOT FROM BLOCKS: none, no screen.

Skipped: no live check belongs to this step.

## Closing block

- `seatsInForce(tenantId: string): Promise<number | null>` (`packages/server/src/billing/index.ts`): null
  for no number and for no such tenant. It calls `applyTrial` through `allowanceIn`, so a change there
  (an offer without an end) reaches inviting and joining alike.
- `packages/server/src/auth/instance.ts`: `giveInvited` (what the invitation gives), `undoJoining`,
  `clearLeft`; `deps.seatLimit` keeps its shape, and an instance made with its own keeps it for joining.
- `docs/DECISIONS.md`: two lines "change of sign-in", for the review of this step and that of TOF1S05.
- No migration, no feature key, no setting, no text of the catalog.
