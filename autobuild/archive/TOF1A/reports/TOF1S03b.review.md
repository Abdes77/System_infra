No changes needed.

The step was read against its brief, without the later plan and the saved draft under
`autobuild/handoff/TOF1/`, which are no part of it. No file of the step and no frozen contract file was
changed by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

**One number**
- `seatsInForce` reads `tenant_runtime`, then `tenantLimits` and `billing_state`, and puts them together
  with `allowanceIn`, in the order of `runtimeReaderWith`. It answers null for no number and for no such
  tenant. `applyTrial`, `limitsWithSeats` and `tenantLimits` are unchanged.
- `members.invite` uses it for its first look and for the rule written with the invitation. The default
  of `seatLimit` uses it for every way in: an invitation, single sign-on, the directory.
  `members.list` shows the number of the request path, as the brief says.
- The number is read before the transaction that holds the lock. `limitMembers`, `holdSeats` and what is
  counted under the lock are unchanged (`auth/seats.ts` has a changed comment only).
- A trial that ends without a payment: the workspace is read-only, and inviting and accepting are both
  refused before any number is asked (`billing-stage/matrix.test.ts`). The two endings of
  `seats-in-force.test.ts` are those after which people can be invited.

**Joining is whole**
- Against the library's `acceptInvitation`: a refusal when the membership is written leaves the
  invitation open by the library's own means; `undoJoining` covers what comes after the membership.
- The membership goes by its own id and the invitation opens only from `accepted`, in one transaction. A
  membership somebody else ended is left alone. An invitation counts for the place the membership held,
  so the number in use does not move.
- Roles, units and groups given before the error are taken back under the lock of role assignments, and
  only while the person is no member; the same clearing runs before the next acceptance.
- `giveInvited` and `clearLeft` hold the code that was in the hooks before, with the same questions: the
  inviter's cover, a member removed meanwhile, roles given meanwhile, a directory that decides.
- The audit rows keep clause 7.3 of `docs/contracts/tenancy.md`; the undone first try adds
  `member.remove`.

**Tests**
- Each "Done when" item has its test, with real inviting, accepting and counting in the database. The
  stand-ins make the tenant's side fail once and otherwise call the real functions; the one for the
  roles makes the write and lets its transaction roll back. No existing test was changed.

## Commands run on this tree

| Command | Result |
| --- | --- |
| `pnpm test` with `auth/seats-in-force`, `procedures/members-seats-race`, `procedures/members-delegation` | 3 files, 69 tests passed |
| `pnpm test` with the folders `auth`, `scim`, `sso`, `billing-stage` and `procedures/members*` of `packages/server/test` | 81 files, 1,255 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | each exit 0 |
| `node tools/checks/frozen.mjs` | `frozen ok: 54 frozen files match the manifest` |

Not run here: the whole `pnpm verify` (board order 1263) and the long tests, which are the gate's. The
whole run is GitHub's, as the step's report says.
