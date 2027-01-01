# Spec of track TSHO3: visitors offer their unit with pictures, and a range of its value

Part 56 (`docs/design/part-56.md`; read D13, sections 3 (5607, 5608), 4.2, 5, 12 (A56-49-1) and 13: P5, screens 2 and 8). A visitor describes a unit, adds pictures and gets an answer; the company gets a case. Needs: TWS8 (`storeEntry`, `tenant.site_entries`, the job `sites.entry`, the door of TWS18 with `safePicture`), TBUY2 (`buying_examples`, method v1, `unitSales`; with it TBUY1: `openCase`, the case page, pack section `buying`). Not TSHO1. Migrations 5607 to 5609. Feature keys `showroom.offer_unit`, `showroom.estimate`. Branch `claude/final-build-tsho3`.

Rules that bind every step: `CLAUDE.md`; sections 10, 13 and 14 of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`; one full `pnpm verify` in S14. Texts come from the catalog in every language file, neutral words only. Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- The door (`packages/server/src/sites/door/`): `openDoor`, `DOOR_RULES`, `makeTicket`, `countDoor`; `claimCommand` comes from `@erp/db`. `request.ts` accepts **only** `application/x-www-form-urlencoded`, 65,536 bytes: a picture cannot pass today.
- **The host cuts a request at 4.5 MB** (`docs/security/findings.json`), so the 10 MB of the design cannot arrive in one request.
- `safePicture(bytes, { widths })` (`packages/server/src/images/safe.ts`): JPEG, PNG, WebP, 10 MB, 40 megapixels; gives WebP without metadata.
- `storeSystemAttachment` (`packages/server/src/files/system-file.ts`): a private file with status `scanning`, served only when `clean`. `files.sweep` (`packages/server/src/jobs/file-jobs.ts`) deletes files without `record_id` and `attached_at` after 24 hours.
- TWS8 keeps a `suspect` entry for up to 30 days until a person accepts it; its kinds are a fixed list in migration 4510 and its job makes a lead.
- TBUY1: `openCase(ctx, …)` runs for a person; sources include `website`; at most 20 files of evidence. The pack section `buying` has `profile`, `searchLinks`, `refusalReasons` and **no questions**.
- Part 49, D13: a rounded value still gave away the price of one sale. So rounding alone (D13 of part 56) is not enough: Q56.313.

## Reuse

All of the above; `unitsJobCtx` (part 48), `recordSiteOutcome` (TWS1). No open source package.

## Requirements

**The form**
- **Q56.301 The part `offer_unit`** (feature `showroom.offer_unit`, `packages/site/src/parts/offer_unit/`, variants `steps`, `plain`): one page in four groups. *What*: class, the profile fields of the pack's section `buying` for that class, first use, usage. *Condition*: at most 8 questions. *Pictures*. *Contact*: name (120), e-mail or phone (one is required), postal code, a free text (1,000), and the wish: `sale`, `part_payment`, `consignment`. Another class is a link with `?class=<key>` (`class` in the part's `query`). A wish the company has not switched on is refused.
- **Q56.302 Questions of the pack.** The section `buying` gets the additive member `visitorQuestions`: at most 8 of `{ key, label (language map), kind: 'yes_no' | 'choice' | 'text', options?, classes? }`. Without it there are two neutral ones: "Does everything work?" and "Is there any damage?". Answers are kept as `{ key, value }`; an unknown key or option is refused as TWS8 does.
- **Q56.303 No identifier is asked in public** except one the pack marks for visitors; the answer never says whether the company knows the unit, the person or an earlier case.

**Pictures**
- **Q56.304 The route** `POST /_s/unit-picture`. The door rule gets the additive member `body: 'form' | 'picture'` (default `form`). `picture`: `multipart/form-data` with the door's fields and exactly one file `picture`, counted while it arrives, **at most 4,000,000 bytes**, 20 s; nothing of the file's name is kept. Another type, a second file, too much: refused before anything is decoded. Rule: 60 an hour per address, 2,000 per site, a sum after 24. Its ticket opens this route only.
- **Q56.320 For other tracks** (TSHO16 has a route and a store of its own). `takeVisitorPicture(request, { widths })` in `packages/server/src/sites/door/picture.ts`: reads the one file, checks it, runs `safePicture`; answers `{ pictures: { width, height, bytes, sha256 }[] }` or `{ error: 'too_large' | 'type' | 'broken' | 'busy' }`, **stores nothing** and knows no ticket or tenant. `/_s/unit-picture` is its first user.
- **Q56.305 Large pictures.** The script of the part makes a picture smaller before it is sent (longest side 2,560 points, JPEG), one after another, with progress and *Remove*; files of up to 10 MB may be chosen. Without a script the page after *Send* offers one picture at a time by an ordinary form until 12 are there, for 60 minutes, and says the limit; its ticket names the entry, and the picture joins the entry, or the case if it is open already.
- **Q56.306 What is kept.** `safePicture` with widths 480 and 2,048 (`busy` answers 503 and "try again"); the larger one goes to `storeSystemAttachment`, the smaller one back to the page only. The page shows it as a `blob:` address; the part `offer_unit` therefore asks for `img-src blob:` where the parts name their sources (TWS1S08), for its own pages and its frame and nowhere else. 5607 `tenant.showroom_uploads` as in the design, with `site_id`, `entry_id` null and `sha256`; at most 12 rows a ticket, counted under a lock; the same picture twice is one row. Never `site_images`; no route gives an upload back.
- **Q56.307 *Remove*** `POST /_s/unit-picture/remove` with ticket and upload id: only an upload of this ticket, not after *Send*. Unused uploads go after a day by the job `showroom.uploads.clean` (feature `core`).
- **Q56.308 Files that wait.** At *Send* the uploads get the entry and `tenant.file_objects.attached_at` is set in the same change (the sweep spares them). They are released when the entry is discarded, erased or fails for good, and claimed by the case when it is opened. Only `packages/server/src/showroom/offer/files.ts` does this. A picture the scan refuses never reaches the case; the case says "1 picture was refused".

**Sending**
- **Q56.309 Send** `POST /_s/offer-unit`: door rule 10 an hour per address, 1,000 per site, a sum after 5. One change: `claimCommand`, `storeEntry` with the kind `offer_unit` and the keys of the answers, the uploads, the estimate if there is one, the job. A repeat gives the same page. Migration 5609 widens the kind check of `tenant.site_entries`. With `siteMode` `presentation` the part shows only its text.
- **Q56.310 The job** `showroom.offer_unit { entryId }`, once per entry, whatever is killed: finds or makes the contact by TWS8's rules (nothing of an existing contact changes; "address not proven" stands on the case), then `openCase` with kind `purchase`, `part_payment` or `consignment`, source `website`, the profile, the answers as a note in the company's language, the pictures as evidence, `contact_permission` `unknown`, and `intake` key `site-entry:<entryId>`; then `recordSiteOutcome` (`via: 'form'`, `kind: 'lead'`, the case as its record) and the entry `done`. A suspect entry makes nothing until `sites.entries.accept`, which queues this job by the kind. TWS8 gets a register `defineEntryKind({ kind, job, erase })` in place of the fixed way to a lead.
- **Q56.311 `openCase` from a job.** TBUY1 builds it (Q49.39, TBUY1S20); this track calls it and adds only what the merged code lacks. `openCaseInJob(c, input)` in `packages/server/src/buying/cases.ts` with `c` of `unitsJobCtx`: the same input and code as `openCase` behind the check of the person's rights, for any job of any module: `source` `website` or `partner`, the caller's own `intake` key (called again: the same case, `repeated: true`), and `evidence`, at most 20 ids of files made by `storeSystemAttachment`, claimed in the same change also while they are scanned. It answers `{ caseId, repeated }`; a warning such as `identifier_in_other_case` stands on the case only.

**The range**
- **Q56.312 Who turns it on.** Settings of `config.edit.data`, module settings `showroom.estimate`: `on` (false), `reduction_bp` (0 to 5,000, default 1,000). While `showroom.estimate` or `on` is off nothing is computed.
- **Q56.313 `publicEstimate(db, subject)`** in `packages/server/src/buying/public.ts` → `{ low, high, currency } | null`. The only public reader of sales; it never says why there is none. Pure rule `publicRange` in `packages/buying/src/public-range.ts`:
  1. The subject is made coarse: first use to the year, usage to steps of 10 % of the class's usual yearly usage.
  2. Sales are those of part 49's method v1 closed **before the present calendar week** (UTC); which are used depends on class and keys alone.
  3. At least 20 used sales, confidence `high` or `medium`, else null.
  4. Each end is the **mean of the five adjusted prices nearest to** the weighted 20 % and 80 % points; no sale is in both ends.
  5. Less the reduction, then outwards to steps of 2 % of the middle, the step itself rounded to 1, 2 or 5 times a power of ten.
  Not for `consignment`.
- **Q56.314 How often.** `countDoor`: 5 answers per address and day and 200 per company and day; above it, and for a sender the door marks suspect, null without a word. The range is computed in the change of *Send* and stored in 5608 `tenant.showroom_estimates` (one per entry); a repeat shows the stored one. There is no route that gives a range without a sent form.
- **Q56.315 What the visitor sees.** With a range: "Between X and Y", "This is not a binding offer", "We look at the unit first". Without: "We will get back to you with a price". The page is `no-store`; the range is in no log, event, audit row or mail.

- **Q56.321 In another website** (TSHO9). The line `offer_unit` in `EMBED_KINDS` (`packages/server/src/showroom/embeds/kinds.ts`), added by whichever of the two tracks merges second. The frame shows **the whole form, with pictures**, as on the company's own site. It rests on TSHO9's Q56.904 to Q56.906, Q56.915 and Q56.916: our own address, only on the addresses the company named, no cookie, the same door rules, tickets and counters (the door needs no change: a frame sends our own origin, and the ticket travels in a field). Every sending goes below `/_s/embed/<key>/`: `offer-unit`, `unit-picture`, `unit-picture/remove`, each the same handler with its answers drawn in the frame (the door's question, errors, the page after with or without a range, the page for one picture at a time). `?class=` stays in the frame. Nothing of it reaches the page around but the height. Its place is that of the site's page with the part `offer_unit`; without such a page: `what_not_available`.

**For the company**
- **Q56.316 Units offered to us.** Panel `offered` on the case (part 49's page) by `showroom.offered.get { caseId }` (read; the case is read first with the caller's own store): answers with their questions as they were asked, pictures through the ordinary signed file route, their state while they are scanned, the range that was told and when, "address not proven". The range is shown to whoever may read the case: a visitor knows it too.
- **Q56.317 The section** *Units offered to us* on `/settings/showroom`: switch, reduction, the wishes. TSHO1 makes that page; if this track is first, S11 makes it, and `showroom.settings.get`, `.set`, with this section only.
- **Q56.318 Erasing and the end.** The eraser of the kind empties answers, estimate and uploads; an entry that was discarded is deleted by TWS8's rule with its files. 5607 has restore kind `transient`, 5608 `keep`.
- **Q56.319 Screens**: every state, from 360 points, both directions, WCAG 2.2 AA; no line in `autobuild/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO18 2,000 generated sales histories, 5 answers a day for 30 days by an attacker who knows the method, the profiles, the days and the asked prices, tries differences between days, each end as a guess, and a regression: a sale found within 2 %, and again when only that price is changed four times | 0 | `node tools/kpi/showroom.mjs --only KSHO18 --gate` |
| 2,000 sendings with kills, repeats, late scans: entries without a case; two cases; files lost or left | 0; 0; 0 | `pnpm test packages/server/test/showroom/offer-unit.test.ts` |
| 300 broken or hostile files sent: process stopped; stored as anything but WebP | 0; 0 | `pnpm test packages/server/test/showroom/unit-picture.test.ts` |
| K1, K2, K4 | 0 leaks; 100 %; 0 failed requests | `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4` |

