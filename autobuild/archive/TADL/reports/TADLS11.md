STATUS: DONE

# TADLS11 · Lead forms, leads, notification

Verify: exit 0 in 1558 s (1449 test files, 52070 tests)

This is the second full run. The first ended with 1: one test of another track failed (`packages/server/test/isolation/oauth.test.ts`, "TOAU attack 10"). It passes alone (22 of 22, three times) and most likely has
the cause of TADL-F1; it is recorded as TADL-F2 in `autobuild/FINDINGS.md`. No code changed between the two runs.

Fable owed: TADLS11: second look at the signature check of leadHook and the reading of leads (secrets, personal data)

Rule 14: no new search. Used from the table `## What this package reuses`: the row "SHA-256, HMAC, hex" (`@noble/hashes` 2.4.0, MIT: `hmac`, `sha256`, `bytesToHex`, `utf8ToBytes`, `concatBytes`) and the row "Constant-time comparison" (nothing to reuse, so the short loop it describes). Nothing copied, no package added.

Fixtures first: written from the vendor's pages by 09:24:46 UTC on 22 December 2026, before any change in `src`. The sums were taken then and still match.

```
af418be2b5e34076f12e483a57d4e2fabce0075c8594a6b436e29b6bdf07a019  packages/ads-wire-linkedin/test/fixtures/createLeadForm/answer.json
ebfdb0ce7ff5fe9c280b9f5c5234963d3b1410c2326057bd214377b41fc54bcf  packages/ads-wire-linkedin/test/fixtures/createLeadForm/build-order.json
b8201d2966303a11a7db9d4af8a3ab06a230330dfda1f41cfa239d7d8b9c7bb1  packages/ads-wire-linkedin/test/fixtures/createLeadForm/build.json
7eddcc808b17794b84983c20742ac437db3af74fdd2ff96f02165caa0e3eecb4  packages/ads-wire-linkedin/test/fixtures/createLeadForm/error-invalid.json
d8aa067b4360b6cc5fa86d103c89af3a3c2365e92d0851c0cb2a8a730adf2dec  packages/ads-wire-linkedin/test/fixtures/createLeadForm/error.json
553a69551cd81959680ef08e7278d8942e33a414d5d78421741308ac9fc40301  packages/ads-wire-linkedin/test/fixtures/listLeadForms/answer.json
dc3d764427d1800337e5fad2d501f6bfcba29ddfc460db16cdc1ae03ce43d428  packages/ads-wire-linkedin/test/fixtures/listLeadForms/build-next.json
6ca05ccf2faeb8e99f57e80859b21067cecc2704df0dac1e1a08e27fc475b52c  packages/ads-wire-linkedin/test/fixtures/listLeadForms/build.json
ba9592b4aeafd71a91ede77ad0513b1a81d6ba7f1e5be8b9d7d461c6c760ea13  packages/ads-wire-linkedin/test/fixtures/listLeadForms/error.json
312ce44c400acf58a9b19a42478e18b017d6a3e9e3cdfe0a99ff94dbce273ceb  packages/ads-wire-linkedin/test/fixtures/listLeads/answer-named.json
ad20d42b5061e77783811079edc609a71c8e2ef8d1c353986a9bdc4d05af1b2a  packages/ads-wire-linkedin/test/fixtures/listLeads/answer-other-form.json
76b76fc69a50b4bde12badc8f7b71a2a24fe8c561cf3d62e14273b70a6fe91f1  packages/ads-wire-linkedin/test/fixtures/listLeads/answer-test-lead.json
8081814ca1c0ba634c68cc298f53c068d742a3440a3ef6e9b52f4d9472f08c63  packages/ads-wire-linkedin/test/fixtures/listLeads/answer.json
3ee5b263f019234855f5fb1dc85fa1ae5a795232161d54c2891119534a91095b  packages/ads-wire-linkedin/test/fixtures/listLeads/build-next.json
049984f812e8d3e2a098c861bce131d17070f1438a957a5a3f33f094f0ce3d1e  packages/ads-wire-linkedin/test/fixtures/listLeads/build.json
4f08ac882aa1f16b24fbbe72de41a74b743e9c1584109f873f391e88ef07f5a8  packages/ads-wire-linkedin/test/fixtures/listLeads/error.json
```

