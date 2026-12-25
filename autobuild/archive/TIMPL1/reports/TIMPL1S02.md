STATUS: DONE

# TIMPL1S02: Attack cases first

Built: `packages/server/test/isolation/intake-profiles.test.ts` (17 cases), `packages/server-admin/test/intake-profiles/attack.test.ts` (22 cases) and their helpers `packages/server-admin/test/intake-profiles/support.ts`. No product code and no existing test changed.

## Done when

- Both files and `support.ts` exist with every title of the tables; each case runs and fails for the missing thing only. `node autobuild/steps/timpl1-checks.mjs cases failed <file> ...` with the gate's labels: `17 cases failed`, `timpl1 cases ok`; `22 cases failed`, `timpl1 cases ok`.
- The full verify fails in these two files and in no other: 1,622 test files ran, 64,084 cases passed, 39 failed, all 39 in the two files; the log ends with `exit 1`.
- Typecheck, lint and check pass: `node autobuild/steps/timpl1-checks.mjs static` gave `pnpm typecheck ok`, `pnpm lint ok`, `pnpm check ok`, `timpl1 static ok`.
- The decision is at the end of `docs/DECISIONS.md`, with three more.

Verify: red only in the attack cases
Verify time: 1597 s
Verify notes: one full run, 02:47 to 03:14 UTC on 23 December, made in attempt 1. It still counts: the three test files were last changed before it began (02:45 at the latest), and the last commit (9f1b24e6c, 02:27) is older than it too. The static checks and both red-case checks were run again in attempt 2.

Red cases: 39, all because the tables, functions or procedures are missing; every title with its message follows.

`packages/server/test/isolation/intake-profiles.test.ts`

