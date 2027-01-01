# TWS1S12 · review

**One file outside `autobuild/` and `docs/` was changed:** `.env.example`, a comment of two lines; no variable, no code, no test. The tests and checks that read that file ran green here (below). No serving, store or trigger code was changed, so no KPI run is due again.

Frozen files changed: none, neither by the step nor by this review.

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | low | The comment at `SITES_RISK_CHECK` in `.env.example` said the stand-in is ignored only with `APP_ENV=production` or `VERCEL_ENV=production`. Since this step a missing or mistyped `APP_ENV`, `staging` and a preview deployment are refused too. | comment corrected |
| 2 | note | One point of question 4 is open; the details went to the main session, which confirmed that it is one of TWS1-F4 to F6. | nothing changed |
| 3 | low to medium | One more point is open. No visitor and no member reaches it. The details went to the main session, which confirmed that it is one of TWS1-F4 to F6. | nothing changed |

No fault was found in the repairs themselves.

## Tried

Questions 1, 3 and 6 and the limits before the builder's report was read, with the code, the diff and the new test files already seen; the changes made one at a time (health.ts among them) and the test runs after it.

- **Question 1.** 27 messages by hand over a socket to `siteEntry` behind the adapter: no host, an empty host, a folded line, a space before the colon, a second host in the address, `//host/path`, a backslash, `*`, `CONNECT`, a zero byte, Latin-1, `xn--`, numbers as a host, wrong ports, both length headers with a second request behind. Each is the site its host names, or 400 or 404 without a page (`CONNECT` is closed without an answer); nothing was reported as an error of ours.
- **Question 3.** As `erp_client` and `erp_admin`: another role, another session user, a trigger, a rule and a function of one's own, a temporary table of the same name, a clearing by the client, a stricter isolation, a yes for another site, withdrawing the live version: all refused. `restore_stage_put` with ten writings of the four names: `invalid_table`.
- **Question 4.** The callers of the yes, of back and of resume were followed: `packages/server/src/procedures/sites.ts` alone. The cases for support, a role preview, a key, the portal, a workflow step, a job and the assistant were run, not written anew.
- **Question 6.** First a `HEAD` with `If-None-Match: *`, a language and a cookie, then a plain `GET`: the whole page. Ten other writings of an address: the same page, or a 404 under its own address.
- **health.ts.** The clock: with `Date.now()` back at the retry alone, at the kept finding alone, or at both, the new case fails. The eight names: one left out makes its case fail. `PGPASSWORD=postgres` was set for the whole run below, as in the workflow on GitHub.

## The repairs, followed to their callers

- `onlyAPerson`: three callers in `store.ts`, reached from the procedures only, whose own refusal comes before it. Pausing and withdrawing do not ask, as they should.
- **The two limits.** Counted by the visitor's address (the entry the hosting's proxy wrote, an IPv6 address by its /64) and the site's name without port, dot and letter case. A forged entry before it changes nothing; the same address written as IPv6 counts as the same. Another visitor, another site and the public pages go on. A stranger uses up only what is counted for the address they share with others. Each limiter keeps 10,000 addresses at most. The 429 is `no-store`, without the network's header, with `Retry-After`. Requests without any address share one count; on the hosting there is always one.
- `standInAllowed`: two callers. The local stack, `.env.e2e` and the tests name their `APP_ENV`.
- `hasAddress`: stands before the health answer too; a good host is unaffected.
- `secrets.json`: `tools/dev/lib.mjs`, `tools/checks/deploy-build.mjs` and `tools/kpi/sites/kws6.mjs` read the list itself.

## Do the new tests fail when the behaviour is broken

Twelve changes were made one at a time and taken back; each made a case fail: the person at back; at resume; the limit of styles; of private links; the clock at both places; at the kept finding; at the retry; `hasAddress`; one of the eight names; `VERCEL_ENV` in the stand-in; an empty `APP_ENV`; `register.ts` without the question. That covers the two the builder had not seen failing by themselves.

`health.test.ts` was changed as the brief orders. The case "pages answer while the door holds both connections" is untouched.

## Ran

