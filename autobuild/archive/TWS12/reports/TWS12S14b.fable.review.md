# TWS12S14b · The second look at the guard code changed after S14

**Done on Opus 5.6, high, in place of Fable, because Fable stands near its limit.** The row for it is in `autobuild/FABLE_OWED.md`. The reviewer built none of it. Asked for by `autobuild/handoff/TWS12/HANDOVER.md`, point 8.

Each file was read as the difference between the code S14's review saw (d1fb42f18e) and the code of this step, with one question: does what `main` changed still carry what this track rests on, and the other way round? `main`'s own changes were reviewed there; they were not reviewed again for themselves.

**Result: no finding in sign-in, permissions, isolation, the stop, the look or the main domain.**

## Changed by this step

| File | Found |
| --- | --- |
| `packages/server/src/domain-release.ts` | The one new way is narrow: kind, exact name, APP_DOMAIN a hostname. It lies inside the lease, so the row still ends by `hostname_release_end` alone. An error still looks at the name and keeps the row. Every other name goes line for line as `main` has it |

## Joined by hand

| File | Found |
| --- | --- |
| `packages/server/src/sites/register.ts` | There is no environment in which no look is set. A mistyped `APP_ENV` gives the real look, as an empty one does |
| `packages/server-admin/src/procedures/payments.ts` | `assertFresh` stands before the company is looked at. It goes by the creation of the session, which `main`'s change of the staff's sign-in left as it was; a session without a time is refused |
| `packages/db/src/contract.ts` | Types only; both sides whole |
| `packages/server/src/notifications/kinds.ts` | Our three kinds send no mail and no push of their own. They hold ids and a code |
| `docs/contracts/tenancy.md` | The rows of our functions are word for word those S14 read. `site_domain_give_main` is still `erp_admin`'s alone in the text of 1.7, in migration 4567 and in the lists of the isolation tests |

## `main`'s, with ours in or beside it

| File | Found |
| --- | --- |
| `packages/server/src/sites/store.ts` | `onlyAPerson` now stands in all three ways that put a website online. The minute's limit comes after the website was found, so an id that is none fills no counter. The end of a stop has a way of its own and is still staff's |
| `sites/serve.ts` | One question more for a company that is shut, asked only where the page would be shown, and its answer can only take the page away. An error throws, as before |
| `sites/domains.ts`, `custom-domains.ts`, `domain-proof.ts` | A name that changes hands needs a proof. The main domain is never asked for, so it meets none of this; the hourly look at it is as S14 saw it. A note that the last company held it stops nobody |
| `sites/health.ts`, `sites/secrets.json` | More names of secrets that do not belong in the site app; none that this track needs there. A host that is no address gets 400 before our report page sees it |
| `sites/routes.ts`, `sites/preview-pages.ts` | A limit for an address on the style sheet and below private links. What S14 asked TWS1 for is there. Our report page counts for itself and is not counted twice |
| `sites/stand-in.ts` | Stricter: by name, and never on a hosted deployment |
| `middleware/route-limiter.ts` | A clock that can be given. `createMemoryRateLimiter`, on which the report page rests, is unchanged |
| `packages/server-admin/src/gate.ts` | The metas are read by another function, still of the whole contract. Our twelve procedures each have their permission; one without a meta is refused as before |
| `packages/server-admin/src/audit.ts` | Our reads are in the list of those that change nothing, every change of ours is not. `storableJson` only moved |
| `packages/server-admin/src/lifecycle/delete.ts` | A company that is only shut can now be deleted by itself. The line closes it first, so the names, our three tables and the alert of the main domain find a closed company, as they expect. When that is taken back nothing of ours was removed: our rows go in the last transaction alone |
| `restore/outside.ts` | Our three tables are kept, as before |
| `fleet/tick.ts` | Each part now gets the time at which it starts. Our rules go by the time they are given |
| `fleet/alert-rules.ts` | Our eight rules run with the 25 others; `main`'s new reader of the queues does not touch them |
| `packages/api-contract-admin/src/contract.ts`, `roles.ts` | `sites` is there; our four permissions are `owner`'s, `sites.read` is `support`'s too as before, and no role got one by the merge |
| `packages/db/src/platform-api.ts` | A call with a time limit now sends texts and numbers as `text`. Ours that take a limit (`site_measures_add`, and the counts of the door, which the look and the report use) send JSON text or cast each value, so they are read as before. Our counts at the door use the share of connections `main` keeps for strangers, and leave one for the others |
| `packages/db/src/schema/platform.ts` | Ours unchanged |
| `packages/server/src/jobs/index.ts`, `automations/exceptions.json` | Our three jobs are registered once; `main`'s beside them |
| `notifications/render.ts`, `notify.ts` | A sentence of detail is given for a notice about no record, and for a record only to whoever may read it. `heldBack` is not used by ours |

## Read beside the list

- `packages/server-admin/src/app.ts`: a procedure is called by `POST` only, and a cookie whose name only looks like ours is dropped. Both make the staff side of websites harder to reach from a page on the main domain.
- `packages/server-admin/src/auth/instance.ts`, `user-store.ts`: who has no authenticator can set one up for three days only. What our procedures ask of a session is unchanged.
- `packages/server-admin/src/lifecycle/names.ts`, `packages/server/src/domain-notes.ts`, `packages/db/migrations/platform/6003_hostname_release_lease.sql`: with point 8 of the step. The lease can be had only while the deletion of exactly this company holds for its names.
- No definer function of ours changed: 4565 to 4568 are byte for byte those S14 read.

Only read, nothing run for this report. Not read: the rest of `main`'s sign-in, billing and restore, on which this track does not rest.
