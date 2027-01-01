STATUS: DONE

# TWS11S09c A tenant restore never confirms again what was withdrawn

Packages: exit 0 in 2919 s

Run once by the session over the reviewed tree, on a rebuilt test database with 4 CPUs (board order 1263, no whole verify at this step): all tests in the folders `apps/admin apps/client apps/portal apps/worker apps/workspace packages/server packages/server-admin tools/checks tools/tenant-restore`. Test files 1738 passed | 38 skipped (1776); tests 46181 passed | 81 skipped (46262). Typecheck, lint and check run in the gate.

An independent review read the tree before that run and made five repairs (two high, three medium) and added one case. It left four low findings open, TWS11-S09c-2 to -5. Two of the repairs go beyond the brief and were accepted by the session: a page or picture that an earlier restore took away comes back as withdrawn, and a missing bucket is an error of the store (`adapters/object-store.ts`). The counts and lists below are the builder's, from before those repairs.

No full verify was run (common file, orders 1007, 1031, 1263). `autobuild/state.json` was changed before this step began; the step did not touch it.

## Repaired after the first hand-in: TWS11-S09c-1

By the ruling of the track session. After a restore the hook `knowledge.ways` runs `givenBy` (`public-pages-values.ts`, the function behind "this is not us") for each public page that is declined live and comes back from the snapshot as one that was read. `profile.ts` and `questions.ts` are unchanged.

- **The change in `givenBy`:** it also reads the rows of the page itself when that is no longer confirmed, and the addresses of public pages that wait for a confirmation again. Those pages hold up no value, but a value that names one of them is not taken for the declined page's.
- **Questions (S08): yes, they could bring a value back.** Their choices are rewound with the restore, and a chosen one becomes an answer, which no reading replaces. `givenBy` ends with `withoutTakenBack`, so they are cleaned by the same rules. An answer a person gave stays. A question answered after the point is still asked again (DECISIONS).
- **A page with no live row that was never declined, or one not confirmed live:** its values stay in the profile, as its facts stay; nothing new is read there until the tenant confirms it. One exception inside a list: an entry the declined page gave too goes when no confirmed page gives it.
- **What the profile then holds:** where another confirmed page gives the field, its value takes the place, as in a live removal. Otherwise the field is empty until the next reading.

## Open, for the chain session

