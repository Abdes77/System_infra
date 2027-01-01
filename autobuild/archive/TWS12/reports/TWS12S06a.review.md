VERDICT: PASS

Joined: reviewed on the second machine, claude/final-build-tws12-b 4d94fcfd58e27469955a19044dec17fb6d1e896d, session https://claude.ai/code/session_01LiNex2KWn21AjFsBhrmuy6; taken in on c547e60c1ba6e06f1f4edf2e9d5e799fd7ff5c21; put together by hand: docs/DECISIONS.md

# TWS12S06a · review (independent; the work was not seen before)
Two findings repaired, each with a case that was red first. No open fault in sign-in, permissions,
isolation or money. Four small things stay open for the chain session; none blocks.
## The look

- **A way online without a look**, tried by reading every caller and by cases: `back` and `resume` (the
  store refuses a waiting version under the site's lock; the night looks at the live and the previous
  version in every state); the end of a stop (looks first, a failed look keeps the stop); a yes for a
  test (moves no pointer; only a `go_live` yes makes it the site, and that looks again); a version from
  before the check (`lookAgain`); a process without the check (`register.test.ts` asks all four which
  look they have); races of back, resume and endStop with the night (all take the site's row first).
- **FINDING 1, medium, repaired.** A private link shows a version on the web for seven days without a
  yes and can be made again and again; the night did not look at such versions, so one saved before the
  check was on, or before a list changed, stayed reachable. `nextVersions` in look-job.ts now also takes
  every version with a link that is still open. Case in look-job.test.ts: "a version behind a private
  link that is still open is looked at, and the link then opens nothing; an expired link asks no look".
- **One company or one document holding others**: a run is 20 documents or 5 s, then `again`; the sites
  of a company are limited; a look that throws, or codes of another form, are counted and passed; store
  and night use one pattern for codes, and 50 codes fit the flag's 4,000 bytes. Nothing found.
- **The note of a day**: written only from where it was read, under the site's lock, and the platform
  function refuses an earlier day. The lock is held while two short platform calls run; nothing holds a
  platform connection while waiting for a tenant one, so no cycle, and a run holds one connection. Each
  pass of the loop ends, notes, or sees another's note: no endless loop found.
- **Time alone (the chain's condition)**: nothing in `lookWithin`, `lookTwice`, the store or the job
  refuses by time, and no limit was raised. The cases for a save, a yes and the night prove the second
  try, the word `look_unfinished`, that nothing is saved, online or flagged, and that the next try
  works. Judged: proved. `lookTwice` lets nothing through: it answers what the check answers, or throws.

## Clearing, and reading what was found

- Tried: every way to a row `staff_cleared` (one, behind `sites.manage`, in the tenant opened by
  `staffTenantDb`; the trigger refuses every role but staff's); an older flag; a flag at the same moment
  (the triggers order `at` under the site's lock); another website's or company's version (`NOT_FOUND`
  alike); ids in capitals; whether anything moves (one insert, two events, no pointer); what the company
  gets (notice and mail name the website only; its log has ids; the reason stands in `staff_audit`).
  `look`: only versions that were ever flagged, the company's log row before the read, pieces of 200,
  100,000 in all, no half letters. Nothing found.
- **FINDING 2, low, repaired.** The text of `sites_flagged_live` said the version is the one visitors
  see "or a newer one that nobody sees yet"; it can be the one before it or one in a test. Reworded in
  fleet/locales/en.json. Case in clear.test.ts: "the version before the live one waits: critical too,
  and its words name that case".
- The three rules read platform tables only, keep to `tenantIds`, leave closed companies out.

## The two changed tests

- api-contract-admin/test/sites.test.ts: `look` leaves one pattern search and its fields are listed
  exactly instead; all other answers are searched as before. Stricter for `look`, not weaker.
- risk.test.ts: the fastest of ten instead of the median of five, bound unchanged. The statistic is
  looser, what is proved is not: the test as it was at 8c077f8d, run alone, passes on this code. Not
  held to be a weakening. risk-look.test.ts has no difference to 8c077f8d.

## Open, for the chain session

1. Low. The day of a look is the day its run starts: a schedule seconds from midnight UTC can, by a late
   start, leave up to two days between the looks of a company. Seam: the day of the scheduled time.
2. Low. A look that fails twice takes two of the hour's 60 places; only when the look itself is broken.
3. Low, S10. `look` can answer 100,000 pieces of one letter (several MB); staff can clear when `cut` is
   true; `shownPages` shows what the look reads: no path of a page, no phone of a section.
4. Note. DECISIONS and ARCHITECTURE name live, previous and tests for the night: add the open private
   links. A version cleared once is not looked at again at its yes (store.ts), only the next night.

## Ran, and only read

Ran on the final code (`pnpm exec vitest run`): the paths of server-admin and api-contract-admin, 35
files, 1,246 passed; those of server, 58 files, 1,215 passed; look-job.test.ts again after formatting,
22 passed; no time limit hit. `tsc --noEmit` of both packages: 0; biome on the four touched files,
neutral-words, no-crm-code: ok. Only read: store.ts, preview.ts, pages.ts, state-job.ts, risk.ts,
migrations 4504, 4508, 4566, the scheduler, tell-job, the contract, the docs. No verify, no commit.
