# TADFS10 review: Lead forms, leads, hook

## Problems found

1. **Low, fixed.** `src/leads.ts`, `readLead`: a broken campaign, ad set or ad id must not cost the lead, but the id was read with
   `String(id)`. An object with a `toString` member that is no function (`{"toString":1}`) threw, so the whole lead (in `listLeads` the
   whole page) became `unreadable`; a list `["6001"]` was taken for the id `6001`. Now only text or a number counts, everything else is
   null. Test: `test/leads.test.ts`, "an ad that is absent or cannot be read is null and does not cost the lead" (three more values).

No other changes.

## Checked without a finding

- `verify`, read and tried: forged, cut, doubled, folded and upper-case headers, other prefixes, a header as list, prototype names in the
  headers, empty, blank and 5,000,000-character secrets, half characters in the secret, bodies that are no UTF-8. No throw, no false yes.
  HMAC runs over the raw bytes; the comparison looks at all 32 bytes.
- `read`: 1,000,000 leads in one body (4.5 s with writing the test body), deep nesting, `__proto__`, ids that are no digits, bare long
  ids. No throw; only digits come out.
- Errors of `getLead` and `listLeads` hold member names and our own words, no value of a lead.
- Addresses in a form: percent-encoded `@`, wide `@` and slash, direction marks in the host are refused. `webLink` in `src/media.ts` is a
  looser rule for other links, no second copy of this one.
- `nullWhenAbsent` moved out of `getObject`: same behaviour.
- The fixtures of the five operations against the research document; each tag's tests prove their sentence; no test weakened, no stub,
  nothing copied, no frozen contract file changed.

## Notes for later steps (no change here)

- One lead without readable `field_data` makes the whole page of `listLeads` an error (recorded in `docs/DECISIONS.md`). The job of TADI
  should then read the leads it knows by id with `getLead`, or that page stops every later one.
- `listLeads` asks for 200 leads, as Q41.707 says, within the default 1 MiB: about 5 KB a lead. Long answers in non-Latin letters, which
  Meta may escape with six bytes each, could pass that. To be looked at in the live check.

## Commands

- `pnpm test packages/ads-wire-meta`: 24 files, 1,437 tests passed
- `tadf-checks.mjs` `cases s10`, `open s10`, `fixtures all`, `package`, `scope TADFS10`, `drift TADFS10`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- No full `pnpm verify`: no code file outside `packages/ads-wire-meta` was changed (common file, "Reviewers").

Fixture corrections: none

Shared ground changed: none
