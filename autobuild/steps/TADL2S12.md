# TADL2S12 · [after TADM, TADR] Connected accounts, Pages, managed accounts

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1505 Q41.1506 Q41.1598`

## Outcome

LinkedIn accounts are discovered, connected and opened with the real wire; a Page is shown by its name and belongs to
one tenant.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- `advertising/accounts/`, `advertising/managed/{create,identity*,registry*}.ts` as S05 names them; TADR's cases for
  Q41.1505 and Q41.1506
- packages/ads-wire-linkedin/src/{identities,manager}.ts
- packages/server/test/advertising/platforms/linkedin/cases/attacks.json

## Owns

- packages/server/src/advertising/platforms/linkedin/pages.ts, additions to index.ts (`identityNames`, and
  `tieConversion` in the optional member for `callWire`);
  packages/server/test/advertising/platforms/linkedin/accounts.test.ts, pages.test.ts, managed.test.ts; one line in the
  texts of `advertising/locales/en.json` only when one is missing

## Do not change

- `accounts/**`, `managed/**`
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- `identityNames(ids)`: `pageNames`, at most 50 ids, only through discovery, **never for a managed row** (the door
  refuses it). An answer that fails or leaves one out: the number is shown. A name decides nothing; the stored id is
  that of `listIdentities`.
- When S05 found the optional member that names a further operation for `callWire` in the merged contract, it is filled
  with `linkedinAds.tieConversion`; a test sends one through `callWire`. Without it: a line for the chain session.
- The Page is claimed as a route of one tenant (Q41.1519, 10); held by another: `account_in_use`, nobody named.
- Managed: `managerOf('linkedin').externalId` is our member's id; found again by its marker over all pages; opened only
  with a Page `granted` and proved, and after staff added the payment method; zone `UTC`; never closed by us;
  `billingId` null.
- Another member's right on the Page is not ours (S03, S08's simulated row).
- LinkedIn's two texts for advertisers are in TADS's terms: a test finds both keys in `advertising/locales/en.json`.

## Done when

- TADR's cases of Q41.1505 and Q41.1506 pass for LinkedIn
- `casesFor('TADL2S12')` pass
- two tenants with one sign-in: each sees the list, one can hold the Page
- a name that is missing, empty or another Page's changes nothing that is stored
- `pnpm test packages/server/test/advertising/platforms/linkedin` and `pnpm kpi:k1 --gate` pass
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- Screens. Asking for the right to a Page (TADM).

## Review

By an agent that did not see the work, Opus, high. Take over a Page or an account of another tenant: by the procedure,
by the answer, by the order of two calls at once.