- case 18: offers_of gives the rows of the workspace asked for and of no other: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 18: withdrawing the offer of another workspace changes nothing and says nothing: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 18: offering under the id of an offer of another workspace changes nothing and says nothing: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 20: a body that is too large or no object: `intake_profile_offer with a body of 70,000 bytes: expected 'function platform_api.intake_profile_…' to be 'INVALID_OFFER'`
- case 20: signatures that are too few, too many or none: `intake_profile_offer with no signature: expected 'function platform_api.intake_profile_…' to be 'INVALID_OFFER'`
- case 20: null for each of the six arguments: `intake_profile_offer with no workspace: expected 'function platform_api.intake_profile_…' to be 'INVALID_OFFER'`
- case 20: a null element or a second dimension in an array: `intake_profile_offer with a null among the signatures: expected 'function platform_api.intake_profile_…' to be 'INVALID_OFFER'`
- case 20: unfamiliar entries that are too long, empty or too many: `intake_profile_offer with an entry of 5,000 characters: expected 'function platform_api.intake_profile_…' to be 'INVALID_OFFER'`
- case 22: five members, and nothing of the workspace that offered it: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 22: a retired and a withdrawn profile are not answered: `relation "platform.intake_profiles" does not exist`
- case 25: of an open offer, and of a published one with its profile: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 26: it may execute four functions that know the shelf, and none of them publishes: `functions that name intake_profile: expected [] to deeply equal [ …(4) ]`
- case 26: it may not read or write the two tables: `platform.intake_profile_offers: expected [ { there: false } ] to deeply equal [ { there: true } ]`
- case 26: it may not take the lock of the shelf: `platform.intake_profiles_lock(): expected [ { there: false } ] to deeply equal [ { there: true } ]`
- case 37: the one whose text it holds withdraws, and the text of the other differs: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 37: both have the same text, and the profile stays until the last one withdraws: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`
- case 37: a second offer of the same workspace does not keep its text in the profile: `function platform_api.intake_profile_offer(uuid, uuid, uuid, text[], jsonb, text[]) does not exist`

`packages/server-admin/test/intake-profiles/attack.test.ts`

- case 20: an extra member, at every level: `relation "platform.intake_profile_offers" does not exist`
- case 20: a long text where the format has a fixed list: `relation "platform.intake_profile_offers" does not exist`
- case 20: a type or a field that the template does not have: `relation "platform.intake_profile_offers" does not exist`
- case 20: 21 tables: `relation "platform.intake_profile_offers" does not exist`
- case 20: an e-mail address among the unfamiliar headers of the offer: `relation "platform.intake_profile_offers" does not exist`
- case 22: no answer tells whose offer it is: `relation "platform.intake_profile_offers" does not exist`
- case 24: support is refused on each of the eight procedures: `relation "platform.intake_profile_offers" does not exist`
- case 24: one unfamiliar header is not confirmed: `relation "platform.intake_profile_offers" does not exist`
- case 24: one header too many is confirmed: `relation "platform.intake_profile_offers" does not exist`
- case 24: a header the offer does not own up to is found by the staff side: `relation "platform.intake_profile_offers" does not exist`
- case 37: of the newer of two offers, whose text replaced the older one in the profile: `relation "platform.intake_profile_offers" does not exist`
- case 37: of one offer that was published: `relation "platform.intake_profile_offers" does not exist`
- case 37: publish refuses a member it does not know, which the audit would keep: `relation "platform.intake_profile_offers" does not exist`
- case 37: reject refuses a member it does not know, which the audit would keep: `relation "platform.intake_profile_offers" does not exist`
- case 37: rename and retire refuse a member they do not know, too: `relation "platform.intake_profile_offers" does not exist`
- race: a withdrawal, then the publish of the same offer: `relation "platform.intake_profile_offers" does not exist`
- race: a publish, then the withdrawal of the same offer: `relation "platform.intake_profile_offers" does not exist`
- race: both offers behind one profile are withdrawn: `relation "platform.intake_profile_offers" does not exist`
- race: a publish, then the rejection of the same offer: `relation "platform.intake_profile_offers" does not exist`
- race: a rejection, then the publish of the same offer: `relation "platform.intake_profile_offers" does not exist`
- race: the offer behind a profile is withdrawn, then another one joins the profile: `relation "platform.intake_profile_offers" does not exist`
- race: an offer joins a profile, then the one behind it is withdrawn: `relation "platform.intake_profile_offers" does not exist`

Every staff case stops today at planting its offer, so today's failure says nothing about the missing procedures; the trial below does.

## Tried against a throw-away draft

A copy of the working tree in the scratchpad got a draft of the two tables, the lock helper, the four functions and the eight staff procedures, and ran both files against a scratch database made from `erp_test`.

- First run: 38 of 39 passed. The one failure was a fault of the draft, not of the case. S03 should know it: `array_position` on an array of two dimensions raises PostgreSQL's own error, so `array_ndims` must be checked in an earlier statement than the search for a null element.
- With that corrected: 39 of 39, three runs.
- Then 15 faults, planted one at a time; each turned at least one case red: withdraw ignores the tenant; `offers_of` ignores the tenant; the same id overwrites; withdraw without the lock; withdraw ignores the body; withdraw counts the workspace's own other offer; the client may take the lock; the client may read one column; the refusal shows the row in its detail; retired profiles are answered; the audit keeps `confirmHeaders`; inputs not strict; staff procedures without the lock; publish trusts the offer's own list; `offer` tells the tenant id.

**An error of mine, undone:** on the first try the draft migration also ran in the shared local `erp_test`, because the test setup of the copy migrates that database whatever `.env.test` says. I dropped the two tables and five functions and deleted the one row `4030_draft.sql` of `meta.schema_migrations`. Afterwards the schema dump and the migration list of `erp_test` were identical to those of the scratch database, which was copied before the mistake. The draft was then applied to the scratch database only.

Nothing of the draft is left: `erp_test` and `erp_dev` hold no `intake_profile` table or function (checked again in attempt 2), the scratch database is dropped and the copy is deleted. `erp_tpl_80a76550b5dddc7a` is the test setup's own template: its name is the hash of today's migrations.

## Notes for S03 to S05

- `support.ts` offers `bodyWith`, `publishTestTemplate`, `plantOffer`, `plantProfile`, `offerRow`, `profilesWith`, `rowText`, `rowsHolding`, `unbacked`, `forget`, `refusalOf`, `withdraw` and `meetAt` (two calls that meet at an offer's row).
- `meetAt` needs the order of the brief: the advisory lock first, then the offer's row. A call that ends without waiting fails the race. The shelf has one lock for everybody, so the second waiter it sees may be a session of another test file; the outcome does not depend on that.
- An unknown member may be refused with 400 (the contract) or 422; every other refusal of publish must be 422 `VALIDATION` with issues, and a lost race 409 `CONFLICT`.

Searched: nothing (rule 14); these are tests of platform-specific rules.

Deviations:
- Attempt 2 exists because, as the coordinator reports, main was merged after the step had been issued and the guard read that as changed protected files; this step changed none, its files are those of attempt 1, and only this report was written again.
- The platform half imports the helpers of the staff half, as other isolation files already import from `packages/server-admin`.
- More cases than the table asks for: a second offer of the same workspace (`case 37:`), `rename` and `retire` with an unknown member (`case 37:`), the staff answers searched for the workspace as a `case 22:` of the staff file, and both orders of each race that has two.

Frozen files changed: none.

Skipped: none.
