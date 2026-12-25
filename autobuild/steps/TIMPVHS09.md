# TIMPVHS09 · Documents

## Outcome

Whoever builds the next connector finds how to give it a customer's host or client, and what the gate then guarantees. Every sentence is true of the code as it
stands. You write documents only.

## Read

- the track's section in docs/DECISIONS.md; autobuild/reports/TIMPVHS04c.md and TIMPVHS07.md (`Known limits:`), TIMPVHS07.md also `Findings:`, TIMPVHS07b.md, TIMPVHS08.md with its three corrections in TIMPVHS08.review.md (the review counts), the `.review.md` of S04c and S07;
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
  `client: 'connection'`; `platformSecrets`: its form exactly as `cleanable` and `oneHoldsAnother` in registry.ts have it now (S04c's review and S07 added refusals), only fixed hosts written as full names or `choices` (S07b), no typed text straight before a placeholder, and never beside a secret a person types other than the connection's own client; `tokenBody`; `defaultLifetimeSeconds`: name it when a vendor may leave the lifetime out, with the shortest time a customer can set there, and for whom it is wrong; `sources`; that `build` encodes every input, and the rule on `{{` and `{secret:`, cursors included; which cases to copy.
  One short example with a made-up vendor. After point 6 of "Add a connector with OAuth" one added sentence that points here.
- **ARCHITECTURE**, new section `## Hosts and clients that belong to a customer (track TIMPVH)`: the path from setting to policy; where the host is checked at start,
  finish, storing, refresh and revoke; what drops a token; who sees which value; the table of answers for a row that no longer fits.
- **THREAT_MODEL**, new section `## Hosts and clients that belong to a customer (track TIMPVH)` (threat, what stops it, the test by case id), and directly after the row
  "OAuth client credentials (track TOAU)" a row that starts `| OAuth client credentials, a client per connection (track TIMPVH) |`. Under "The workflow gap, until TIMPVH" one
  added sentence: closed, by `sources`. **Known limits**, beside those of S07 and the review: sign-ins with a customer's own client are not counted per host, so a tenant can
  try credentials at a vendor's address (12); a moved connection leaves the old grant alive at the vendor (15); a token answer that names another account is not compared
  with the setting (10); a connector that joins three or more inputs, or an input and a
  brace of its own, with nothing between them could still form a placeholder, so `build` never does. **From the reading before S04a, one short sentence each, looked up in the code first:**
  - a connector without `defaultLifetimeSeconds`: a refresh answer with neither a lifetime nor a new refresh token, or a `client_credentials` answer without a lifetime, gives a token without an end that is never renewed; a useless
    `expires_in` refuses the whole answer, also when the vendor has rotated the refresh token
  - one token answer that is no OAuth answer (HTML, empty, a redirect, a 409) counts as a refusal: the code flow then needs a new sign-in, client credentials wait 15 minutes, an import stops as `signed_out`
  - a token answer that was lost (timeout, broken connection) after the vendor rotated the refresh token: later tries end in `invalid_grant`
  - a token answer with more than 100 scopes is an error, not a refusal: nothing is stored or marked
  - `callConnector` does not ask for a new token after a `401`: a token that dies before its assumed end fails every call until then
  - a token answer over 64 KiB is `response_too_large`: not held back for 15 minutes, and an import reports `too_large`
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
- **From the reviews of S03:** docs/ARCHITECTURE.md says `platform.oauth_states` holds one sealed box; there are two now: add a sentence after that one (no line of another track goes). Known limit, finding F1 of the independent review, accepted in S07b: a state without the
  second box is still taken for fixed hosts (it was for the deploy). THREAT_MODEL and the track's section name it, what it leaves open, and how it is ended after the release.
  Take the wording from "After the repairs" in autobuild/reviews/TIMPVH-fable-review.md, which corrects S07b's DECISIONS line in two points (a `- TIMPVHS09:` line says so): (1) a stripped state whose plain `connection_id` a writer of the table points at another fixed-host connection of the tenant passes too, with nothing
  made again; with the same connector the tokens then land in a connection the person did not start from. (2) `created_at` from `oauth_state_take` does not end it, since that writer writes that column too; what ends it is `withState` of `oauth-golden.test.ts` sealing the second box and `targetFits` refusing `null`. The head comment of
  `oauth/start.ts` and the one at `targetFits` promise more than that: name both places in the report under `Seen:` and do not change code (the reviewed commit is fixed).
- **From the second review of S04a:** known limit and a line in docs/HOWTO.md for whoever writes the first connector with `client: 'connection'`: the client id is cleaned from every answer, as
  design 6.2 asks, so a short numeric id also blanks numbers that contain it; that connector's track decides whether the id needs hiding.
- **From the second review of S04b (S04c):** ARCHITECTURE says why nothing a tenant types is in one map of the gate with a platform value, and why the platform's values are cleaned in a pass of their own, first. THREAT_MODEL has
  the threat "a tenant reads the platform's value from the way it is cleaned" (tests V01 to V06). Known limits: an answer that repeats the value in base64 or in a named entity other than the five of XML is not cleaned;
  a vendor that needs a typed token and a value of ours in one request cannot be built until the gate cleans values the caller names in a pass of their own (`packages/egress`, a step with its own review): a note for later tracks in DECISIONS.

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