TWS11-S09c-2 (a hidden picture whose file the store lost may be shown again by a reading, as item 5 rules) and TWS11-S09c-3 (a store that is away until the job's attempts end is not asked again) stay open in `autobuild/FINDINGS.md`, as ruled.

## Done when

**1. The `Packages:` line** stands above, as the common file says for this step.

**2. The step's test line**, once after the last change of code, on a rebuilt database (`.tmp/session/fresh-db.sh`):
`pnpm test packages/server-admin/test/restore packages/server-admin/test/totals-lifecycle.test.ts tools/tenant-restore/test packages/server/test/knowledge`
-> `Test Files 67 passed (67)`, `Tests 1478 passed (1478)`, exit 0, 244 s.

| Case asked for | Where |
|---|---|
| page declined, listed again, confirmed again, its row gone, declined at the point and confirmed since, queued at the point (names TWS11-S07-3) | `knowledge-ways-replay.test.ts`, first whole run |
| unchanged since the point: as in the snapshot but for the version | same run |
| another tenant's rows with the same ids untouched | same run, and "another tenant decides nothing" |
| picture hidden, removed, shown again | same run |
| snapshot without the columns of 4545 | second whole run |
| website removed, no longer confirmed, unchanged | "the repair alone", four cases |
| a second run changes nothing | every case of "the repair alone" runs the repair twice and wants 0 |
| hook once in the process of the staff jobs | `knowledge-replay.test.ts`, last case (printed list) |
| hook once in the process of the command line | `cli.test.ts` (printed list) |
| item 4, `says` with ids that are not there | `public-pages.test.ts`, "a page that names facts which are not there ..." |
| item 5: file gone, cleared, no logo, stored again by the next reading | `pictures.test.ts`, "after a tenant restore", through the real reading and picture maker |
| item 5: file there, unchanged; same id in another tenant; second run | "clears of the shown and the hidden ones ..." |
| item 5: store with errors, slow, or none | "a store that fails marks nothing ..." |
| item 5: slices, each picture asked for once | "goes on in another event ..." |
| item 6: the website's fact comes back, no reading is started | `public-pages.test.ts`, TWS11-S07-4, two cases |
| S09c-1: the page's number is gone after a restore; the audit rows | first whole run; `public-pages.test.ts`, "a page declined since gives nothing ...", which also reads the website again |
| S09c-1: a number a person wrote, cleared or answered, the website's, another confirmed page's stay | "a number %s stays ...", five cases |
| S09c-1: choices of an open question | first whole run; "the number of a declined page goes ..., once" |
| S09c-1: second run, another tenant, snapshot without the newer columns | the cases of "the repair alone"; first whole run (B); second whole run |
| S09c-1: declined in the snapshot too: nothing more is taken | "a page declined in the snapshot too ..." |
| S09's rules after a restore | `public-pages.test.ts`: a declined page's fact returns only after a person confirms again; a fact the page dropped is archived again although fact and page have the same last writer |

The store cases call the handler and see it fail each time; that attempts end is the job runner's own rule and is not run here.

**Also run**
- Red first: with the call of `givenBy` left out, four cases of the two files failed (the number was still in the profile), the snapshot without the newer columns among them.
- Neighbours, on the same code: `pnpm test packages/server/test/isolation packages/server/test/isolation-jobs packages/server/test/jobs packages/server/test/automations tools/checks/test/knowledge-door.test.ts` -> `Test Files 105 passed (105)`, `Tests 5195 passed (5195)`, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- 17 faults planted one at a time in the repair, the hook, the job and the removal, each taken out again (checksums the same): every one made one to four cases fail. That was before the repair of S09c-1 and was not repeated.
- 8 more faults in the new code. Five made cases fail at once. Two passed at first; two cases were made stricter and both faults now fail. One still passes: `givenBy` without its own `tenant_id` condition, an older line, where the row protection of the database gives the same answer.

## What was built

- `packages/server/src/knowledge/public-pages-restore.ts` (`waysInForce`, `keepWithdrawnAfterRestore`), its path in `exports`, the hook `knowledge.ways`, one import in `engine.ts`, the seven lists, the row in `knowledge-door-allow.json`.
- `pictures.ts`, `jobs.ts`: `knowledge.pictures.clear` also runs for `tenant.restore.applied` and clears away pictures whose file is not there (audit `knowledge.pictures.lost`).
- `public-pages-values.ts`: see above.
- `sources.ts`: removing a public page whose facts are archived clears the text hash of the website's pages.
- Added lines in ARCHITECTURE, HOWTO, RUNBOOK, DECISIONS and FINDINGS.

For the reviewer: every statement of the repair is bound to `tx.tenantId`; it runs in the swap's transaction and has no effect outside it.

Reused: the pattern of TWS5's `restore.ts` and its test, `clearEvents`, `lockActiveItems`, `ctx.commit`, `reading-support.ts`. Nothing in the step is generic, so no package was searched for and none added.

Deviations:
- The brief says the repair reads ids and states and no address. For a declined page it now reads addresses, finds and the public values of the profile. They are compared in memory and never logged; audit rows hold field names, ids and states only.
- The audit rows of the profile and the questions name no person and carry the run's id as the request. Their events are not given out: nothing listens to them, and `tenant.restore.applied` tells open pages to read anew.
- `public-pages-restore.ts` no longer imports `@erp/db` alone, but `givenBy` with the profile and the questions too. Measured: the restore command line loads 1939 files instead of 1774 (the knowledge readers with `@erp/knowledge`, no job, no route, no Stripe package) and starts about 0.15 s later. No test holds what it may load; `cli.test.ts` passes.
- The job is started by the swap's own event `tenant.restore.applied`, not by the hook: exactly one for each restore, and a second run of the hook stays without effect.
- `REMOVED`, `CLEARED` and the column lists moved from `pictures.ts` to `public-pages-restore.ts`, which both need.
- A picture a person hid or removed under another id with the same bytes is matched by its hash and comes back as removed. The brief names ids only; without this the next reading would show it again.
- A picture that waited to be cleared away when the restore ran is cleared away again, and its page asks for it anew.
- After a clearing, the pages name the picture as `new`: a page that says `stored` is never asked for that address again.
- The repair also clears the website's text hashes when it archives a declined page's facts, for the reason of item 6.
- All pages of the website lose their hash, not only some: nothing says on which page a fact was left out. The cost is at most one extraction a page, in the next reading, within that day's allowance. A page whose extraction still waits at that moment keeps its hash (repaired by the review; the short moment between an extraction's own change and the closing of its event stays).
- `packages/server/test/knowledge/support.ts` got one helper (`putBackLater`); it is not under "Owns".
- The title of the case in `cli.test.ts` still names two hooks: the brief lets nothing but the list change.

Skipped: none.

Screens owed: none.
