VERDICT: CHANGES NEEDED

# TS6DS14a, independent review, first half (application, jobs, deletion and archive beside a move)

Read only, on commit e07d10ebab (`git diff c38bb71875 e07d10ebab`, 12 commits). Nothing was run: no test, typecheck,
lint, kpi or database command. Every statement below comes from reading the code, the brief and the sign-in library's
built source (better-auth 1.7.29, organization routes); what a test would have to show is marked "to be proven".
The builder's report was read last and is treated as a claim.

One MUST, in the member changes. Everything else is SHOULD or a note.

## MUST

### M1. The library can change a member after the tenant's transaction is over, and the row is then lost for good

Place: `packages/server/src/auth/changes.ts:83-147` (`beginChange`), `:173-184` (`endChange`);
`packages/db/src/tenant-db.ts:84` (limit 5 s) and `:1011-1021` (`expire`).

`beginChange` opens the tenant's write transaction and parks its `apply` on a promise. That transaction keeps its
time limit (5 s, a timer in the process). When the limit passes while the library is still at work in the platform's
database (a queue for the seat lock `auth.seats:<tenant>`, a full sign-in pool, a slow statement, `getSession` in
`currentActor`), the timer rolls the transaction back: the shared hosting lock is gone and `ended` is rejected with
`TransactionTimeoutError`. Nothing tells the library. It goes on, commits its change, the hook pushes its rows, and
`endChange` then throws. For an invitation the `undo` puts it back. For a member there is none, so:

- `addMember` (single sign-on, the directory, provisioning): the person is a member, no `member.add` row and no
  event, the caller gets an error. The next try finds a member (`addMembership` answers `false`) and never writes
  the row.
- `acceptInvitation`: the invitation is accepted and the member made, neither `invitation.accept` nor `member.add`
  is written, and the part of `afterAcceptInvitation` behind `endChange` (`instance.ts:1044` on) never runs: the
  roles the invitation named are not given. The invitation cannot be accepted again.
- `removeMember`: the person is removed without `member.remove`.

The code before this step did not have this way: its `recordChange` ran in a short transaction of its own after the
library's change, so a slow platform cost no row and no role. It also is the reviewer's point "no call of the library
while its transaction is over": nothing checks that, and once the lock is released a move's window may open, which
is the gap the step set out to close. The report and HM-1 name only "the tenant's commit fails for another reason
(a lost connection)", not the time limit.

Repair, in `endChange` (small, no new table):

1. When `open.commit()` rejects with `TransactionTimeoutError` (certainly rolled back: the timer is cleared before
   the commit begins), write the rows of `open.rows` in transactions of their own, in their order, as
   `recordChange` does without an open change (`changeRecorded(tenantId, row, async () => true)`), and go on as
   after a commit. Only when that fails too: `undo`, and throw. A hosting refusal of that second try must not reach
   the caller as `TENANT_MOVING` (the brief: "never `TENANT_MOVING`"); throw it named by its code only, as
   `refusedTooLate` of `auth/unavailable.ts:92` does. Not for any other failure of the commit: one whose answer was
   lost may have been committed, and a second write would double the rows.
2. Better still, also refuse the library's own write when the open change has ended: a question `changeAlive()` in
   `changes.ts`, asked by the adapter for `member` and `invitation` right before its write (inside the seat
   transaction, after the lock is held). Then the library's change is not made at all in most of these cases.

To be proven, in `packages/server/test/hosting/member-change-window.test.ts` (uses that file's `store`, `changes`,
`told`, `added`, `logged`, `memberId`, `w`); it is red on e07d10ebab (member there, `rows: []`) and green with
repair 1:

```ts
describe('when the library takes longer than the transaction of the workspace lasts', () => {
  const limited = async <T>(work: () => Promise<T>): Promise<T> => {
    const before = process.env.TENANT_TX_LIMIT_MS;
    process.env.TENANT_TX_LIMIT_MS = '600';
    try {
      return await work();
    } finally {
      if (before === undefined) delete process.env.TENANT_TX_LIMIT_MS;
      else process.env.TENANT_TX_LIMIT_MS = before;
    }
  };

  it('a member is never there without the row and the event of it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const userId = await findOrCreateUser(`${unique('slow')}@example.test`);
    const before = await logged();
    store.seams = {
      async before(text) {
        if (changes('member').test(text)) await new Promise((r) => setTimeout(r, 1500));
      },
    };
    const outcome = await limited(() => told(() => addOrganizationMember(w.tenantId, userId)));
    store.seams = {};
    const id = await memberId(userId);
    const written = added(before, await logged());
    if (id === '') {
      expect(outcome).not.toBe('done');
      expect(written).toEqual({ rows: [], events: [] });
    } else {
      expect(written).toEqual({ rows: [`member.add ${id}`], events: [`member.add ${id}`] });
    }
    expect(outcome).not.toBe('moving');
  });
});
```

