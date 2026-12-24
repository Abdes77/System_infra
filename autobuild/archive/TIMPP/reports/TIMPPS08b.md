STATUS: DONE

Nothing had to be repaired: the first round of measuring met every target, with every file read by `readSource`. This step changes no file but this report.

## Done when

**`pnpm verify` exits 0** (run once, in the background, on the tree as it is handed over)

Verify: exit 0
Verify time: 1526.8 s

`Test Files 1635 passed | 26 skipped`, `Tests 65935 passed | 48 skipped`. None of the skipped tests is in the files of this track.

**`crm-exports-run.test.ts` passes unchanged**: `pnpm exec vitest run tools/seed/crm-exports-run.test.ts`: 94 passed, none skipped. That is 14 exports with six titles each (`1a read:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:`, `left out:`) and 10 `wiring:`. The first check of the step in `plan.json`, which counts every title over all the track's test files, exits 0.

**Every noted column is in the profiles**: `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles hubspot pipedrive salesforce zoho-crm jobber google-contacts outlook-contacts vcard` exits 0: "every noted column is there". Without system names the command only prints its usage and exits 2.

**`pnpm exec tsx tools/kpi/crm-exports.ts --print --gate`** exits 0:

KIMP1a:

    hubspot: recognised 100 % (10 of 10), wrong 0, rows 100 % (387 of 387), columns 100 % (123 of 123): met
    pipedrive: recognised 100 % (5 of 5), wrong 0, rows 100 % (220 of 220), columns 100 % (47 of 47): met
    salesforce: recognised 100 % (9 of 9), wrong 0, rows 100 % (259 of 259), columns 100 % (131 of 131): met
    zoho-crm: recognised 100 % (7 of 7), wrong 0, rows 100 % (256 of 256), columns 100 % (131 of 131): met
    jobber: recognised 100 % (1 of 1), wrong 0, rows 100 % (47 of 47), columns 100 % (30 of 30): met
    google-contacts: recognised 100 % (2 of 2), wrong 0, rows 100 % (92 of 92), columns 100 % (106 of 106): met
    outlook-contacts: recognised 100 % (5 of 5), wrong 0, rows 100 % (230 of 230), columns 100 % (338 of 338): met
    vcard: recognised 100 % (1 of 1), wrong 0, rows 100 % (46 of 46), columns 100 % (20 of 20): met
    all: recognised 100 % (40 of 40), wrong 0, rows 100 % (1537 of 1537), columns 100 % (926 of 926): met
    unread: none
    no profile: none

READINGS {"hubspot":{"recognised":100,"wrong":0,"rows":100,"columns":100},"pipedrive":{"recognised":100,"wrong":0,"rows":100,"columns":100},"salesforce":{"recognised":100,"wrong":0,"rows":100,"columns":100},"zoho-crm":{"recognised":100,"wrong":0,"rows":100,"columns":100},"jobber":{"recognised":100,"wrong":0,"rows":100,"columns":100},"google-contacts":{"recognised":100,"wrong":0,"rows":100,"columns":100},"outlook-contacts":{"recognised":100,"wrong":0,"rows":100,"columns":100},"vcard":{"recognised":100,"wrong":0,"rows":100,"columns":100},"all":{"recognised":100,"wrong":0,"rows":100,"columns":100},"unread":[],"noProfile":[]}

These figures say that the profiles agree with our own invented files, whose headers come from the vendor notes and from memory. They do not show that a real export is recognised: no real export file was available.

Rows beside the figure:

| System | Limit of the plan format | Rows the store will refuse (a required field is empty) |
| --- | --- | --- |
| hubspot | ids-joined 4 | 18 (last_name 6, name 6, stage 2, title 4) |
| pipedrive | none | 8 (last_name 2, name 3, title 2, body 1) |
| salesforce | none | 11 (name 5, last_name 2, stage 1, title 2, body 1) |
| zoho-crm | none | 11 (name 5, last_name 2, stage 1, title 2, body 1) |
| jobber | client-rows 2 | 3 (last_name 3) |
| google-contacts | none | 8 (last_name 8) |
| outlook-contacts | none | 20 (last_name 20) |
| vcard | none | 3 (last_name 3) |
| all | ids-joined 4, client-rows 2 | 82 of 1537 (last_name 46, name 19, stage 4, title 10, body 3) |

The 82 rows count as right in `rows`, because they end as values; they still will not become records until something fills the empty field. They are 5.3 % of the invented rows, put there on purpose, so the share says nothing about a real file.

Repaired: nothing. Rounds of measuring: one.

Fixture findings: none.

## The interfaces the brief asks to confirm

- **Every file is read.** 27 files give 41 tables: 25 single files (one table each), and the zips of Salesforce (9 tables) and Zoho CRM (7 tables). `1a read:` holds each table's name, order, headers and cells against the generator's. No difference was found, so no side had to be judged wrong.
- **The way out for unread files** is still in the runner and unused (`unread: none`). That `--gate` fails when one is used is proven by the existing `gate:` case "an unread file" in `tools/kpi/test/crm-exports.test.ts`.
- **No system takes another's table.** `measure` holds every export against all eight profiles: `wrong` is 0. I also tried it harder with a throwaway script, not kept: each of the 41 tables alone against all profiles, and against each foreign profile by itself. All 41 gave the expected answer alone, and no foreign profile fitted any table. The customer's own sheet in `hubspot-en` (`van-service-log`) matches no profile.

## Fault for the chain session

Reported in TIMPPS07b and still there after the second merge; not repaired, because `packages/intake-files` is not this track's. It affects no figure, as no fixture has such an address.

- **Input:** a vCard with `URL:http\://www.acme.example`, the form of old Apple exports.
- **Answer of `readSource`:** the cell `http\://www.acme.example`; the reader's `unescaped` in `packages/intake-files/src/vcard.ts` does not know `\:`. By TIMPPS07b the transform then refuses it as `invalid_url`, and the contact comes without a website.
- **Expected:** `http://www.acme.example`.

Deviations:

- No line was added to `docs/DECISIONS.md` and no test was added: there was no choice to make and nothing to repair.

Use of existing code (rule 14): nothing was built, so nothing was searched.

UI deferred (rule 16): none.

Skipped: none. The reading is not written into the KPI log; that is TIMPPS10.
