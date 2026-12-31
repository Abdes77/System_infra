# Plan review, track TIMPVA

Two rounds, 24 and 25 December 2026. Critics were read-only agents (opus, high) that did not write the plan.

- **Round 1:** completeness (14 findings, 3 MUST), step design (15, 5 MUST), model and cost (14, 7 MUST).
  Applied, except one point: a failed S03 goes to opus at its third attempt, not its second, because
  `ab.mjs` sets the ladder.
- **Round 2:** one critic, all angles (7 findings, 1 MUST). All applied; `files` became a step of its own (TIMPVAS03b).

Settled by the track session:

- Fable reviews TIMPVAS04a only (sign-in, scopes, refresh, switches, tenant: COORDINATION section 13, kind 1).
  The ladder of `ab.mjs` could put a late build attempt on Fable; section 13 gives Fable reviews only,
  so such an attempt runs on opus.
- Full `pnpm verify`: TIMPVAS02, TIMPVAS04, TIMPVAS05.
- The token entry is built as the spec asks, under its own key, off: Airtable's developer terms forbid an
  integration to use a user's personal access token.
- Vendor facts were read on Airtable's own pages on 24 December 2026; what they leave open is listed in TIMPVAS01.