A second case of the same shape for an accepted invitation with one role (`roleIds: [<a role>]` in `members.invite`)
asserts both rows and that `tenant.user_roles` holds the role.

## SHOULD

- **S1. No case for a member whose tenant commit fails.** `member-change-window.test.ts:424-472` proves the undo of an
  invitation made and cancelled only. What `addMember`, `removeMember` and an acceptance leave (the 500, the report
  through `reportError`, no `TENANT_MOVING`) has no case, though the brief names it. Add with M1.
- **S2. Leaving: `endChange()` without an open change.** `packages/server/src/auth/instance.ts:764-771` opens a change
  only when `hasMember` finds the person; the hook behind (`:810-822`) records and then calls `endChange()` in every
  case, which throws `auth: no change to record` (`changes.ts:176`) when none was opened: the row is written in its
  own transaction and the caller gets a 500. Only a join between the two looks reaches it, and the route is blocked
  (`allow-list.ts`) with no server caller today. End the change only when one is open for that organization.
- **S3. Tenant connections now wait for the platform.** Between `beginChange` and `endChange` a request holds one
  connection of the tenant's pool idle in a transaction (shared: 10 for every tenant of the database, dedicated: 3;
  `tenant-db.ts:80`) and one place of the tenant's cap (4, `tenant-work.ts:12`) while it asks the platform. With a
  slow platform, three joins block a dedicated tenant's whole pool for up to 5 s each, ten block a shared database
  for all its tenants. It is no deadlock (see "Found right"). Say it in HM-1's residual risk; M1's repair 2 shortens
  it, and nothing else is needed now.
- **S4. Tokens and a sent inbox part: who is first after the window.** `hosting/past-move.ts:14-15` tries every
  second for two minutes, then every five. The refresh lease lasts 60 s (`oauth/store.ts:66`) and an inbox claim
  120 s, both shorter than a long window. After it, a job that comes back (30 s rhythm) can be first by up to 5 s:
  a refresh then spends the old refresh token (a vendor that ends the whole family on a reuse also ends the new
  tokens the process still holds), and the send job mails or texts the part a second time where the channel knows
  no key. The report names the second half of this. Keep the one-second rhythm for the whole time; it costs one
  refused statement a second per kept write.
- **S5. A null `replaces` does not tell two sign-ins apart.** `oauth/store.ts:289-291`: for a connection whose vendor
  gives no refresh token, the kept store of a first sign-in still fits after a second sign-in was stored
  (`null === null`) and writes the older access token over the newer. Compare the access token as well when
  `replaces` is null. Low.
- **S6. The archive run's "since".** `packages/db/src/archive-moves.ts:62-68` compares `tenant_moves.updated_at`
  (`now()` of the transaction that ended the move, `copy/rows.ts:164,201`) with `now()` of the claim
  (`archive-drop.ts:128-134`). If the engine ends a move inside a longer platform transaction, its time is earlier
  than a claim made meanwhile and the run ends `unexpected_rows` as before the repair. No row is lost either way;
  to be read with the engine in the second half.
- **S7. Area permissions, low, `packages/server/src/auth/instance.ts` (`afterAcceptInvitation`), also in main:**
  named here by place only; the report's "Unproven or left" has it. M1 adds a second way into it.

## Found right

- **Hook order of the library** (better-auth 1.7.29 `dist/plugins/organization/routes`, the repository's patch does
  not touch them): every route that changes a member or an invitation calls its `before…` hook after its own checks
  (role, recipient address, last owner, `membershipLimit`) and right before its write, and its `after…` hook only
  after the write. `membershipLimit` (the read of the seat limit and `limitMembers`) is asked before
  `beforeAddMember` and before `beforeAcceptInvitation`, so no check moved and none is skipped. `acceptInvitation`
  calls neither `beforeAddMember` nor `afterAddMember`, so no change is opened inside another. `createOrganization`
  opens and ends the owner's `member.add` before `afterCreateOrganization` records in its own transaction.
