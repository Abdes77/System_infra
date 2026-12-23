# TADF2S02a · [free] Wire extras: payor and beneficiary

## Outcome

`@erp/ads-wire-meta` can read and set the two names that Meta shows on ads in Europe, as defaults of the account, and its
fixture run knows operations that stand outside the contract. The owner's early task stands in `docs/HUMAN_TODO.md`.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1544`
- in `packages/ads-wire-meta`: `src/accounts.ts` (`getAccount`), `src/change.ts` (`setAccountCap`), `src/request.ts`, `src/notes.ts` lines
  1 to 60, `src/index.ts`, `test/entry.test.ts` lines 1 to 95, `test/conformance.test.ts`, `test/conformance/run.ts` lines 1 to 60
  and from `runConformance` on, `test/account-of.test.ts` lines 1 to 75, `test/harden.test.ts` lines 30 to 75 and 285 to 375,
  `test/fixtures/setAccountCap/build-usd.json`, `answer.json`, `error-no-success.json`, `test/fixtures/getAccount/error.json`
- Meta's page of the ad account: `https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account.md`
  (search for `default_dsa_payor` and for the section "Updating")

## Owns

- `packages/ads-wire-meta/src/dsa.ts`, `packages/ads-wire-meta/src/index.ts`
- `packages/ads-wire-meta/src/extra-notes.ts` (only `META_EXTRA_NOTES`, as below)
- `packages/ads-wire-meta/test/dsa.test.ts`
- `packages/ads-wire-meta/test/fixtures/readDsaDefaults/*.json`, `packages/ads-wire-meta/test/fixtures/setDsaDefaults/*.json`
- `packages/ads-wire-meta/test/entry.test.ts`, `packages/ads-wire-meta/test/account-of.test.ts`,
  `packages/ads-wire-meta/test/harden.test.ts`, `packages/ads-wire-meta/test/conformance.test.ts`,
  `packages/ads-wire-meta/test/conformance/run.ts`
- `docs/HUMAN_TODO.md`

## Interfaces

```ts
export interface MetaDsaDefaults { payor: string | null; beneficiary: string | null }
export const metaAds: {
  readDsaDefaults: WireOperation<Record<string, never>, MetaDsaDefaults>;   // effect 'read'
  setDsaDefaults: WireOperation<{ payor: string; beneficiary: string }, { ok: true }>; // effect 'change'
};
```

**Settled**

- Requests and refusals as Q41.1544. Build with `getRequest`, `postRequest`, `actPath`; read with `readAnswer`, `part`, `plainText`,
  `needSuccess`. No own JSON, no own error reading. A name that is there but no text makes the answer an error, like every wrong member.
- "Over 512 characters" counts `length`. Trimming is the caller's work: the text goes out as given.
- **The fixture run.** Extras have their fixtures in `test/fixtures/<operation>/` like all others (a later check reads that folder).
  `run.ts` keeps `EFFECTS` (31) and gains `EXTRA_EFFECTS` (now the two of this step); `runConformance` takes a last optional
  argument `{ effects, label }`, default the 31 and `KAD14 meta`. `conformance.test.ts` runs it twice: the 31 with every
  fixture folder that is no extra (the line stays `KAD14 meta: 31 of 31 operations complete (100 %)`, which `docs/HOWTO.md` names), and
  the extras (`KAD14 meta extras: 2 of 2 operations complete (100 %)`). A folder that belongs to neither is still a problem:
  prove it. `test/runner.test.ts` stays as it is.
- `harden.test.ts` and `account-of.test.ts` take the extras in as well: their tables and `operations` grow by added entries, the
  numbers 31 become 31 plus the extras. No case is removed or loosened.
- `META_EXTRA_NOTES` in the shape of `WIRE_NOTES`, one entry per extra. The spec says "in the same file" as each object; with two
  files there is one list, so it stands in `src/extra-notes.ts` and S02b adds to it.
- `entry.test.ts`: the exact list of exports gains `metaAds` and `META_EXTRA_NOTES`; page, day and `confirmed` of the extras are compared
  with their fixtures, as for the 31.
- `docs/HUMAN_TODO.md`: one entry `- **TADF2-8** (**owner, now**) ...` directly after `**TADF-2**`, with the text of the spec's table
  ("TADF2-8, for the owner, now") word for word, then one sentence why (the point `cap_restart` of TADF-1) and `Confirm:` in the
  style of its neighbours: the account's number is given to the staff member who runs `node tools/ads/live-meta.mjs`.

## Done when

- fixtures first: per extra a `build`, an `answer` and an `error`; besides `answer-absent`, `answer-empty` (both read as null),
  `answer-one` for the read; `error-no-success` for the change; each with page, day read and `confirmed` (the answer of the change: `false`)
- `dsa.test.ts`: every refusal of Q41.1544 (empty, spaces, 513 characters, a control character, one of the two missing), 512 characters
  pass, both names always sent, an empty pair can never be sent, `expectSturdy` over both
- `accountOf` gives the account for both
- `node autobuild/steps/tadf2-checks.mjs tests packages/ads-wire-meta/test/dsa.test.ts packages/ads-wire-meta/test/entry.test.ts
  packages/ads-wire-meta/test/conformance.test.ts packages/ads-wire-meta/test/runner.test.ts` and `pnpm test packages/ads-wire-meta` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `scope TADF2S02a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`

## Out of scope

- The Instagram extras (S02b); when the names are set (S04c, S09b).
