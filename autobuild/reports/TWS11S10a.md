STATUS: DONE

# TWS11S10a: twenty recorded websites, and the first reading of KWS16

**First reading: 84 of 121 right (69.4 %, target at least 90 %); 12 of 96 given values wrong (12.5 %, target at most 2 %); 28 missing.** Both targets are missed. Nothing was tuned: no product code and no expected value was changed after it.

Verify: exit 0 in 5051 s
(the session's whole run on c07c6c8573, 30 December 2026; the run before it on db9011aa54 was red in one test outside the track, by 1 ms: TWS11-S10a-1)

## Done when

- **The `Verify:` line**: written by the session (common file, "The gate and the full verify"); `VERIFY-LINE: the session's` stands above.
- **`node tools/kpi/knowledge.mjs --only KWS16` prints a value, and `autobuild/kpi.json` holds it.**
  `KWS_STEP=TWS11S10a node tools/kpi/knowledge.mjs --only KWS16`, exit 0, 20 s, nothing beside it:
  `KWS16: 69.4 (target missed; 20 sites: 84 of 121 right (69.4 %), 12 of 96 given wrong (12.5 %), 28 missing; holdout: none yet)`.
  `autobuild/kpi.json` has `KWS16` with `value` 69.4 and `pass` false; `docs/KPI_LOG.md` has the row under TWS11S10a.
- **20 folders, each with `expected.json`; cases of the counting.** `pnpm test tools/kpi/test/kws16.test.ts tools/kpi/test/knowledge.test.ts packages/server/test/knowledge/kws16`: 4 files, 95 passed (after the review), 19.5 s with set-up. `kws16/count.test.ts` has right, missing, wrong, and wrong where null was expected.
- **A case reads every address and mail host**: "name no address and no mail host that could be somebody's" in `kws16.test.ts`, over pages, sheets, robots, sitemaps, `expected.json` and `site.json`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. `check` failed once, because `KWS16_COUNTS` was not in `.env.example`; the line is there now and it ran again. After typecheck and lint only `.env.example`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` and `autobuild/kpi.json` changed; after `check` only the last three.

The readings of all 20 sites took 12 s in the test file (the brief says about 20 s).

## The first reading

| field | asked | right | missing | wrong |
|---|---|---|---|---|
| name | 20 | 15 | 5 | 0 |
| address | 18 | 13 | 2 | 5 (2 where null was expected) |
| phone | 18 | 10 | 5 | 3 |
| email | 15 | 12 | 2 | 2 (1 where null was expected) |
| hours | 16 | 8 | 8 | 0 |
| mainColor | 18 | 14 | 2 | 2 |
| logo | 16 | 12 | 4 | 0 |
| all | 121 | 84 | 28 | 12 |

Every wrong value:

| site | field | expected | given | what it is |
|---|---|---|---|---|
| 02-lindtorpets-tandvard | address | Kvarnhjulsgatan 27 B, 211 49 Malmö | plan 2, Kvarnhjulsgatan 27 B, 211 49, Malmö | the floor added; see "For the reviewer" |
| 02-lindtorpets-tandvard | phone | +46406280436 | +46 8 465 004 97 | the emergency dentist elsewhere |
| 04-kvistrums-bilverkstad | address | Fjäderbladsgatan 11, 541 34 Skövde | Ventilvägen 2, 532 40, Skara | a supplier |
| 06-ekelov-stenhag | address | Sidenvävargatan 18, 114 33 Stockholm | Kungsladugården 2, 411 09, Göteborg | the second office |
| 06-ekelov-stenhag | phone | +46846500430 | +46 31 390 06 70 | the second office |
| 06-ekelov-stenhag | email | info@ekelovstenhag.example.com | faktura@ekelovstenhag.example.com | for invoices only |
| 07-skarblanga-ror | address | nothing | Ventilatorvägen 40, 602 23, Norrköping | a supplier; the own details stand only in a picture |
| 12-halverstrom-pike | email | nothing | dpike@halverstrompike.example.org | a person's address |
| 15-dunwell-sprake | address | nothing | 27 Ledgerhouse Yard, EC2A 9QQ, London | the accountant, on the privacy page |
| 15-dunwell-sprake | mainColor | #0b5fa5 | #f2b705 | the colour of the buttons |
| 18-ballycorrin-vets | phone | +353209155501 | +353 20 915 5512 | the vet on call |
| 20-kabbada-sweets | mainColor | #d9601a | #3a2a1e | the brown of text and footer |

Missing, by field:

- name: 04, 06, 07, 16, 19
- address: 18, 19
- phone: 04, 11, 15, 17, 19
- email: 04, 19 (both written "name (at) host")
- hours: 05, 08, 11, 13, 15, 18, 19, 20
- mainColor: 01, 09
- logo: 03 and 14 (SVG), 04 (GIF), 07 (PNG)

No number a page calls private was in a profile (05, 20). One person's mail address was (12).

Whether a missing phone was refused as a fiction number or not found was not looked into: finding out means opening the readers. Numbers of the same ranges were read on other sites (555 01xx on 10 and 12, 020 7946 on 20, 08-465 004 on 02 and 09).

Checked once with a request log, then removed: every page was read except the one robots.txt of site 12 forbids, and every sheet and picture the reader asked for was answered. The only other 404 was `/sitemap.xml` where a site has none. A second run gave the same counts.

## Order of work (UTC, 30 December 2026)

| time | what |
|---|---|
| 16:57 to 16:59:03 | the sites (last page written: `14-harrowmere-house/rooms.html.txt`) |
| 16:59:06 | `expected.json` of all 20 (16:59:52 is the formatter, before any run) |
| 17:01 to 17:02:04 | `serve.ts`, `count.ts`, the test, the measure |
| 17:02:10 | first run |
| 17:10 | the KPI |

- The first run failed on a case about the files, before any reading was looked at: on site 07 a photo had nearly the logo's proportions. The photo's height in `site.json` went from 350 to 420.
- `expected.json` was not changed after the first run.
- Changed later in `kws16.test.ts` (17:04): how the list is printed and the number of pages read in the counts file. No case and no comparison.

## What was built

- `packages/server/test/knowledge/kws16/<nn>-<name>/`: 20 sites, 102 pages, 9 Swedish, 10 English (4 US, 3 UK, 1 each Canada, Ireland, Australia), 1 Arabic. 19 of 140 values are null; every site has a `mustNot` list.
- `kws16/serve.ts` (folder to answers, and the pictures), `kws16/count.ts` with `count.test.ts`, `kws16.test.ts`.
- `tools/kpi/knowledge/kws16.mjs` with `tools/kpi/test/kws16.test.ts` (both targets, the holdout beside, what is no reading).

## What I saw of what I should not have seen

- After the sites, the expectations and the reading were done, `tail` of `docs/DECISIONS.md` (to add my lines) showed two TWS11S07 lines and the end of a third: the networks of public pages, a stored limit of 0, and "rather a missing number than a person's".
- Before writing the sites I read `images/header.ts` far enough to see that the picture store takes jpeg, png and webp. Three logos are SVG or GIF all the same, because real sites have them.
- `crawl-job.ts` and `jobs.ts` were read to start the jobs. No reader, reader test, report, review, brief or FINDINGS row of the earlier steps was opened.

Reused: `startTestServer`, `createTestEgress`, `knowledgeTenant`, `grantFeatures`, the JPEG, WebP and PNG makers of `packages/server/test/images/files.ts`, `comparable`, `runSuite`. Searched for a GIF maker among the installed packages: none; the one GIF is written by 40 lines in `serve.ts`.

Deviations:

- The sites were typed as page texts with one template per site for head and foot, and written to files by a small script outside the repository, as a site builder would.
- The jobs' handlers are called directly, as `crawl.test.ts` does, so `knowledge.extract` does not run and the scripted model, which is set and gives no facts, is never asked.
- The host check lets the sitemap format's own name (`xmlns` of sitemaps.org) through, as an exact text.
- Swedish numbers also come from the ranges I know as kept for fiction in Göteborg, Malmö and Kiruna (031-390 06, 040-628 04, 0980-319 2xx), and British ones from Bristol, the north-east and mobiles (0117 496 0, 0191 498 0, 07700 900). The common file names only Stockholm, mobiles and London. This is from memory, not looked up.
- `.env.example` got `KWS16_COUNTS` (the check `env-example` asks for it); `tools/kpi/test/kws16.test.ts` is one file more than the brief names.
- The profile keeps lists of names and colours; the first of each is compared (`docs/DECISIONS.md`, three lines).

For the reviewer:

1. Site 02: the page says "Lindtorpet, plan 2 / Kvarnhjulsgatan 27 B". The accepted forms are the street alone or both lines whole; "plan 2, Kvarnhjulsgatan 27 B" counts as wrong. One may call it right. I left it, because `expected.json` may not change to suit a reading.
2. Site 15: the header and two sections are blue, the buttons yellow; blue is my judgement. Site 03 is the same with green and gold.
3. Whether a name is a real business's was not looked up. I replaced six that sounded likely before any `expected.json` was written; the others are invented, not proven free.

Skipped: none.

Screens owed: none