- `packages/server/test/sites`, `packages/server/test/procedures/sites.test.ts`, `packages/db/test/sites-attacks.test.ts`, `packages/db/test/sites-yes.test.ts`, `tools/dev/site-env.test.ts`, with `PGPASSWORD` set and after the change of `.env.example`: 41 files, 738 passed.
- `packages/server/test/adapters/t15v-wiring.test.ts`, `tools/db/local-env.test.ts`, `tools/backup/cli.test.ts`: 30 passed.
- `node tools/verify.mjs --only check`: ok. Typecheck and lint were not run: no code was changed.
- No test was red by time.

## Only read

Questions 2, 5 and 7 to 10 beyond the cases that ran, the documents, the KPI rows of the builder, `workspace_end` (not in the branch, as the report says). Not looked at, as ordered: the statement that is cancelled early, `siteDomains.list` and `remove` without the feature, the comment in `tenant-tables.ts`.

## Second read: 166b0a16d3

**This second read changed nothing outside `autobuild/` and `docs/`.** `siteDomains.list` and `siteDomains.remove` answer without the feature `sites.domains` (board order 1312, point 2). No fault found. No frozen file is changed.

**The change.** Two procedures name the feature `core` in place of `sites.domains`; grant, scope and effect stay. It has the shape of `portalDomains.*` in the keeper's repairs 19, which was read beside it.

**Who reads the feature of a procedure.**

- The gate of the members asks stage, feature and grant in this order: only the second answer changes. Neither procedure is `lockExempt`, so the set of features a read-only workspace keeps is the same.
- The path of the API keys knows public procedures only; neither is one (404).
- The assistant finds its actions by the same gate. Both ask for a confirmation as before. With `sites.core` off its card cannot read the website's name, for that needs `sites.get`. Side effect, harmless: it may now find the two in a workspace without websites, for a person with the grant.
- No screen of apps/client and nothing in packages/runtime uses `siteDomains`. The job that verifies waiting names asks for `sites.domains` itself.

**Tried, in a workspace with `sites.core` and `sites.domains` off.**

| Tried | Answer |
| --- | --- |
| remove the free address, a name of a sister site, the workspace's own name, the portal's name, a name of another company; by the id of each site | 404; the rows of the first four were looked at afterwards and stand |
| remove seven odd names (empty, `*`, a zero byte, a longer name) | 404 |
| no session; a viewer; an admin of another company, at either host | 401; 403; 401 |
| list twice while the hosting says a waiting name is right | it stays waiting and leads nowhere |
| request a new name, verify a waiting one | 404 |
| two removals at once of one name, written in capitals with a dot | one 200, one 404 |

Read-only and shut, the preview of a role and an API key are in the new case of the commit, which ran.

**The older assertion.** One old case changed: it expected 404 of all four procedures without the feature. For `request` and `verify` it still does, now with names that exist; for `list` and `remove` the order asks for the opposite. No other old test is changed.

**Do the new cases fail.** Six changes, one at a time, taken back after each; each made at least one case fail: `list` back to the feature; `remove` back; `request` without it; `verify` without it; the grant left out; `lockExempt` added.

**Ran.** `packages/server/test/procedures/site-domains.test.ts`, `packages/server/test/isolation/sites.test.ts`, `packages/api-contract` and `packages/server/test/assistant`: 48 files, 1,964 passed. Typecheck, lint and check were not run: no code was changed.

**Only read.** docs/ARCHITECTURE.md, docs/DECISIONS.md, `packages/server/test/billing-stage/matrix.test.ts`, the keeper's branch. The runs the builder names were not repeated.

## Third read: the statement that is cancelled early

Note of the track session: the repair of this step's last point (`untold` in `packages/db/src/platform-api.ts`, the cancel in `sharingPool` of `packages/db/src/tenant-db.ts`, its case in `packages/db/test/db-limits.test.ts`) was made after the two reads above. It was part of the snapshot of the required isolation review, by an agent that did not see the work (`TWS1-isolation.review.md`, point 5): held; nothing changed by it. It **read** `onOneConnection`, `untold` and `heldTransaction` and **tried** the connection layer with three programs of its own; it did not repeat the silent server, which the new case does (red with either half of the repair taken out). After the review no code changed; all tests of the touched packages ran on it: exit 0, 88,645 passed (`autobuild/handoff/TWS1/packages-S12.txt`).
