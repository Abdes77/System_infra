# Spec of track TIMPVO: sign-in for Pipedrive, Notion and monday.com

The three platforms were first connected with a pasted token. This track adds the sign-in, so that a
customer clicks "allow" at the platform and grants read access only.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVOS01` to `TIMPVOS06`. No migration, no online step. Branch
`claude/final-build-timpvo`. **Needs in `main`:** TIMPVH, TIMPVN and TIMPVD, and the owner's answer on the terms of the three vendors (design 7.1); a vendor whose answer is no is left out. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `connectors/types/{pipedrive,notion,monday}.ts` build their operations with one function per vendor; each gets a second entry. The sources and their tests stay as they are but for the added entry.
- TIMPVH gives account hosts and JSON token requests. `oauth-fake.ts` is the pattern for the token part of a fake; extend the vendor's own fake, not that file.

## Requirements

- **Q40.325 The facts.** The three sign-ins checked against the vendor notes and documentation: addresses, client proof, body form, whether the refresh token changes, scopes, revoke. What is not confirmed is marked. Pipedrive's scopes are set on its app: whether it takes the `scope` our sign-in sends is checked.
- **Q40.326 Pipedrive.** Entry `pipedrive_signin`: `hosts.account` with the setting `companyDomain`, suffix `.pipedrive.com`, `oauth` `oauth.pipedrive.com`; Basic; bearer header; scopes `base`, `deals:read`, `contacts:read`, `activities:read`, `products:read`, `leads:read`, `users:read`. The names `oauth`, `api`, `app` and `www` are refused as a company domain. The token answer's `api_domain` is not used (S8).
- **Q40.327 Notion.** Entry `notion_signin`: Basic, `tokenBody: 'json'`, `owner=user`, no scopes, refresh and revoke; an answer without a lifetime or without a refresh token is taken.
- **Q40.328 monday.com.** Entry `monday_signin`: OAuth 2.1 at `auth.monday.com`, PKCE, `clientAuth: 'body'`, `tokenBody: 'json'` (the note does not name the body form: Q40.325 settles it), scopes `me:read`, `boards:read`, `users:read`, a refresh token good for one use. The older sign-in is not built.
- **Q40.329 Proof.** Each fake gets its sign-in; the kit runs for each new entry; a refresh in the middle of a read; a refused grant ends as `signed_out` and the read goes on after a new sign-in, from the same cursor.
- **Q40.330 Documents.** `docs/HUMAN_TODO.md` (no app is registered before the vendor's terms line of design 7.1 is ticked; then an app at each vendor, review and listing rules, six variables), `.env.example`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, live checks extended, `autobuild/UI_DEFERRED.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP20 complete reading | 100 % of the fake's rows read, each kept once, with the read stopped after every page in turn | `pnpm test packages/server/test/intake/sources` |
| KIMP21 only reading | 0 requests other than GET or an allowed constant POST; 0 `import_*` operations that build another | `pnpm test packages/server/test/intake/sources` |
| KIMP22 secrets | 0 planted secrets in pages, codes, call records and audit rows | `pnpm test packages/server/test/intake/sources` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The keys start off, and until TIMPVW nothing in the app starts a read.

## Frozen clauses changed

None.

## Out of scope

- The token entries stay and are not changed.
- New objects or fields.
- Any screen (builder rule 16).

## Decisions taken by default

- Both ways stay (S7): a customer without the owner's app, or on a plan that blocks it, still connects.

## Screens for later

"Sign in with" beside the token field for the three platforms (design section 8).

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVOS01 | The facts and the fakes' sign-ins | test | Q40.325; the three fakes with their token endpoints | opus, high | opus, high | Q40.325, Q40.329 |
| TIMPVOS02 | Pipedrive | build | The entry; the kit passes for it | opus, high | opus, high | Q40.326 |
| TIMPVOS03 | Notion | build | The entry; the kit passes for it | opus, high | opus, high | Q40.327 |
| TIMPVOS04 | monday.com | build | The entry; the kit passes for it | opus, high | opus, high | Q40.328 |
| TIMPVOS05 | Harden | harden | The review reads which host gets which secret, and tokens lost or used twice; repairs with a test each | opus, high | opus, high, independent | Q40.325 to Q40.329 |
| TIMPVOS06 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest,kpi:k1 --strict`; the KPIs; Q40.330 | sonnet, medium | sonnet, medium | all |

Order: S01; S02 to S04 in any order; S05; S06.