Fixtures changed: none.

## Done when

- `node autobuild/steps/tadl-checks.mjs fixtures listLeadForms createLeadForm listLeads`: `tadl fixtures ok`; `words`: `tadl words ok`; `notes listLeadForms createLeadForm listLeads leadHook`: `tadl notes ok`
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts leads.test.ts lead-hook.test.ts`: `KAD14 20 of 28`, `1283 tests passed`, `tadl tests ok`
  - The signature is made with `node:crypto`. Every single changed byte of the body and every single changed character of the header is refused, and so is another secret, an empty one, a missing header or a wrong length.
  - A marker e-mail and phone stand in answers broken in 18 ways, in an answer cut at every position, and in the message, code and field of LinkedIn's own errors. Neither is in any error.
  - 25 deliberate faults were put into the new code. 24 were caught. The other, the check of the signature's characters removed, changes nothing: the comparison refuses those texts too. All files were put back before the full run.
- `scope`: `tadl scope ok`; `contract`: `tadl contract ok`; `node tools/checks/no-crm-code.mjs`: `no-crm-code ok: 1384 files`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
- `node autobuild/steps/tadl-checks.mjs save TADLS11`: the `Verify:` line above, then `tadl save ok`. 46 tests of the whole repository are skipped; none of them is in this package.

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) marketing/lead-sync/leadsync, marketing/lead-sync/lead-sync-schema, marketing/lead-sync/lead-sync-api-migration-guide, shared/api-guide/webhook-validation (all under https://learn.microsoft.com/en-us/linkedin/).

## For the reviewer and later steps

- **A trap for whoever builds the answer to LinkedIn's challenge.** The answer signs the code with the same secret as the notifications. If it signed any code, a stranger could send `hmacsha256=<forged body>` as the code and
  get a valid signature. Only a code that is a UUID may be answered. A test shows the attack; `WIRE_NOTES.leadHook` says it.
- Not confirmed by any page, and marked so: `PUBLISHED` on creation; `start`, `count` and the form of `submittedAtTimeRange` for leads; `name` in an answer. Without `name`, the fields even of our own forms come as `question_<id>`. Nothing was tried against LinkedIn.
- No page names the order of the leads. The reader should ask again from a little before its last time and know a lead by its id.
- A `leadAction` that is neither `CREATED` nor `DELETED` is read as an arrival: the lead is only fetched, so nothing is lost.

Deviations:

- One lead that cannot be read, or that names another account or none, makes the whole answer class `unknown`. The brief does not say what happens then. In `docs/DECISIONS.md`.
- `listLeads` masks in LinkedIn's own error text whatever looks like an e-mail address or a phone number. A person's name there would not be recognised; no page shows an error that quotes a lead. In `docs/DECISIONS.md`.
- `listLeadForms` and `listLeads` set `maxResponseBytes` 8,388,608, which the brief does not name: 100 leads with long answers can pass the gate's default. In `docs/DECISIONS.md`.
- `verify` also refuses the header sent twice in two spellings. In `docs/DECISIONS.md`.
- Small changes in files of earlier steps, with the same behaviour apart from one message:
  - `startOf` moved from `identities.ts` to `json.ts`; its message is now "The cursor is not a number".
  - `MAX_RESPONSE` moved from `figures.ts` to `request.ts`.
  - `webAddress` was taken out of `landingPage` in `ads.ts`, for the two addresses of a form.
  - `days.ts` has the new `instantOf`; `ids.ts` has the new `versionedFormIdOf` and the kind `leadGenForm`.
- `vendor/words.json` did not change: no new value holds a word the check refuses.
- The step is over the contract's guide of about 770 lines: 1,014 lines of fixtures, 537 of tests, 327 in the two new source files.

Skipped: none. Nothing was sent to LinkedIn's API.
