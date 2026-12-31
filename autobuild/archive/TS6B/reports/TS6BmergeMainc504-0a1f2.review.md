VERDICT: PASS

# Independent review: merges 3243248779 (main c504fa1d67) and 9850066e92 (main 0a1f28e748) into TS6B

Written after both merges had landed on the branch, by an agent that did not see the work. By reading only: no test, typecheck, database, server or browser ran here. Only the join is judged; main's own content was reviewed when it landed. No fault of severity critical, high or medium. One low point (J1), in the documents, still so at HEAD cc32f72457.

Merge 1: parents 8d82c40a9e (track) and c504fa1d67 (main), base 5656e4d24a. Merge 2: parents 944a7b5f27 (track) and 0a1f28e748 (main), base 2f26226093.

## What was read

- Every file both sides changed (11 in merge 1, 7 in merge 2; these are also all files that differ from both parents). Each was joined again with `git merge-file` and compared with the committed merge, and each line either side had added was looked for in the result.
- Merge 1: main's whole difference in packages/db/src, packages/runtime/src, packages/server/src and packages/server-admin/src; its test helpers and changed tests except those under "Not checked"; tools/portal/end-links.mjs whole. The track's difference from the base in the same places as far as main's change meets it: restore/engine.ts, restore/neon.ts, server/src/routes, middleware, auth, procedures, tenant-payments, advertising.
- Merge 2: main's difference outside packages/posts-wire-linkedin, autobuild and docs, except the scripts and tests of tools/posts, the lock file and the count baseline.
- At HEAD: restore/links.ts, swap.ts (to the start of the change), count.ts (`live`, `accessStep`), engine.ts from `timeOf` to `advanceRun`; packages/db/src/registry.ts, env.ts (first half), regions.ts, tenant-db.ts lines 205 to 365; billing/webhook.ts, routes/payments-hook.ts, route-limiter.ts from line 150; what changed in these after the merges.

## 1. The pieces resolved by hand

- Merge 1 had one conflict, the comment at the head of packages/server/test/billing/advance-support.ts. Right: the track's line break and main's two new lines on `holdSweep` both stand; no code in it. The other ten files are byte for byte what git joins by itself.
- Merge 2 had one conflict, docs/DECISIONS.md. Right: main's lines first, then the track's section, whole. The other six are git's own join.
- No line that either side added is missing from either merge. No check, guard or test is weaker than in its parents: fleet/asleep.test.ts keeps the track's removal of `setJobsIdleTimer` and main's `vi.useRealTimers` and its wait for both openings; overrides/no-record-data.test.ts keeps the track's `databases.list` and `databases.update` and main's shared helper `own-tenants.ts`, whose filter is the same text as before.

## 2. What git joined silently

- **restore/engine.ts.** The track moved the refusal of a tenant another region serves into `requestedTenant`; main added the total `linksRevoked`. They do not touch: both request paths still refuse before a run exists.
- **Sign-in and limits.** auth/instance.ts, route-limiter.ts, app.ts and routes/scim.ts are main's alone in merge 1. Main took the per-address limit from Stripe's two webhooks on the condition that nothing is read, written or logged per request before the signature is proven. The track keeps the condition: in both routes `verifiedEvent`/`verifyEvent` comes first, and the track's region look ("dropped unread") lies behind it. At HEAD `onFundsEvent` stands inside `onBillingEvent`, so behind the proof too. SCIM still counts per hostname.
- **Connections.** Neither merge brings product code that opens a tenant connection of its own, walks a list of databases or uses the queue's login. The one new list is the line end-links.mjs prints (`select distinct database_id from platform.tenants`): it names registry databases as well.
- **The queue's figures.** main's changed case in asleep.test.ts calls `WORKER_DOWN_RULE.evaluate` with the same fields as the track's own helper.
- **Merge 2.** packages/posts-wire-linkedin and packages/linkedin-restli reach no database, environment or network and are imported by no product code; the dependency rules hold them to that. email-provider.ts changes only the stand-in's send time. The track did not touch any of these files.

## 3. restore/links.ts and a tenant's database

- **Restore of one tenant: yes.** The count goes through `getTenantDb(tenantId, 'admin')`, the end of the links runs in the swap's own `commitChange` transaction on the same database. Both find a registry database by its sealed credential. Both statements name the tenant. A tenant of another region is refused at the request (`other_region`), before either runs.
- **`pnpm portal:end-links`: yes for a database whose address is given.** It uses `tenantDbFor(id, 'migrator', vars)` and `commitChange`; the variable `_<ID>` wins over the registry, so a restored registry that names live databases cannot lead it there, and a database that says it has another id is refused. The region guard binds the role `client` only, so a North American database is not refused although `APP_REGION` is not passed on. For a database only the registry knows, see J1.

## Findings

J1 | low | proven by reading | the join of main's docs/RUNBOOK.md:4638-4658 and tools/portal/end-links.mjs:51-62, 145 with the track's packages/db/src/create.ts:338 and `migrationTargets`. Not in main as a practical fault: main has no `pnpm db:create`.
The runbook asks for the links to be ended in every tenant database that holds workspaces, with the direct address of `erp_migrator` in `MIGRATOR_TENANT_DATABASE_URL_<ID>`, and says to go on only when each ended with exit 0. A database made by `pnpm db:create` on a hosted server has a random migrator password that was shown to nobody and stands only sealed in the registry; `pnpm db:migrate --all` of the track reads it there. So after a restore of such a database the operator gets `MIGRATOR_TENANT_DATABASE_URL_<ID> is not set` and finds no word on where the address comes from. It fails closed and says so; the harm is lost time during a restore, or a skipped step, after which a revoked link would open again. The refusal to read the registry is a decision (docs/DECISIONS.md, T20D-F10) and right.
Smallest repair, documents only, in TS6BS16a (its brief has no line on it): one added sentence at step 1 of "Public links after a restore of a whole database": for a database that only the registry knows, as the owner on the restored copy and never on the live server, set `erp_migrator` a new password, build the direct address with it, and store the new address with `pnpm db:databases set-credential --id <id> --role migrator` in the restored platform's registry before it is used. The step should check that order against the code before it writes it. No code change.

## 4. Still so at HEAD

- J1: yes; tools/portal/end-links.mjs, restore/links.ts, count.ts, swap.ts, replay.ts, route-limiter.ts, auth/instance.ts and billing/webhook.ts are unchanged since merge 1.
- Later changes that meet the join, engine.ts (`forTenant` in `reportTotals`, `requestedTenant` moved), app.ts (`startFundsPort`) and billing/events.ts, undo nothing of it.

## Not checked

- Nothing was run, so whether the joined tree passes its suites, in split mode too, is for the measurements beside this review.
- Not read: restore/portal-links.test.ts, request-path/signed-route-limits.test.ts, billing/webhook-limits.test.ts, runtime/test/data/owner-gap.test.tsx, the two client tests, and the changed tests of packages/server/test beyond advance-support.ts; tools/portal/test/end-links.test.ts in part only.
- Not read: the inside of packages/posts-wire-linkedin (searched for database, environment and network use only), tools/posts, pnpm-lock.yaml, tools/test/count-baseline.json. All are main's alone.
- The documents were compared line by line for loss, not read for contradictions in meaning beyond the runbook chapters named here.
- Main's own content was not judged again.
