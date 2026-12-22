# TADLS11 · review

Two problems found and repaired, one point left open for the live check, one for a later track.

Changed after the full run:

- `packages/ads-wire-linkedin/src/errors.ts` (the two limits have names and are exported; same behaviour)
- `packages/ads-wire-linkedin/src/leads.ts` (`masked`)
- `packages/ads-wire-linkedin/src/notes.ts` (`listLeads`, `leadHook`)
- `packages/ads-wire-linkedin/test/leads.test.ts` (two tests added)
- `docs/DECISIONS.md` (two lines added)

The full `pnpm verify` was not run again (contract, section 1). No fixture changed; the sums in the builder's report still match. No frozen contract file changed in the step, and no file was copied from elsewhere.

## Problems

1. **Medium (personal data), repaired: part of an e-mail address could stand in an error of `listLeads`.** `errors.ts` cuts LinkedIn's text (100 characters for the code, 1,000 for message and field) before `leads.ts` masks it. A cut inside an address takes away the `@`, so the rest was not recognised: a message of 988 characters followed by `marker.person@example.com` gave `… marker.pers`. The last word, or the last run of digits, of a text that reached its limit is now masked too. The new test puts the cut at every place of the address and of the phone number, in code, message and field; it fails without the repair.
2. **Medium (a lead lost later), repaired in the notes: the id of a lead is not unique to one submission.** The leadsync page, "Webhook Deduplication": the URN "is reused for the same member and form combination". `WIRE_NOTES.listLeads` told the reader to know a lead by its id, which would drop the second form of the same person. It now says id and time together, and `WIRE_NOTES.leadHook` says that a known id is no reason to skip a notification. A test holds both.

## Open

- **For TADI:** `docs/design/part-41.md` plans the key of `tenant.ads_lead_receipts` as tenant, account and `external_lead_id`. For LinkedIn that drops a second submission of the same person and form; the time must be part of it. Recorded in `docs/DECISIONS.md`; the design is not changed here.
- **For the live check:** no page shows how an optional question left empty comes back. If its answer has no `answerDetails`, or an empty one, the whole page of leads is class `unknown` on each try, as the builder decided for every unknown form. Nothing is lost in silence, but leads of that account would stop until it is repaired. Try it with a form that has an optional question. Our own forms have none.
- A person's name in an error text of LinkedIn would not be masked (the builder's decision, recorded). No page shows such an error.

Fable owed: TADLS11: second look at the signature check of leadHook and the reading of leads (secrets, personal data)

## Checked

Pages opened: (22 December 2026, `?view=li-lms-2026-11`) https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/leadsync, https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-schema, https://learn.microsoft.com/en-us/linkedin/marketing/lead-sync/lead-sync-api-migration-guide, https://learn.microsoft.com/en-us/linkedin/shared/api-guide/webhook-validation

- Fixtures against the pages: methods, addresses, `q=owner`, the union forms of `owner` and `leadType`, field names, `PHONE_NUMBER`, `ZIP_CODE`, `VISIT_COMPANY_WEBSITE`, 201 with `x-restli-id`, the 401 and 400 texts, `answerDetails` in the samples and `accepted` in the schema. All agree. What no page shows (`PUBLISHED` on creation, `start`, `count` and the form of `submittedAtTimeRange` for leads, `name` in an answer) is marked `confirmed: false`.
- `leadHook.verify`: prefix, raw bytes, lower-case hexadecimal, key and message in the right places, as the webhook page has them; the comparison does not stop early; empty secret, missing or double header, wrong length and wrong types are false. The test signs with `node:crypto`.
- `leadHook.read`: `DELETED`, organization owner, other type, no JSON, very deep JSON; it does not throw.
- `listLeads`: a lead of another account is never given; ids over the safe range; `nextCursor` from the raw rows; the two names joined; no exception text or body in an error. `createLeadForm`: body, order of the questions, refused inputs. `accountOf` reads the account back from all three requests.
- The code moved out of `identities.ts`, `figures.ts` and `ads.ts` behaves as before.

Commands, after the changes:

- `node autobuild/steps/tadl-checks.mjs` with `fixtures listLeadForms createLeadForm listLeads`, `words`, `notes listLeadForms createLeadForm listLeads leadHook`, `scope`, `contract`: each ok, exit 0
- `node autobuild/steps/tadl-checks.mjs tests conformance.test.ts leads.test.ts lead-hook.test.ts`: `KAD14 20 of 28`, `1285 tests passed`, `tadl tests ok`
- `node tools/checks/no-crm-code.mjs`: `no-crm-code ok: 1384 files`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0
