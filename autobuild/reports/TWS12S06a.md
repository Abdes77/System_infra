STATUS: DONE

Package tests: exit 0 (one run for TWS12S05, TWS12S09, TWS12S06a; GitHub run 53102481335, commit 6b64b5545c52175bbc5bd306b1817007d0605d96; code fe54b767c12b31b453a08d76; autobuild/handoff/TWS12/runs/TWS12S06a.verify.json)
Verify: exit 0 (one run for TWS12S05, TWS12S09, TWS12S06a; GitHub run 53102481335, commit 6b64b5545c52175bbc5bd306b1817007d0605d96; code fe54b767c12b31b453a08d76; autobuild/handoff/TWS12/runs/TWS12S06a.verify.json)

Joined: built on the second machine, claude/final-build-tws12-b ed444e6b2a2e08d5900645ebfcb2de44d64042c7 (with the commits below it: b777daec117c47725b6fdd96a154743edfd39e9b, 151382af238d51f3277ec01da1fc6c5fac6510ca), session https://claude.ai/code/session_01LiNex2KWn21AjFsBhrmuy6; taken in on afb7a0563d9b4edd20aa65d4f8740756beec017f


# TWS12S06a · The look switched on, every night again, and clearing

Built on the second machine, on the merge of 411b0034 (S04) with the patch of its review.

## Done when

The last proof, on the final code (e6d2faaa): `bash autobuild/handoff/TWS12/side.sh` with `packages/server-admin/test/` `fleet` `sites` `coverage.test.ts` `gate/gate.test.ts` `overrides/no-record-data.test.ts` `tenant-access` `staff-roles/matrix.test.ts` `lifecycle/alert-rules.test.ts`, `packages/api-contract-admin/test`, `packages/server/test/` `sites` `email/union.test.ts` `isolation/jobs.test.ts` `isolation/sites.test.ts` `procedures/sites.test.ts` `jobs/accounts.test.ts` `notifications` `automations` `background`, `packages/i18n/test`
→ `Test Files 123 passed (123)`, `Tests 2833 passed (2833)`, `side: typecheck exit 0`, `lint exit 0`, `check exit 0`, `side: tests exit 0, static exit 0`.

1. **The look is on** (`packages/server/test/sites/register.test.ts`, `look-job.test.ts`): all four processes have the real look (each is asked which one it has, not only whether), the stand-in only where it is asked for outside production. A false bank page is saved, waits, and gets no private link and no yes; an honest one goes online at the yes alone. `risk-look.test.ts` is unchanged and green.
2. **Every night** (`look-job.test.ts`, the real job): a changed list flags a live site, which is still served, and a challenger, which is not shown any more; both versions of a live, a paused and a stopped site, and then `back` and `resume` are refused; the same codes write nothing, a new one is flagged alone; a site in which nothing is found has no new row. Since the review also every version behind a private link that is still open. 1,100 versions end in 55 slices, each looked at once; a slice ends after 5 seconds; killed in the middle, three runs at once, two companies with a site of one id, an earlier day after a later one; `restricted` and `shut`.
3. **A look that throws**: two of three versions are looked at, the count stands in the row, ids alone in the log; the alert opens and ends after the next good night.
4. **Staff** (`packages/server-admin/test/sites/clear.test.ts`): clearing with an older flag, twice, by two at once, at the same moment as a new flag (20 rounds), for another website's or company's version, without the right; the company's own yes works afterwards and nothing moved by the clearing. `look` with markup, right-to-left marks and a document near the limit of size; the row in the company's log. `endStop` with a version today's lists know, and with a look that throws. The three alerts open, name no text of the company, and end by the event job alone.
5. **The whole way**: flagged at night, cleared, flagged again by a new bad host and by a new look-alike; the cleared finding alone writes nothing.
6. **Time alone never counts against a website** (the extra condition of the chain): a slowed look is waited for at a save, a yes and at night, and nothing is flagged. A look that fails is asked a second time in the same call; then the save or the yes answers `VALIDATION` `look_unfinished`, nothing is saved or online, nothing is flagged, and the next try goes through. A document that alone takes longer than a slice is still looked at. The sentence for the person is `common:websites.look_unfinished`. Nothing ends a look by time: 100 ms is a target measured by hand, no limit.

## Lists that count (for the joining)

| List | Was | Is |
| --- | --- | --- |
| `packages/server-admin/test/fleet/alert-rules.test.ts` (units, and three rows) | 18 | 21 |
| `packages/server-admin/test/lifecycle/alert-rules.test.ts` (units, and the comment) | 29 | 32 |
| `FLEET_RULES` in `fleet/alert-rules.ts`, `fleet/locales/en.json` | | three behind `sites_main_domain`, before `ads_wrong_account` |
| `gate/gate.test.ts`, `overrides/no-record-data.test.ts`, `tenant-access/logged.test.ts`, `api-contract-admin/test/sites.test.ts` | | `staff.sites.look`, `staff.sites.clear` |
| `packages/server/src/jobs/index.ts`, `automations/exceptions.json`, `test/isolation-jobs/sites.ts` | | `sites.look` |
| `notifications/kinds.ts`, `locales/en.json`, `sites/tell-job.ts` | | `site.cleared` on the event `site.version.cleared` |

## Deviations:

- **`register.ts` sets `lookTwice(lookWithin)`**, not `lookWithin` alone: the second try and the word of its own are the chain's extra condition. Both stand in `risk-look.ts`; the limit holds for each try.
- **`risk.ts` got one export, `shownPages`**: the texts and links by page for `staff.sites.look`. The reader of sections is there, and a second one would read a document differently. `hostsOf` of `risk-look.ts` is exported as `siteHosts`.
- **`night-look.ts` beside `look-job.ts`**: the end of a stop needs the look at one version without the job.
- **`staff.sites.look` splits a long text into pieces of 200 characters** and leaves nothing out below 100,000 in all: staff are to read the whole version, because two findings can share a code. It reads only a version that was ever flagged.
- **A flag of the night holds only the new codes**, not all that were found.
- **`packages/api-contract/src/contract/sites.ts`**: a comment with the two codes a caller can get. **`packages/i18n`**: the sentence. No page of a company's websites exists that could show it.
- **`packages/api-contract-admin/test/sites.test.ts`**: "no answer has a field for a page somebody came to" looks for the word `page`. `staff.sites.look` shows the website's own pages; it is taken out of that search and its fields are listed exactly instead.
- **An alert about a look that failed can end and come back while a night is under way**, because the count of the new night begins at 0. That needs a website with more than 20 versions that can come online; it lasts minutes.

- **The time test of S05 (`risk.test.ts`, 250 ms) measures processor time**, and no longer a clock on the wall, which failed by chance beside other work (274, 282 and 512 ms for a text that takes 65 alone). The median of five, as in S05; the bound is unchanged. The change to processor time was made after the review and judged right by an independent reader; the shape of ten readings that reader saw is back to five.

## Changed while it was joined:

Made after the review, on the joined code; for a reader who did not make them.

- `packages/server/test/sites/risk.test.ts`: five readings and their median again, not ten: ten of a slow text can pass the 5,000 ms of a case on a busy machine. Still processor time; the name and the comment say so. The bound of 250 ms is unchanged.
- `docs/DECISIONS.md`: one line about that time test and no longer two. The lines "TWS12 plan: the look", the first of "TWS12S05" and the one of "TWS12S06a" about a look that fails read as if 100 ms were enforced. They now say it is a target. Enforced are 400,000 bytes, 60 looks an hour for new and 60 for saved documents of a site, and a nightly run that begins no new document after 5 s. `docs/THREAT_MODEL.md` and `docs/ARCHITECTURE.md` did not say it and were not changed for it.
- `packages/server/src/sites/risk-look.ts`: a comment only. It spoke of a look "that was cut off"; nothing cuts one off.
- `packages/server-admin/test/sites/clear.test.ts`: the case "online: critical; paused: a warning; ..." timed out once at 5,000 ms. Cause: it was the first to run the jobs of the company that all cases before it share, so it also ran their waiting jobs, over 100: 1.8 of its 2.0 s. The three cases of the alarms that shared that company now have one of their own, made in the same `beforeAll`. Every assertion stays. Alone 2.2 to 2.7 s before, 0.4 s after.
- `packages/server/test/sites/look-job.test.ts` and `packages/server-admin/test/sites/support.ts` (`goLive`): found on the way. "nothing found writes nothing of the site" failed once with `site_waits_for_staff`. Cause: the website's name held a random id, and the real look, which reads names, takes one id in some 2,200 (27 of 60,000) for a brand (`731a`, `750e`). The names now hold a count; the look finds nothing in the names with 0 to 2,999. No assertion changed.

Cases of these files over 2 s alone: one, "1,100 versions of one company end in slices" (`look-job.test.ts`), 7.4 to 7.9 s beside the other files of the step, with its own 60 s from before. "by a yes, by going back or by a resume ... (20 rounds)" (`stop.test.ts`) took 2.3 s beside other files and 1.5 s alone; it has its own 120 s from before.

Proof: `bash autobuild/handoff/TWS12/side.sh packages/server/test/sites packages/server-admin/test/sites` → `Test Files 48 passed (48)`, `Tests 992 passed (992)`, typecheck, lint and check exit 0, `side: tests exit 0, static exit 0`.

## Skipped:

None.

## Used:

- `siteRisk`, `riskFindings`, `lookWithin` (S05); `site_look_note`, `copySiteState` (S01); `changeSite`, `flagVersion`, `YES_HOLDS`, `readSite` (TWS1); `onSite`, `holdSite`, `EndStopError` (S02); `sites.tell` (S02); `defineAlertRule`. No new dependency, no copied file, no migration.

## For the chain session:

- **S10**: `look` gives `findings` with page, section and a cut, or null when today's look fails; `codes` are those of the flags. `endStop` can answer `look_failed`, `clear` `stale` and `not_flagged`.
- **Whoever builds the company's page of websites** shows `common:websites.look_unfinished` for `VALIDATION` `look_unfinished` of `sites.saveVersion` and `sites.approve`.
- **Open from the review, all low**: a company can go up to two days without a nightly look when its hour lies close to midnight UTC; a look that fails twice takes two of the 60 places; `staff.sites.look` can answer very many short pieces and can be cleared while `cut` is true, and it leaves out a page's path and the phone numbers of sections. S10 should say `cut` in plain words beside the button.
- **Deploy**: `SITES_RISK_CHECK` stays empty in production. `AUTH_SECRET` of the client app and the worker has to be the same, or each counts for itself. Without it no version is saved.
- **Cost**: `sites.look` wakes a sleeping dedicated database once a day, because the lists change without anybody writing to it.
