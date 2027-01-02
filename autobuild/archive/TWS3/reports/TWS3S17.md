STATUS: DONE

No serious finding: nobody can be tracked against his or her will, and nothing of one company, website or person counts for another. Six faults were repaired, each with a case, and two sentences a visitor reads were corrected. **Not done: clause 5.1 of docs/contracts/tenancy.md**, because the plan protects `docs/contracts` for this step (see "For the chain session:").

Cases are in `packages/server/test/sites/consent/attack.test.ts` (30, all kept) unless another file is named.

## The table

| Question | Tried how | Result | Repaired where |
| --- | --- | --- | --- |
| A1 cookie, token, id | the cookie at the sister website and at another company whose website has the same id; the same visitor id and token in both | unknown there, answered as a refusal; each answer changes its own company alone | - |
| A1 ticket, claim | a ticket of another website, and of every other rule; the same command with other words | the door asks again; `reused`, nothing stored | - |
| A1 version, page, section | a yes with a foreign version; page views naming a foreign version, page and part, then folded | 400; dropped, no visit and no number | - |
| A1 names | two names of one website; a name moved to another website | one visitor; afterwards nobody, and the cookie ends | - |
| A1 `among` | companies not asked about, a failing question, an empty list | never names one it was not asked about | - |
| A1 `young`, `unasked` | every line of `DOOR_RULES` with a ticket of 0 s; the field turned round; `unasked` from SE, from nowhere and as `us`, with the fields of a yes | only `unasked` opens; `TypeError`; 409 and no row, from the US basis `not_asked` only | - |
| A2 every path | search of all sources and migrations; the catalog (functions, rules, triggers); hostile rows | four files write the table, one caller (`visits/route.ts`) adds; the one function of the database that names it (`rule_of_restore`) only lists it as refused; no row can be changed by the two app roles | - |
| A2 the clause | read against the code | true: locks the named visitors for share, at most 500 rows into one table, no audit row, no event. One later sentence can be misread | see "For the chain session:" |
| A3 `siteVisitors.*` | roles, support, preview, key: the cases of `site-visitors.test.ts`, run again; figures under the same website id in two companies; the assistant's rules read | each company its own; one visit gives two numbers and nothing else. `forget` always asks the person first in the assistant | - |
| A4 `recordSiteStep` | visitors of the sister, of the other company, and made up; a website of another company | the step names nobody; `TypeError` and no row | - |
| B1 before the yes | prefetch, robot, a forged readable cookie, four addresses; page views without a visitor; the same request again, also after the no | no cookie, no row, no second visitor | - |
| B2 after the no | id, token, hash, click id and network address searched in every table of the company and in every other schema (queue and platform among them), and in the log lines | only the proof keeps the id | - |
| B2 restore, backup | read: the tables are `keep` or `transient`, so a restore of one company does not touch them. A backup of the whole database, or an export made before, still holds what was deleted | stated in docs/THREAT_MODEL.md | - |
| B2 "only statistics" from an old version | as the brief says | **was 400**; now advertising goes, statistics stay, and what runs with a yes is not run | consent/routes.ts, answers.ts |
| B2 closed company | a page view of 23 h in a company that closed | **was never deleted**; the cleaning now runs until the deletion begins (`settles`), with every other time a visitor was told | visits/jobs.ts |
| B2 refusal above 2,000 an hour, then the yes held up | same ticket, the yes arrives after the no | the door knows the ticket and asks; no row, no cookie. By reading: where the yes had already passed the door, a row can remain that no browser holds the cookie of. Nobody is tracked, so nothing was closed | - |
| B3 the country | every form of the header, a proxy's header, preflight from another page, `not_asked` seen from Sweden | asks each time; a forged header changes the forger's answer alone | - |
| B3 the field `signal` | with a no, with empty boxes, alone, with an unknown word, with `unasked` | never turns anything into tracking | - |
| B3 `signal` on `/_s/c` | `client/consent.test.ts` | **was missing**; the script adds it there, and in the question where the browser does not name the button | client/consent.ts, modules.ts, render/consent.tsx |
| B4 audit log by known visitors | one visitor, many addresses; many visitors of one /48 | one visitor 20 an hour (holds). **All visitors of a /48 had no number**: 9,500 x 20. Now 9,500 an hour; a withdrawal is never counted | consent/answers.ts |
| B4 referrer | 500 made-up names | **was one platform statement each** (up to 3,000 a minute, website and process, for somebody with visitors); now one in 30 s for a website | visits/own-names.ts (new), route.ts |
| B4 the door's trust | the counters an answer touches | only those of its own three rules: no form loses trust | - |
| B4 one network, page views | 3,200 from one /48, each another visitor | 1,000 taken, somebody else is still counted. New visitors: 9,500 of 20,000 for a /48 (`answers.test.ts`) | - |
| B4 `sites_failing` | `measures.test.ts` | `/_s/v` and `/_s/where` are not counted at all now, neither as requests nor as errors | measures.ts |
| B4 `sites_refusing` | by the rules, and `measures.test.ts` | **our own rules raised it**: from the 5,001st answer of an hour at a website each is asked for a sum, so 6,000 visitors were the 1,000 of the alarm. `proof_needed` at `/_s/c` counts no more; `refused` and `too_many` do | measures.ts |
| B5 the texts | each sentence read against the code; lengths and names of the cookies by a case | two corrected: `/_s/c` told somebody tracked as "not asked", now in a country that asks, that the visits "are not kept" although older ones were; the privacy text did not say that the proof holds time, language and country | consent/page.ts, locales en, sv, ar |