If KSHO18 is missed, `publicEstimate` answers null for everybody and the track ends without the range; the target is not lowered.

## What changes for people using the app

Nothing: the keys are off, and the range is off a second time until an admin turns it on.

## Independent review

S13, on **Fable at high effort** (`COORDINATION.md` section 13; design section 5): `publicEstimate` with an attack of the reviewer's own, the picture route, files between strangers and the case, `openCaseInJob`.

## Frozen clauses changed

`docs/contracts/tenancy.md`: two tables and the widened kind of `site_entries`. `docs/THREAT_MODEL.md`: a stranger sends files; a figure made of sales leaves the company.

## Owns, and shared files

Owns `packages/site/src/parts/offer_unit/**`, `packages/server/src/showroom/offer/**`, `packages/server/src/buying/public.ts`, `packages/buying/src/public-range.ts`, `sites/door/picture.ts`, `apps/site/server/routes/{unit-picture,offer-unit}.ts`, 5607 to 5609. Additive in others' files: `door/request.ts`, `door/rules.ts` (TWS18), `sites/entries` (TWS8), `buying/cases.ts` (TBUY1), `packages/industry-packs/src/sections/buying.ts`. One line each: the shared files of design section 11. `tools/kpi/showroom.mjs` and the suite `showroom` in `tools/accept/suites.json` are made here if no other track has.

