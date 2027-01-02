# TWS3, merge 2: independent review of fe639bfad9

Our side 46336be883, main 1b59ba7fd4, base 13f5841fd8. The merge lost nothing of either side, and no product code had to change. One weakness in a repaired test was put right.

## Changed frozen file

- `docs/contracts/tenancy.md`: against main it differs in two clauses and nowhere else. 2.5 names `site_consents` and `site_beacons` among the tables the restore functions refuse; 5.1 has the exception `insertBeacon`. Both are the words the review of merge 1 read, and everything main changed in the file is there.

## Found and repaired

1. **SHOULD. The three flood cases could no longer be red one by one.** The count of the site's new visitors was asserted inside the shared `beforeAll`. With the cap of a network taken out, the preparation failed and none of the three cases ran, so the file was red and nobody could see which case had caught it. Now each case asserts the count itself, after its last sending; the counter only grows, so that covers every sending before it. `packages/server/test/sites/consent/routes.test.ts`.
2. **COULD. The header `x-door` on the page for a browser without script was tested for `door_closed` alone**, which `measured` does not count. The case "too many of one address" asks for `too_many` now, which it does count. Same file.

## Checked

- **(a) Main.** By script, for every file: outside `autobuild/`, `packages/db/src/person-tables.ts` is the only file that main alone changed and that differs from main (our six lines). In the files both sides changed, each change that is not line for line the same was read by hand: lists that hold both, counts, one renamed variable in `pages.ts`, `KEYS` in `register.test.ts`. `store.ts`, `preview.ts`, `health.ts`, `host.ts`, `routes.ts`, tenant 4509 and all files of the look are main's. In `register.ts` the real look is set unless the stand-in is asked for and allowed.
- **(b) Ours.** Four files that we alone changed differ from ours: the two additions and two tests. The run files of TWS3 are ours, and every reading in `autobuild/kpi.json` is that of the side that took it.
- **(c) Without a conflict.**
  - `/_s/c`, `/_s/where` and `/_s/v` go through the same gate as the pages, so they answer exactly where a page does. A site that is online and waits for staff is seen, and a withdrawal works there; one that staff stopped, a paused one or the switch for all gives the plain 404, and no row changes. The new case of the merge shows the held and the stopped site.
  - That a name is none is kept 5 s, and that holds for pages and our routes alike. The lookup of a referrer uses the same memory, which is bounded to 1,000 names.
  - An offer that switches `sites.tracking` off takes the page views away; the withdrawal has no feature key, and the cleaning runs under `core`.
  - The fold reads the page views that came while the site was seen, also after a stop. No route takes new ones then.
  - The rule `report` has counters of its own (the rule's name is in each key), so a flood of reports uses up nothing of an answer or a withdrawal.
  - The page of a report has no script of ours, no question and no visit. It is no referring page for a visit either, for it has the same host.
  - On the main domain our cookies belong to one host (`__Host-`), and that domain asks everybody unless staff marked it or it lies below `SITES_DOMAIN`.
- **(d) The two additions are right.** The link holds the language and nothing else. The header is one of the door's fixed codes, on an answer that nobody keeps, and is missing where the door could not count, as rule 7 of the door wants. Neither says anything about a visitor.
- **(e) `PERSON_TABLES`.** The six lines say what the code does: `eraseSitePerson` forgets the visitors behind the record's outcomes, and with them page views and visits; steps lose visitor and visit; each visitor leaves one more proof, `on_request`; the older proofs stay and name a visitor who is gone (Q45.309, Q45.312). `consent/forget.test.ts` shows it. Nothing in main calls `eraseSitePerson` yet; T12I's later steps do.
- **(f) The flood cases**, run beside the old version of the file:

  | | old | new |
  | --- | --- | --- |
  | all counters at the mark, /56 | passed 13,800, new visitors 9,300 | the same |
  | the same, /48 | passed 20,700, new visitors 9,300 | the same |
  | without the cap of a network | /48 and "across the end" red, /56 green | the same |
  | with a cap of the site of 9,000 | not run | all three red |
  | time of each alone | 1.2 to 3.4 s | 0.6 to 0.9 s |

  The /56 is green without the cap in both versions, because the door's own mark ends it at 13,800. So "each red" was never true of that cut; the smaller cap of the site turns all three red. No limit was raised.
- **(g) The record line.** The merge line of merge 1 (`7c5e0b14...`) became a change line. That is right by `docs/HOWTO.md`, item 3: main's own merge line names `7d615f7c...` as a parent, a hash can be one once, and anything else is a change with a record and a review. It is honest: it says that it was a merge line, why it is none any more, and that the clause has no new words. `TWS3merge1.review.md` covers clause 5.1 and names the file by its full path, so no path had to be corrected. No other record line changed, and no line of either side is missing.

## What was run

- `packages/server/test/sites`, `isolation/sites`, `packages/server-admin/test/sites`, `apps/site`, `packages/site`, `tools/kpi/test/{sites-consent,kws23}`, `packages/db/test/{person-tables,site-visits-tables,restore}`, on the final code: 135 files, 3,993 tests passed, none skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `frozen ok: 54 frozen files match the manifest and are reviewed` (before this report was written, which no record line names).
- Not run: `pnpm verify`, and the browser suites, for only a test file changed.

## For the chain session

- **Two alarms of TWS12 read differently once visits are kept**, left as they are because they are main's:
  - `sites_failing` takes its shares of all requests, and page views are many of them. Slow or failing pages are then a smaller share, and the alarm comes later.
  - `sites_refusing` counts `proof_needed`, which the door also gives to honest scripts above 5,000 trusted answers an hour at a site. One busy website can raise it without any robot.
- **For T12I:** `sites.forget` empties the outcomes of a record once the record is deleted. An erasure that comes after that finds no visitor behind it. `eraseSitePerson` has to run before the deletion, or in the same change.
- For S12 and the documents of this track: `staff.sites.get` still says `visits: null`, and line WS-8 of `docs/THREAT_MODEL.md` counts six routes and the report, without our three addresses.