**What one sender can make the database do in an hour.** One address: 300 answers by script and 300 without at a website, 36,000 page views a process. One visitor: 20 changes, 3,600 page views. One website: 20,000 new visitors by a yes, 20,000 unasked, 2,000 proofs of refusals, 180,000 page views a process. Left: a refusal above the 2,000 still costs a change that is given up, 76,800 an hour from one IPv6 line without solving a sum.

**KWS12, can a stranger make it worse for others?** Hardly. A flood at one website is at most 3,000 rows a minute and process, three changes of one job; S16 measured p95 24.3 s beside a flood against 23.9 s without. Whoever leaves a page view at many websites gives each of those companies a job it would not have had, up to the load S16 measured with all 5,000 companies.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/isolation packages/server/test/security packages/db/test/contract packages/db/test/write-path`, on the final code: `Test Files 194 passed (194)`, `Tests 9267 passed (9267)`, exit 0. attack.test.ts is among them.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code. Typecheck was red once before, on a return type in consent/routes.ts.

Also run, before that last change of a type only: the same folders with `packages/server/test/jobs`, `site-visitors.test.ts`, `packages/site`, `apps/site`, `packages/server-admin/test/sites` and two files of `tools/kpi/test`: 257 files, 11,559 tests passed; `pnpm test:e2e e2e/site-visits.spec.ts e2e/sites.spec.ts`: 2 passed.

With answers.ts, routes.ts, jobs.ts and measures.ts as they were before, five cases are red: old version, closed company, number of a network, and the two of measures. Not tried against the old code: the referrer, the signal on `/_s/c`, the sentence on `/_s/c`.

Tests of others changed: `keep.test.ts` and `jobs/accounts.test.ts` (the job is `settles`, with its reason in the closed list), `consent/routes.test.ts` (it expected the untrue sentence).

## Used:

Nothing generic was needed, so nothing was searched outside. From the repository: `ttlCache`, `onceAtATime`, `site_domain_list`, `countDoor`, `senderOf`, the account `settles` of the jobs, and the helpers of the tests of this track.

## Deviations:

- Clause 5.1 was not touched although the brief asks for it: "Do not change" and the plan's `protect` name `docs/contracts`.
- `/_s/where` is left out of the numbers too, not only the page views: it is asked beside pages in the same way.
- Changed outside the files of this track, because the brief asks for it: `sites/measures.ts` (TWS12) and one paragraph in docs/ARCHITECTURE.md.
- While working I ended a stray `cat` of my own with `pkill -x cat`, which goes by name: a `cat` of another process on this machine at about 07:16 UTC would have been ended too. I saw no sign of one, and did not look before.

## Skipped:

- `pnpm verify`, `pnpm test:a11y` and the KPIs were not run. The first and the last are the orchestrator's; the markup of `/_s/c` got one `data-` attribute and no other change.
- No live check was due.

## For the chain session:

- **Clause 5.1**: the sentence "From part 11 on they act on the event" means `markEventDone`, `settleEvents` and `failEvent`, and now stands behind `insertBeacon`. The three names belong in place of "they", with a CONTRACT line. It needs a step whose plan does not protect `docs/contracts`.
- `docs/HUMAN_TODO.md` 12.TWS3-2 names the setting `visits.ownDomainsDirect`; the key is `visits.own_domains_direct` (known since S04).
- Low, left: without script, a browser whose signal reaches the server reads on `/_s/c` that nothing is kept, while visits from before the signal stand until a refusal or their end. It needs a new sentence.
- Low, left: `referrer_host` of a visitor may be another name of the same website (known since S14).
