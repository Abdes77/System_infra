VERDICT: may merge

# TWS1 repairs 1, second reading: the repairs of the first reading's findings, and the join with main

The review CLAUDE.md asks for before a change to tenant isolation, sign-in or permissions ships. Made by a Claude session that did not see the work, on a96819d73a. It reads what `TWS1repairs1.review.md` could not: 6bbf71cce6 (the repairs of its findings) and the merges after it (main with track TWS12, keeper-69, keeper-70, TOF2). Comments, tests and the lines of `docs/DECISIONS.md` were not taken as proof. Nothing was repaired here.

No way was found by which one company, or anybody from outside, sees, changes or learns the content of another by these changes, and none by which a version is shown without a look and, outside a private link, without a person's yes. Nothing found has to be repaired before the merge. The head as committed is not green by itself: 18 tests of the websites expect what was so before the join, see "Tests". They have to be joined in with it. This file is public, so of an open point only its area and weight stand here.

## Findings

| # | Weight | What |
| --- | --- | --- |
| 1 | low | One finding on the texts of the API contract of the websites was given to the track privately. |
| 2 | low | One finding on the operating instructions for the website server was given to the track privately. |
| 3 | low | One finding on a test of track TOF2 in a shared database was given to the track privately. |

None of the three is a fault in tenant isolation, sign-in or permissions.

## The five points

| Point | Result |
| --- | --- |
| A The repairs, 6bbf71cce6 | held. A refusal about a database ends only when that database was seen safe, or when it is out of service or this process cannot open it any more; a list of databases that cannot be read ends none. It does not stand for ever after the role was repaired, also for a dedicated database that sleeps. A process that was refused asks again after 60 s, and after 5 s where something was not seen or the check failed. `4509`: the live pointer is never emptied, a version that a running private link names is not deleted. The two new recipes of the RUNBOOK were carried out on a scratch database and do what they say |
| B The join | held. In all four merges only documents and the list of frozen files were resolved by hand, and no line of code of either side was lost. Every function that more than one migration replaces is built on the newest body before it: each differs from it by the meant condition only. A database made at once and one brought up in three steps have the same 380 functions, grants and owners. The look with its limit holds for a private link too, see below. The memory of names fits the main domain given and taken by staff, and the names held fit it too |
| C `6011` and its index | held. The index is made concurrently, outside a transaction; a half-made one is dropped and made again by the next run; a second run does nothing. The question it is for uses it. `provision_tenant` starts from the newest body (4502), and the last comment of 6011 is right |
| D `docs/contracts/tenancy.md` | true, see "The frozen contract" |
| E The tests of 6bbf71cce6 | none weakened. Eight repairs were taken back one at a time, and each time a test that claims it turned red |

## The look before a private link, after the join

Tried with the real store and the real counter, and a look that counts.

| Case | Answer |
| --- | --- |
| 62 links to one version, each from a process that kept nothing | 60 looks and 60 links, then `rate_limited`; no link without a look |
| 22 links from one process | one look, 20 links, then `too_many` |
| The look finds something | `site_waits_for_staff`; no link is made, and a link made before opens nothing |
| The look fails | `look_unfinished`; no link is made |
| No look is set | `site_check_missing`; no link is made |

`back`, `resume` and the end of a stop by a person of the company take no new look: they bring back only a version that has a yes, so one that was looked at, and no flag. The nightly look covers these versions and those behind running links. This is written down as accepted in `docs/THREAT_MODEL.md`.

## The frozen contract

`docs/contracts/tenancy.md` (sha256 db541de17f24fcbc1d5b63fc640e08653b7c290e96bc4753416cc7a83b130258) was compared with a5da35b90b and with the functions in the database. Four rows of the function table of section 3 changed:

- `signup_create`: `SUBDOMAIN_TAKEN` also for the name of a deleted workspace whose certificate has no `name_freed_at`. Tried: refused without it, accepted with it.
- `provision_tenant`: the same. Tried both ways.
- `workspace_end`: the body is that of 6009, and one that was `unpaid` or `paused` when it was cancelled is placed by its `period_end` when `cancelled` is judged. Compared with the body; its tests pass.
- `hostnames_connected`: it answers the free address of a website too. Tried.

All four say what the functions do, and none weakens a promise of isolation. Approved.

## Tests

18 tests in five files of `packages/server/test/sites` are red at a96819d73a: `look-job`, `risk-look`, `staff-attacks` and `report` save a version or make a private link while no look is set, which the join now refuses, and `main-domain-apart` expects a year of `Strict-Transport-Security` where an own domain now gets 30 days. None shows a fault of the product. Their adaptation, not committed when this was written, was read and run in the copy: 133 of 133 pass, and nothing is weakened by it; two cases now also prove that nothing is saved without a look.

## What ran

On `erp_test`, databases the tests make themselves and two scratch databases, in a copy of the commit, one run at a time.

| What | Result |
| --- | --- |
| 5 files: role check, the yes, health, previews, `sites.clean` | 150 passed |
| 15 files of the websites | 300 passed, 18 red as above; with the adapted tests none |
| 17 files: the staff side of websites, names, main domain, states, tables | 344 passed |
| 19 further files of the websites | 364 passed |
| 23 files: ended workspaces, prices, deletion, signup, provisioning, procedures, isolation | 2,315 passed, 1 red by a deadlock between files; alone it passed three times of three |
| 8 repairs taken back one at a time (6 in code, 2 in a migration's function, in a scratch database) | red each time; all put back |
| `pnpm check` | passed |
| `node tools/checks/frozen.mjs --reviewed` | passed |

## Not looked at

`pnpm verify`, types, lint, builds, browser suites and the split and replica variants of the tests did not run; of `packages/server/test/isolation` seven files ran, not the whole folder. That the index of 6011 holds up no writer was read, not measured under load. The hosting network and a real dedicated database that sleeps were not tried. The words the look searches for were not judged.
