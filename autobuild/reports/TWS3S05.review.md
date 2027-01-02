One problem found and fixed. Changed outside `autobuild/` and `docs/`: `packages/server/src/sites/consent/answers.ts`, and two test files with one case each (`packages/server/test/sites/consent/answers.test.ts`, `answers-order.test.ts`). The orchestrator's gates have to run on this code.

The step and this review changed no frozen contract file, and no path the builder was forbidden. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. "Owns" names the three changed files of the door.

## Found and fixed

**Medium: above the number of refusals, a visitor was left behind that nobody could take back.** `giveAnswer` answered a refusal above the 2,000 an hour before it looked at the ticket. Accept, its reply lost, Back, refuse with the same form then ended at once as "refused", and the visitor of the lost yes stayed without a word. Below the number the same order gives `reused`, which is the place where S06 takes that visitor back. A stranger can fill the number from a few addresses, so this is not only a matter of a busy hour.

Now the ticket is claimed first and the number is looked at after it: other words with a used ticket are asked again there too. Above the number still nothing is written, for the change ends without a commit; what it costs is one transaction for each such refusal.

Two cases, both red before the change: one on `giveAnswer`, one through the site app with Back.

## Left as it is, for the chain session

1. **For S06, low.** "Not asked" whose reply was lost, then the same ticket and the same words with a refusal signal: the browser gets the refusal, rightly, but as a replay (`again`) and not as `reused`. The visitor stays until the hourly pass takes it for a lost twin (S11). S06's brief names the branch `reused` alone; it should also take back the visitor of `visitorToken(site, ticket.command)` where a refusal is a replay.
2. **Low, follows from the spec.** A refusal above the number leaves no claim, since nothing may be written. A yes with the same ticket that was held up on its way and arrives after it is therefore taken as a first answer, and the script sends on by itself when the door says `repeat`. Below the number it is asked again.
3. **Known from the builder's report, and true:** the answers of somebody who has a visitor have no number of their own, so from many addresses each one adds audit rows and proofs, 300 an hour for an address and lane. The brief wants it so. A number for the writes of one visitor would end it.

## What was tried against it, by reading and by the cases that exist

- **A visitor without a yes from Sweden.** The country is worked out again by the server for `unasked`, before anything is stored; an own domain, no header, `XX` and a proxy's header ask. `unasked` is refused under another rule, and another answer under its rule. The place must be a page of a version that may be shown, with the section `consent`. The mode `pages` and the feature off give 403 for every yes.
- **Two visitors with one ticket.** The claim, the token made of the command and the unique hash hold at once and later. A command is good at one site of one company, for the signature holds both.
- **A no into a yes.** A replay reads the row and never makes one; a cookie whose row is gone ends as the refusal; the row is locked before it is changed. The one exception is point 2 above.
- **The cap from one line.** A /48 is held at 9,500 over all sites of a company, before the site's number is touched. A full number takes none from the wider ones. A forged visitor's cookie is answered before anything is counted. `unasked` and a yes count apart.
- **`young`.** One condition, and the rule's value must be that of its line. Without the field nothing differs.
- **What is left to read.** The audit row, the event and the row of `command_log` hold ids and codes. The two lines this step logs name the site or the company and the kind of failure. An error report carries the error's words without the address of a private link, and no error of this step has a token or a landing in its words.

## Every new function, to its callers

- `giveAnswer`, `roomForVisitor`, `roomForRefusal`, `holderOf`, `countryHere`, `consentPages`: `consent/routes.ts` alone.
- `consentGiven`: `giveAnswer` alone. `tokenOf`: `routes.ts` and `visitors.ts`.
- `shownDoc`: `makePage` and `consent/page.ts`; the pages are made as before.
- `consentRoutes`: `apps/site/server/routes/consent.ts`, without laws of its own, and the tests.

The builder's deviations 1 to 9 were checked and hold.

## Run

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/request-path`: before the change 61 files, 1068 tests passed; after it 61 files, 1070 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok`, exit 0 each, on the final code.
- `pnpm test packages/site/test/render/consent.test.tsx tools/kpi/test`: 59 files, 1587 tests passed.

Not run, as the brief says: `pnpm verify` and `KWS9 --gate`. Only read, not run: `tools/kpi/sites/kws9-double.ts`, and the builder's 13 ways of breaking the code on purpose. No browser was used.

## The shared run, by the orchestrator

The whole `pnpm verify` ran from 05:05 to 06:10 UTC on 1 January 2027 and ended with exit 0 (175,233 tests passed, 92 skipped). `KWS9 --gate`, which takes 75 minutes, was cut off after it by the two hours a background command has here. No file outside autobuild/ and docs/ was changed since 05:05 (seen by their times, and no commit), so code 746c3a55d911ff5a is what the verify ran on; only KWS9 was run again.

`KWS9 --gate`, 07:09 to 08:24 UTC: exit 1, "not measured". Every count is on target, for `consent`, `consent-back` and `unasked` too; of (e) a code entered is 1.012 times as slow under load (0.982 to 1.035; at most 1.05), and the interval reaches over the 0.03 the tool asks for, so the tool gives no pass. Its row stays in docs/KPI_LOG.md. Measured again once, whole, on the same code, with nothing else on the machine.

Verify: exit 0, code 746c3a55d911ff5a, 4547 s, 2027-01-01 09:40 UTC, 2 commands of the brief, in more than one run
