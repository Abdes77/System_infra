# TIMPVHS09 · Documents

## Outcome

Whoever builds the next connector finds how to give it a customer's host or client, and what the gate then guarantees. Every sentence is true of the code as it
stands. You write documents only.

## Read

- the track's section in docs/DECISIONS.md; autobuild/reports/TIMPVHS07.md (`Known limits:`, `Findings:`), TIMPVHS07b.md, TIMPVHS08.md;
  autobuild/reviews/TIMPVH-fable-review.md. Older reports only for a gap
- packages/server/src/connectors/account.ts, registry.ts, oauth/store.ts, oauth/callback.ts (names and signatures as built)
- docs/HOWTO.md "Add a connector", "Add a connector with OAuth"; docs/ARCHITECTURE.md "OAuth connections (track TOAU)"; docs/THREAT_MODEL.md row "OAuth client
  credentials (track TOAU)" and "The workflow gap, until TIMPVH"; docs/BUILD_REPORT.md, the last two track sections (the form)
- autobuild/reviews/TIMPVH-security-reading.md, items 10, 12, 13, 15; TIMPVH-vendor-facts.md

## Owns

docs/HOWTO.md, docs/ARCHITECTURE.md, docs/THREAT_MODEL.md, docs/DECISIONS.md, docs/BUILD_REPORT.md; docs/HUMAN_TODO.md (the line TIMPVH-1 only)

## Do not change

**Texts of other tracks are only added to**: no line of these documents is removed or rewritten (the gate counts removed lines). Where an old sentence is no longer the
whole truth, add one after it that names this track. No code, test, tool or other document.

## Interfaces

- **HOWTO**, new section `## Add a connector whose host belongs to the customer`: when `choices`, when `label` (with `seconds`); what `defineConnector` refuses; `{oauth}`;
  `client: 'connection'`; `platformSecrets`; `tokenBody`; `defaultLifetimeSeconds` and for whom it is wrong; `sources`; that `build` encodes every input; which cases to copy.
  One short example with a made-up vendor. After point 6 of "Add a connector with OAuth" one added sentence that points here.
- **ARCHITECTURE**, new section `## Hosts and clients that belong to a customer (track TIMPVH)`: the path from setting to policy; where the host is checked at start,
  finish, storing, refresh and revoke; what drops a token; who sees which value; the table of answers for a row that no longer fits.
- **THREAT_MODEL**, new section `## Hosts and clients that belong to a customer (track TIMPVH)` (threat, what stops it, the test by case id), and directly after the row
  "OAuth client credentials (track TOAU)" a row that starts `| OAuth client credentials, a client per connection (track TIMPVH) |`. Under "The workflow gap, until TIMPVH" one
  added sentence: closed, by `sources`. **Known limits**, beside those of S07 and the review: sign-ins with a customer's own client are not counted per host, so a tenant can
  try credentials at a vendor's address (12); a moved connection leaves the old grant alive at the vendor (15); a token answer that names another account is not compared
  with the setting (10); a connector that joins three or more inputs, or an input and a
  brace of its own, with nothing between them could still form a placeholder, so `build` never does.
- **DECISIONS**, in the track's section, one line `- TIMPVHS09: ...` per member, naming it: `hosts.account`, `client: 'connection'`, `platformSecrets`, `tokenBody`,
  `defaultLifetimeSeconds`, `ConnectorOperation.sources`; one that the rest TOAUS09 left is closed for clients per connection and that TINT2 finds it built; and **notes for later
  tracks**: TIMPVW ties a read over several slices to the API host and `connectionPin` of its first slice (13); TIMPVS and TIMPVZ decide whether to compare the account named in the
  token answer (10; for Pipedrive's sign-in it is `api_domain`) and to revoke at a move (15); TIMPVS declares Salesforce's six second parts.
- **BUILD_REPORT**, new section `## Final build, track TIMPVH` in the form of the last ones: what was built, the readings of S08 with both readings of a suite that missed its
  time, the independent review with its commits, what was not verified, `Deploy: nothing`, no migration, no frozen clause changed.
- **HUMAN_TODO**: one added line with the id `**TIMPVH-1**`, in the form and place of the lines TIMPV1-1 and on: only the facts whose result is "not reachable" in
  TIMPVH-vendor-facts.md (Salesforce's name rules and revoke address, Pipedrive's rule for company domains, ServiceTitan's status codes, Jobber) are checked by that vendor's
  track before its connector is written; no code of this track rests on them. TIMPVH-T1 to TIMPVH-T4 (the vendors' terms) stand under 12.TIMP-1 since S07:
  leave them as they are and repeat nothing of them.

## Gate note

No code changes, so no full verify. The gate checks the headings and lines above, that no line was removed, the verdict of the independent review, that nothing under
`packages`, `apps`, `tools`, `e2e` changed, and `node tools/verify.mjs --only check`.

## Done when

- the documents have their sections, rows and lines, with the exact headings above
- every name, code and case id in them was looked up in the code, not copied from the plan
- no line of another track's text was removed
- `node tools/verify.mjs --only check` exits 0
- the report lists each document with what was added

## Out of scope

docs/REQUIREMENTS.md, docs/OPEN_QUESTIONS.md, the design documents, the roadmap, docs/README.md.
