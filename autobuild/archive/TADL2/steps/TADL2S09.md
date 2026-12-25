# TADL2S09 · [free since TADH is in main] The door's entries (isolation)

- **[free since 24 December 2026]** TADH is in `main` (pull request 184) and merged in here; this step needs nothing of TADS, TADM or TADR. It runs before
  TADL2S05, so nobody corrected its names: where a name or path differs, the merged code is the truth, with a line in docs/DECISIONS.md.
  Read at main 60cd040ec: `reach.ts` holds an entry for one picture (`LINKEDIN_IMAGE`, `GET`, bare) and `request.ts` holds `DELETE` in `RESTLI_METHODS`;
  no entry for `campaignConversions` was found. Judge each with its attack test.
  The report also lists every `build*` fixture the door refuses for a managed row, with the reason (asked by the chain session), as TADG did for Google.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1586 Q41.1509`

## Outcome

The door lets out exactly the new requests of the binding, for an account's own objects, and nothing beside them.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- autobuild/SPEC.md, "The door's entries" and the table of B1 about `reach.ts`
- `advertising/transport/{reach,request,accounts}.ts` and their tests; docs/DECISIONS.md, lines of TADHS16c and TADHS16d
- packages/server/test/advertising/platforms/linkedin/cases/attacks.json

## Owns

- `transport/{reach,request}.ts` (and `accounts.ts`, for the rule of `DELETE` or an id of these requests that is not
  read there), their tests: lines for `linkedin`
- packages/server/test/advertising/platforms/linkedin/door.test.ts

## Do not change

- every other platform's table; `index.ts`, `managed.ts`, `pacing.ts`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- **TADH may have built these entries (its step TADHS16d), or left them to us. First run the attack tests against the
  merged door; build only what is missing.** The report says for each entry `there` or `built`.
- `reach.ts`: `images/<urn of one image>`: `GET` only, only `vouched`. `campaignConversions/(campaign:<urn of a
  sponsoredCampaign>,conversion:<urn of an llaPartnerConversion>)`: `PUT` only, only `vouched`, exactly these two
  members in this order.
- `request.ts`: `DELETE: 'DELETE'` in `RESTLI_METHODS`.
- **`organizationsLookup` is never let out for a managed row**, vouched or not: a test stays for it. Discovery with the
  tenant's own sign-in sends it (`sendDiscovery`); a test shows that it passes there.
- **`DELETE` is let out only for one group, one LinkedIn campaign or one creative, for managed and connected rows
  alike**, never for `adAccounts/{id}`. `reach.ts` sees managed rows only, and its LinkedIn pattern did not look at the
  method (at `783d0a829`): so the rule stands in `request.ts` or `accounts.ts`.
- The ids in the path of a tie **and** in its body are read by `accounts.ts` and must all be in `objects`; a body with
  other ids than the path is refused.
- **Every test that runs requests through the door runs both `checkAccount` and `staysInAccount`**, for a managed and
  for a connected row.
- Every request of the wire and of the seven extras is held against both looks: a table of 28 and seven, with what each
  answers.

From the review of S01: `attacks-158` and `159` need the door to compare the picture in the address of an upload with the id it was passed. At `783d0a829` it only asks
that some id is passed. Check what the merged door does; build the comparison when it is missing, with its attack test.

From the chain session, 23 December 2026 (TADH's attack step, `autobuild/reports/TADHS16.md`): `reach.ts` is a closed list for managed rows. Hold every path and header
of the wire, of the seven extras and of the binding against the merged list, by a test over all their `build*` fixtures; a refused one that the binding sends for a
managed row is added in `reach.ts` in this step. Every request on a managed row has `objects`. The search for audiences (`audienceMatchingSegments`) stays refused:
audiences are out of scope for this track.

## Done when

- `casesFor('TADL2S09')` pass: another tenant's picture under the same manager; a `PUT`; a URN of another kind; one more
  segment; a foreign LinkedIn campaign or rule; other ids in the body; a list; `GET` and `DELETE` of a tie; every other
  pair of method and header; `DELETE` of an account, managed and connected
- each request of the binding passes for its own row; the table is complete
- the cases of the other four platforms pass unchanged
- `pnpm test packages/server/test/advertising/transport` passes, and the step's own tests
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Already there:`) and the three `--only` phases pass; last,
  builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Pacing, tokens.

## Review

By an agent that did not see the work. **Fable reads first and only writes findings** (contract section 4;
`autobuild/reports/TADL2S09.fable.md`); this reviewer, on Opus, high, tries each finding, writes its test and repairs
it. The question of both, isolation: with our manager's credential, reach an object of tenant B through one of these
entries. Try encodings, case, double members, a second URN in one segment.
