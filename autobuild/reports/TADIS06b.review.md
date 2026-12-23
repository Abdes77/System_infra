# Review of TADIS06b: leads of Google and TikTok

One problem found and repaired, in a test. The product code is right and unchanged by this review.

## Found and changed

1. **Should: the check "nothing lost" of `wires.test.ts` could miss a lost answer.** It took an answer as kept when it was
   any part of the record's name, when its digits ended the phone number (`7 days` beside a number ending in 7), or when it
   equalled a member that another answer had filled. No lead of today's wire fixtures was hidden by it, but a later fixture
   or a change of `mapLead` could have been. Now each place of the result counts for one answer, only a value written as a
   number can be the phone, and only a question for a name can be in the name. A new test plants such losses and
   sees that they are found.
2. **Minor, same file.** "Fill the members of the known questions" looked at name and e-mail only; it now also looks at
   `postal_code`, `city` and `message`. The phone stays out, and a comment now says why: the numbers of TikTok's wire fixture
   have the area code 555, which `libphonenumber-js` calls invalid, so they stay in `left` under their question, as Q41.1626
   asks. The step's report does not mention this.

## Compared, no change needed

- `LEAD_RULES`, cell by cell with `src/leads.ts`, `src/lead-hook.ts` and `WIRE_NOTES` of both wires.
  - Google: a read covers the account (`formId` may be null); `from` becomes a whole day of the account's zone; 60 days kept;
    a page token that comes back is an error of the wire itself, so `sameCursor` null; the bell names a form, its ids are
    unconfirmed (OP21); `message` is refused by `createLeadForm`; the click id is `gclid`.
  - TikTok: a read needs a form; the wire filters by `from` over a file with all leads; no time of keeping is named, so 90 days
    stays unconfirmed; the same cursor means wait; an error of a task means start again with null; repeats are dropped by lead
    id; the bell's signature is unconfirmed, so no bell; the file has no click id. The wire has no operation that makes forms.
- `work_phone` in `field-names.json`: the wire makes the names of Google's questions lower case, so `WORK_PHONE` arrives like this.
  Its DECISIONS line says that no wire fixture confirms it.
- The 14 cases each of `google.json` and `tiktok.json`, read against the rules in `read.ts`: `expect` is right in all.
  All Google cases have no ad group and no ad, as the brief asks; the wire's lead that has both runs in `wires.test.ts`.
- The changes outside "Owns" (`read.ts`, `fixtures.test.ts`, `binding.test.ts`, `FINDINGS.md`) are named in the report. None
  loosens a check; `binding.test.ts` now covers `allows` too.
- No frozen contract file, `meta.json`, `linkedin.json` or attack case was changed. No file was copied, so `THIRD_PARTY.md` needs
  no row. No value of a real person, no secret.

## Run

- `pnpm test packages/server/test/advertising/leads` before the change: 15 files, 665 tests passed.
- After it, the three files of "Done when" and `rules.test.ts`: 4 files, 190 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node autobuild/steps/tadi-checks.mjs needs tadg tadt` and `scope TADIS06b`: ok.
- `pnpm verify` was not run: the brief forbids it to the reviewer.

Changed after the full run:
- `packages/server/test/advertising/leads/fixtures/wires.test.ts`