## Browser time

At most 60 seconds: offer a unit 24 (with and without a script), panel 14, settings section 10.

## Out of scope

Mails to the visitor; a price from the market; reading papers or pictures by AI; private sellers on the marketplace (TSHO16).

## Decisions taken by default

- The range is told once, on the page after *Send*, never by mail.
- The reduction starts at 10 %.

## Screens

| Screen | Procedures | Step | Test |
| --- | --- | --- | --- |
| P5 Offer us yours, and the page after it | the part `offer_unit`, three routes | S10 | `e2e/showroom-offer-unit.spec.ts` |
| 8 Units offered to us (`BlockDetail`), panel on the case | `showroom.offered.get` | S11 | `e2e/offered-units.spec.ts` |
| 2 Settings: showroom, its section | `showroom.settings.get`, `.set` | S11 | component tests; `e2e/showroom-settings.spec.ts` |

## Step outline

Order: S01, S02; then side by side S03 with S04, S05 with S06, and S07; S08; S09, S10; S11; S12 to S14 last.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO3S01 | Tables, keys, kinds of entries | build | 5607 to 5609, `defineEntryKind`, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q56.306, Q56.309, Q56.314, Q56.318 |
| TSHO3S02 | The door takes a picture | build | `body: 'picture'`, limits while it arrives, `takeVisitorPicture`, driver. `packages/server/test/sites/door` | opus, high | opus, high | Q56.304, Q56.320 |
| TSHO3S03 | Pictures one by one | build | Both routes, `safePicture`, 12 a ticket. `unit-picture.test.ts` | opus, high | opus, high | Q56.304, Q56.306, Q56.307 |
| TSHO3S04 | Files that wait | build | `offer/files.ts`, cleaning, a refused scan. `offer-files.test.ts` | opus, high | opus, high | Q56.307, Q56.308 |
| TSHO3S05 | The public range, pure | build | `publicRange`, generator and attacker of KSHO18. `node tools/kpi/showroom.mjs --only KSHO18 --gate` | opus, high | opus, high | Q56.313 |
| TSHO3S06 | The range on the server | build | `publicEstimate`, settings, counts. `estimate.test.ts` | opus, high | opus, high | Q56.312, Q56.313, Q56.314 |
| TSHO3S07 | A case from a job | build | `openCaseInJob`, the job, kills, suspect entries. `offer-unit.test.ts` | opus, high | opus, high | Q56.310, Q56.311 |
| TSHO3S08 | Send | build | The route, one change, repeats, the page after. The same suite | opus, high | opus, high | Q56.309, Q56.314, Q56.315 |
| TSHO3S09 | The part and its questions | build | `visitorQuestions`, `offer_unit`, without a script; the form in a frame when TSHO9 is merged, else TSHO9 adds it. `pnpm test packages/site packages/industry-packs`, `offer-embed.test.ts` | sonnet, medium | opus, high | Q56.301 to Q56.303, Q56.319, Q56.321 |
| TSHO3S10 | Making smaller, progress, the whole way | build | Client module, script size. `e2e/showroom-offer-unit.spec.ts` | opus, high | opus, high | Q56.305, Q56.315, Q56.319 |
| TSHO3S11 | Screens of the company | build | Panel and settings section. Component tests, `e2e/offered-units.spec.ts` | sonnet, medium | opus, high | Q56.316, Q56.317, Q56.319 |
| TSHO3S12 | Attack and failure cases | test | A ticket of another route, upload ids of others, another company's entry, 200 pictures at once, a kill at each point, key off while a form is open, `openCaseInJob` with a class of another pack; in a frame: an address that is not named (not shown), the form and a picture sent from another origin (403, nothing stored), a used ticket sent again (the first answer, one entry); all KPIs | opus, high | opus, high | all |
| TSHO3S13 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO3S13` | opus, high | **fable, high** | all |
| TSHO3S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,showroom --strict`; `docs/HOWTO.md` (a kind of entry; questions for visitors), `docs/RUNBOOK.md` (pictures do not arrive), `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
