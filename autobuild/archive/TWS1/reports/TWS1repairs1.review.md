VERDICT: may merge

# TWS1 repairs 1: independent review of tenant isolation, sign-in and permissions

The review CLAUDE.md asks for before this change ships. Made by a Claude session that did not see the work, on ebea68ea7e, against `git diff 13f5841fd8...HEAD`. Comments, tests and the lines of `docs/DECISIONS.md` were not taken as proof. Nothing was repaired here.

No way was found by which one company, or anybody from outside, sees, changes or learns the content of another by this change, and none by which a version goes online without a person's yes to going live. Nothing found has to be repaired before the merge. Findings 1 and 2 should be repaired before `sites.core` is switched on. This file is public, so of an open point only its area and weight stand here.

## Findings

| # | Weight | What |
| --- | --- | --- |
| 1 | should | One finding on the role check was given to the track privately. |
| 2 | should | A second finding on the role check was given to the track privately. |
| 3 | low | One finding on the tables of the websites was given to the track privately. |
| 4 | low | One finding on the free addresses was given to the track privately. |
| 5 | low | One finding on `sites.endPreviewLinks` was given to the track privately. |
| 6 | low | One finding on the end of a stop was given to the track privately. Nothing goes online by it. |
| 7 | low | Texts that are not true any more: `docs/ARCHITECTURE.md`, the line on `localDatabaseIds` (a dedicated database is checked "only within five minutes of its last write") and "without it the function is as it was" under "What the role check refuses" (the rule on databases in use changed for every caller); `docs/RUNBOOK.md`, "What else is kept of its domains" (the free address of a website is kept too); the assistant's words for `sites.withdraw` do not say that private links end. |

## The eight points

| Point | Result |
| --- | --- |
| 1 Memories and shared readings | held. Every key of a row, a document or a design holds tenant and site; the name's key is the name, the switch has one. Nobody joins a reading from before a dropped name. A failed reading fails those who waited and is not kept. A question inside a transaction reads for itself. What is kept is limited in number or by what runs |
| 2 No version without a yes and a look | held. Both pointers take only a `go_live` yes, tried as `erp_client` and `erp_admin`, by insert and update, and two changes at once. A save, a yes of either purpose and a private link are refused without a look |
| 3 The role check | an unsafe role refuses at once, a slow database does not take the websites down, one check runs at a time, a sleeping database is not woken. Findings 1 and 2 |
| 4 Migrations | `4509` is the body of 4502 with the meant rules; `6009` the body of 5999 with one changed `order by`; `6010` the body of 6001 with one changed condition. Grants, owner and `search_path` are kept, no table is locked or rewritten. `6009`: over 3,000 made-up workspaces no day differs from the old body. Of 1,253 late ends the answer `cancelled` moved in 7, each a workspace of which no last paid day was known before. A held name ends the search after 17 tries at most; without a key no site is made |
| 5 The new procedure and the authors | held. Feature, grant, audit row, isolation inputs; open to support and to a company that does not pay, as `withdraw` is. No reader takes an empty author for something else: the list names only who said yes, which is never empty |
| 6 `sites.clean` | releases no address of a site that is there, and none while the company's first configuration is not found in the same read |
| 7 Tests | none weakened or skipped. 24 repairs were taken back one at a time, and each time a test that claims it turned red |
| 8 Public texts | no comment, test name or document of the change describes how an open fault could be used |

## Does a private link stop when what the look relied on changes?

The look is taken when a link is made, not when it is opened.

| Change | Answer |
| --- | --- |
| The content of the version | Holds for the product: no procedure, job or function of it changes a saved version, and the database refuses every update by `erp_client` and `erp_admin`. For statements written by hand under a database role it holds with finding 3 |
| A later flag | closes the link at once: asked at each opening. Staff's clearing opens it again |
| A stop by staff | closes it at once: asked at each opening |
| The feature `sites.core` off, the company closed, unpaid where staff's choice is "off" | closes it within 20 s in a process that kept the answer, tried at 19.999 s and 20 s; the switch of all websites within 10 s |
| The company deleted | its rows are gone, so nothing opens; its name is forgotten within 30 s |
| A withdrawal of a yes, `endPreviewLinks` | the links are deleted in the same change. A withdrawal where no yes stands writes nothing and ends no link; `endPreviewLinks` does |
| A paused site | its link opens, on purpose. No harm to isolation or to the yes: only who has the link sees it, for 7 days at most, nobody keeps it, and the company can end it. A screen that pauses a site should say that links go on, and offer to end them |

One remark for the track that builds the look was given privately.

## The frozen contract

`docs/contracts/tenancy.md` (sha256 3e9bc430ab019e0c2209f865bbd8c9029f13ef6ee0cd57b044fbf8b2afc1d416) changes in two rows of the function table of section 3. `workspace_end`: the body is that of 6009, and one that was `unpaid` or `paused` when it was cancelled is placed by its `period_end` when `cancelled` is judged. `hostnames_connected`: it answers the free address of a website too. Both say what the functions do, were compared with the bodies in the database, and weaken no promise of isolation. Approved.

The record line in `docs/DECISIONS.md` stays as it is: `review: autobuild/reports/TWS1repairs1.review.md`. The check finds a report of that name in the archive of a run too, so the path resolves to this file. Would it not resolve, the line must still have exactly that form, for the check takes no other folder in it, and this file would have to be copied to `autobuild/reports/`.

## What ran

On `erp_test` and databases the tests make themselves, in a copy of the commit, one run at a time.

| What | Result |
| --- | --- |
| 12 files of the websites, the role check and the yes | 353 passed |
| 19 files: ended workspaces, procedures, names, headers, attacks, order, previews, unpaid, billing matrix, isolation of sites | 438 passed |
| `packages/server/test/isolation`, whole | passed |
| 24 repairs taken back one at a time (21 in code, 3 in a migration's function) | red each time; the functions were put back and compared |
| `node tools/checks/frozen.mjs --reviewed` | passes with this file |

## Not looked at

`pnpm verify`, types, lint, builds, browser suites and the split and replica variants of the tests did not run. The hosting network, a real dedicated database that sleeps, and the look itself, which is not built, were not tried.
