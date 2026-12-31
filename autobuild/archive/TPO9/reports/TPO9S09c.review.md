Four problems found and repaired, none of them in the check itself. No frozen contract file was changed.

## Found and repaired

1. **Serious (claim 2 and 3, the contract): a look by the id of a post was never watched.** Every case read `readLook` with a plan without `externalId`. A wire that puts a word of the answer, a token too, into `error.code` only at that look, or that takes an unreadable 401, 404 or 429 there for "not found", passed all cases. Planted first: red (7 tests). Now `believesNone` and `keepsQuiet` (`src/stand-in/contract.ts`) read that look too, the second one with the network's real answer to it.
2. **Medium (claim 2 and 3): `comments.fields` was no reader of the cases beside the sending**, though `codes.ts` lists it as watched. A wire that leaks a word there, or goes by the status, passed. Planted first: red (2 tests). `readersOf` (`src/stand-in/contract-beside.ts`) now has the reader and the writing of the fields, where the wire has them.
3. **Medium (KPO3): two of the three new rules of the check were not measured.** `madeToFit` takes every pair that does not fit out of the documents. With the rule "a button needs its link", or "an offer has no button", taken out of `src/check/choices.ts`, KPO3 still measured 0. The hostile documents (`tools/kpi/posts/kpo3-documents.mjs`) now hold such posts, and each of the two faults is measured (1 disagreement each at the default seed). A new test in `tools/kpi/test/posts.test.ts` shows that the check refuses such documents for each reason alone.
4. **Small (claim 1): the pretended Google named no link for an offer in its list**, while the sample wire now reads `redeem_at` as the link. A sender tested against it could not have found an offer again by its code. Repaired in `src/stand-in/network.ts`, with a test in `sending.test.ts`.

Three lines in `docs/DECISIONS.md`, `- TPO9S09c: review: ...`.

## For a wire track

A wire that was right by the builder's version can turn red at `answers that say nothing`, `a 401, 404 or 429 that cannot be read` and `no code holds a token or a word of the answer` (now also the look by the id), and at the same cases beside the sending when it has `comments.fields`. It has to answer `unclear`, with a code of its own, there as everywhere. No type changed.

## Looked at, not changed

- Google's page was read again: `url` "should be left unset for Call CTA", `callToAction` "Ignored for topic type `OFFER`". The rule file says the same. The example on `posts-data` that the builder names against it was not read again; it stays open for TPO12.
- Not caught, and outside what the brief names: `FoundAccount.blocked` is a code of ours too and no case watches it; `LookPost.link` is not compared with what was sent; the pages of the answers under one comment are not followed.
- `watched` hands the cases an object made from the wire. A wire written as a class with `#private` members would fail there; the wires so far are plain objects.
- Existing expectations: the changed ones are those the builder's report names, each because the post was not right by Google's page. None was removed or loosened, no timeout was raised.
- No copied file, no new dependency, no secret.

## Commands, after the last change

| Command | Result |
|---|---|
| `node autobuild/steps/tpo9-checks.mjs step TPO9S08b` | exit 0 |
| `node autobuild/steps/tpo9-checks.mjs plants` | exit 0 |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | exit 0, accepted and refused 0, 20.6 s |
| the same with `--seed 7` | exit 0, accepted and refused 0, 21.1 s |
| `pnpm test tools/kpi/test/posts.test.ts` | exit 0, 98 passed |
| `pnpm exec vitest run packages/posts` | 3715 passed |
| `pnpm verify` (typecheck, lint, check, all tests) | exit 0, 2226 s |