- **Nothing asks the tenant's database while a change is open**: the hooks between begin and end only call
  `currentActor` (the given actor, or `getSession`, whose gates are bound to other paths and read the platform),
  the adapter (platform functions; the seat rule counts in the platform) and `recordChange` (a push). So no request
  needs a second tenant connection or place, and no second transaction queues behind a waiting move. A move asks for
  the lock for 1 s at a time (`copy/hosting.ts:39-66`), so even a mistake here could not hold it for good.
- **No lock ring between the databases**: `auth.member` and `auth.invitation` reference `auth.organization`, not
  `platform.tenants`; `auth_member_insert` takes no tenant row. A staff transaction that holds the tenant's row
  does not hold a member change back.
- **Scope**: `changes` is an `AsyncLocalStorage` per outermost call of the instance; `instanceOf()` hands out the
  wrapped instance; `build` has one caller. A refused call is abandoned in `finally`. `beginChange` outside a call
  or inside an open change throws. A row goes to the open change only for the same tenant. Work given away
  (`afterAnswer`) inherits an ended scope, but none of it changes members.
- **Rows**: same action, object, actor and detail as before; an acceptance writes `invitation.accept`, then
  `member.add`, in one transaction; a join that closes invitations writes `member.add` and each
  `invitation.cancel` with `reason: joined`. The getters of the change are read after `apply`; the one pre-commit
  check (`portal/access.ts:46`) looks the actor up by identity and does not know these actors.
- **Refusal first**: a `TENANT_MOVING` from `beginChange` comes before any write of the adapter in every place that
  has a caller, so `surfacing` hands it on (`auth/unavailable.ts:126-142`) and nothing changed.
- **Not converted, and right**: `routes/sso.ts:219` and `scim/users.ts:516` keep the early question (a person, not a
  member); `members.remove` cancels each invitation inside its own recorded change with an undo; the directory's
  removal records each step itself, tries all of them, stops at once for a hosting refusal, and keeps its note.
- **`scim/harden.test.ts`**: not weakened. The fault used to be thrown before `commitChange` ran, which then meant
  "the store changed, the row failed". With the store's change inside `apply`, throwing at the same place would
  mean "nothing changed", a case the suite does not want. Thrown from `audit`, the change of the store is made and
  the tenant's transaction rolls back: the same situation as before, and no assertion changed.
- **Other changed tests**: only cases added. `archive-beside-move.test.ts` makes parts from 90 instead of 70 months
  back (more months for more cases). The removed lines in the other eight files are import lines.
- **Money**: `payInvoice` asks right before `invoices.pay`; a refusal there leaves the lease to run out and tells
  `TENANT_MOVING`. A window after the payment cannot charge twice: the invoice is the unit, it is read first and
  one that is paid is `paid`; the sync books it once after the window. Refund code is unchanged.
- **Tokens**: held in the process only, never logged (`past-move.ts:41` prints a fixed text and a scrubbed error),
  stored for the same tenant and connection, at most 30 minutes, only while the box still holds the token they
  replace; both servers and the worker end with `process.exit`, so a kept write never holds a process open.
- **Jobs**: `waitsForDatabase` is thrown on before each closing write and not after; a real failure still closes
  its work in every handler read (share, intake, import schedules, payments look, print, reports, workflows,
  formula, inbox send and reply, knowledge). `@settle` ends `skipped` only for a tenant that is not active and no
  longer settles; in a window it waits. The knowledge jobs' `failed` hook runs for a cut-off run and for an expired
  job; a source left `crawling` can be asked for again after `CRAWL_STALE_MINUTES`.
- **Shared page**: the read for an opening of the day comes before the write; a hosting refusal of the note is
  thrown before the answer leaves; no second opener of a shared screen exists.
- **Archive**: waiting instead of failing drops nothing; the drop still needs the exact rows per tenant.

## Not checked

- Nothing was run. "27 of 32 failed on the old source" and every count of the report are the builder's.
- `getSession` on a workspace's own instance (`alias`) was read for the paths named, not traced through every plugin.
- The money cases (`advertising/funds/window.test.ts`, `lifecycle/advertising.test.ts`), `oauth-moving.test.ts`,
  `last-attempt-moving.test.ts` and `outside-calls-moving.test.ts` were read by their titles and what they count,
  not line by line. `webhooks/deliver.ts` is unchanged (a decision only).
- `lifecycle/delete.ts`, `retained.ts`, `restore/**`, `copy/**`, the owner tools and the region rule: second half.
- What a provider does with the key of a WhatsApp, Messenger or SMS part (the report says so too).
