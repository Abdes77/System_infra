# Review of TS6DS10c

Reviewed on Opus 5.6, not Fable: sign-in is touched, so the orchestrator adds the line to `autobuild/FABLE_OWED.md` if the
brief's rule applies.

## Found and changed

1. **Low: a move that begins while an invitation is being accepted still gave a bare, unreported 500.** The question
   `assertTenantWritable` is asked before the library; a refusal met later in the library's two acceptance hooks was not noted,
   so the library answered with its own 500, also when nothing had been changed. Both hooks now run inside `noting`
   (`noted` in `packages/server/src/auth/instance.ts`): `TENANT_MOVING` when nothing changed, the app's reported 500 once
   something did. A lost connection in these hooks before any change is now a 503, by the rule `auth/unavailable.ts` has.
   Test: `packages/server/test/hosting/signin-moving.test.ts`, "a move that begins during an acceptance". Its first half was
   red before the repair (`expected 500 to be 503`).

No frozen contract file changed. No file was copied from elsewhere.

## Left as it is

- Low: a move that begins in the moment between the question and the library's change can still leave a member or an
  invitation changed without its audit row. For an acceptance this is now reported. For `members.invite`, `revokeInvitation`,
  leaving, single sign-on and the directory feed the answer is then `TENANT_MOVING` although the change was made, as before
  this step. Closing it needs a write across two databases; no step is named for it.
- Information: every try of a code on a tenant's host with `signin.policy` now costs a read of the tenant's database before
  the library's own rate limit counts it. The brief asks for this read, and a deployed password already had it.

## What was checked

- **Nothing new reaches the library.** The conditions of `methodOpen` that answer 404 are the same as before, for every
  route; the new reads can only end a request earlier, by throwing. The network gate still runs after them.
- **A refusal says nothing about an address.** It is decided from the host alone, before the body is read. The cases compare
  the whole body for a right code, wrong ones and an unknown address, and show that the library's handler is not called.
- **Nothing is spent.** The same code, password, backup code, SAML assertion, OpenID Connect answer and link code work once
  the tenant is active. The refused single sign-on sets no cookie, so its state stays in the browser.
- **The network list is still asked for every sign-in**: the gate, the session hook, `routes/sso.ts` and `routes/handoff.ts`
  are unchanged there. Reading ahead keeps the 30 seconds as the longest use of a list, and a change still makes it forgotten.
- **A failed read lets nobody in.** It throws in the router and in both session hooks; the hook after the insert deletes the
  session first.
- **Members.** All callers of `recordChange`, `addMembership`, `cancelInvitation` and `cancelInvitations` were followed:
  `members.remove` (also for somebody who is no member any more), `setRoles` and a removal by the directory write to the
  tenant first. `scim/mapping.ts` reaches no membership change.
- **`assertTenantWritable`** writes no audit row and no event, takes the write path of `hosting.enter`, and passes every
  other error on.
- **Reads that write.** `dataSources.rows` asks only when the rows are not in memory, before the call and its count;
  `ai.converse` asks after the replay of a stored answer and before the daily count.
- **The two changed tests** (`network/sessions.test.ts` "T12F session 9", `network/harden.test.ts` "T12F harden 12") are still
  exact, and their expected answers are the same.
- **Documents.** `docs/ARCHITECTURE.md` section 4 and the six lines of `docs/DECISIONS.md` match the code.

## What was run

- Before the change, the eleven folders of "Done when": `Test Files 223 passed (223)`,
  `Tests 3529 passed | 1 skipped (3530)`, exit 0. After it they ran as part of the full verify.
- After the change, `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3846 cases, 0 failed; ...)`.
- After the change, one full `pnpm verify`: `Test Files 2398 passed | 34 skipped (2432)`,
  `Tests 97638 passed | 63 skipped (97701)`.

Verify: exit 0
Verify time: 2001 s
