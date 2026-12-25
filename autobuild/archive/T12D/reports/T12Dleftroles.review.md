# T12D, role writes beside a removal (d07c2000a) · independent review

**Approved for shipping as it is now, after the repairs below.** As committed it was not right: looking again after each write leaves orders
of three operations open, and leaves roles behind when the look fails. I replaced those looks with one rule decided under the lock, instead
of adding one more look. I had not seen the work before. `pnpm verify` and the browser suite were not run, as ordered.
**Builder help (`tags_removed`): approved, no changes needed.**

## The rule now (`packages/server/src/auth/left-roles.ts`)

1. A role is written only to somebody the sign-in store shows as a member while the role lock is held. The roles of an accepted invitation, and
   roles given back, are written only while the very membership they belong to (the library's member id) still exists.
2. After the membership is gone, a removal always waits for the lock and then takes what is left. It finds every write that still saw the
   member; every later write is refused by 1.
3. The same clearing runs before an invitation is accepted, so a new membership starts with no roles from an earlier one.

No larger design is needed for this rule. Only the rare order already named in the threat model needs one (see "Left open").

## Steps of each operation

"Lock" is the per-tenant lock of role assignments. "Store" is the sign-in store, read without a session unless noted.

| Operation | Steps |
| --- | --- |
| setRoles | finds the member (caller's session); reads configuration and member list; **lock**: published version, store: member?, roles of target and actor, judged, written |
| remove, success | finds the member; the same locked step with no roles; the library deletes the member; **lock**: roles left and no member: cleared; units and groups |
| remove, refused | as above up to the library; **lock**: holds nothing and same membership: given back |
| invitation made | reads the actor's roles and judges them; the library writes it, only for somebody who is no member; no lock |
| invitation accepted | **lock**: roles left and no member: cleared; the library writes the member; audit rows; **lock**: same membership and no roles yet: written |
| publish | reads the members; **lock**: holders of `manageMembers` counted; written. Touches no membership and no user's roles |

## Orders checked

An exhaustive model of the two stores ran every interleaving of every pair and every three of the six operations below, from three starting
states, plus three sets of three or four: 234 sets. The model is a scratch script and is not kept, because it proves the rule and not the
code. Tests in the repository cover the code. S = setRoles, S0 = setRoles to none, R = remove, Rx = remove refused, I = acceptance with
roles, I0 = acceptance without roles.

| Orders | As committed | Now |
| --- | --- | --- |
| all pairs, person a member at the start | right | right |
| any of them with I or I0, roles left from an earlier removal | I0 hands the old roles back | right |
| S, R, I0 (role given during the removal, then joined again) | the role stays with the new membership | right |
| R, Rx, I0 (joined again before roles are given back) | the old roles come back | right |
| R, I, I or I0 (first acceptance still under way) | roles of the first invitation replace or add to the second | right |
| all other threes | right | right |
| non-member with roles at the end; deadlock | none | none |

Publish was checked by reading, with the existing tests: it takes the same lock, and a role write whose configuration was replaced starts again.
The model assumes one open invitation per person, as the library enforces. Its check is not atomic, so two admins inviting the same address in the
same moment can make two. With two open, an acceptance that overlaps a removal can still start with roles given to the membership just ended.
That needs four or more overlapping requests; I left it.

## Problems found

1. **High, fixed. An old invitation's roles reached a later membership.** Somebody accepted an invitation as admin, was removed before its roles were
   written, and was invited again without roles: they ended as admin. The look afterwards saw a member and left it.
2. **Medium, fixed. A refused removal gave roles to a later membership.** Same cause.
3. **Medium, fixed. A failing sign-in store left roles behind.** `setRoles` committed first and asked afterwards. When that question failed, somebody
   already removed kept the new roles, `admin` in the test. Now the write is rolled back.
4. **Medium, fixed. Roles left behind came back with an invitation that names none.** They stayed until somebody asked for the removal again.
5. **Low, fixed. An acceptance overwrote roles an admin gave the new member in between.** That overwrite was not judged by `last_admin` either.

## The questions asked

- **The claim about the lock:** true for every caller. The holder waits for a connection of the sign-in store's own pool. The library's
  transactions that I found contain no role write, and the acceptance hooks run outside them. Each role write now makes this read, not only the clearing.
- **Store slow or down:** it fails closed. The write is rolled back and the lock freed at the limit of a tenant transaction (5 s); a test proves it with a
  store that never answers. Other role writes of that tenant wait that long at most per holder. A removal whose last step fails can leave only a
  role given during the removal, and that is cleared at the next removal or acceptance.
- **Using the clean-up to take or give a right:** no way found. It takes only from non-members, and the give-back returns only what the same call took.
- **Audit:** `roles.assign` by the person who acted; before an acceptance, by the person who accepts. Nothing is written when there is nothing to take.
- **Acceptance when already a member:** the database allows one membership per person, so the library refuses it and their roles stay. `tenancy.md` says
  nothing about roles held before.
- **Acceptance without an adapter:** it cannot happen once the instance is built. It would now be refused instead of writing roles unchecked.
- **Builder help:** a changed field that loses a tag is found, also for a template's field; order does not matter. The message names only tags of a
  field the caller may edit. A field removed and made again without tags is not reported; the publish check still judges it.

## Left open (threat model)

- A role given while the library removes that person is taken unjudged. In that window the workspace can end without an admin, as already named there.
- Roles taken from somebody on purpose in that window come back when the library refuses the removal. New wording: so do roles that a second refused removal took.

## Changed

- `packages/server/src/auth/left-roles.ts`, `instance.ts`, `index.ts`; `packages/server/src/procedures/members.ts`
- `packages/server/test/procedures/members-delegation.test.ts`: six new cases. Five fail on the committed code, one for each problem. The sixth is the
  store that hangs. The existing case "an invitation accepted while its member is removed" keeps its assertions, but its
  setup now lets the new first step pass the lock.
- `docs/THREAT_MODEL.md`; one line in `docs/DECISIONS.md`

Frozen contract files changed: none.

## Commands

- Vitest: 105 files, 14,837 tests passed (members, invitations, sign-in, workspace, AI, publish, permissions, isolation of jobs and cross-cutting).
  `members-delegation.test.ts` three more times: 31 of 31 each time.
- Undoing single rules in the code (six variants, over two rounds of the tests) made a test fail each time.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`, `node tools/checks/frozen.mjs --reviewed`: exit 0. After them only a comment in `members.ts` changed;
  typecheck, the members tests and the builder help tests were run again and passed.

No third-party file was copied and no dependency was added.
