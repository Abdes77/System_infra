STATUS: DONE

# TADL2S09b: two observations, advertising transport, LinkedIn, low

Both were confirmed by tests that were red on eba227023 and are closed. `T` is `packages/server/src/advertising/transport`.

## The rule now

1. **The versions of a request.** `LINKEDIN_HEADERS` in `T/request.ts` holds the value the wire writes for `LinkedIn-Version` and for `X-Restli-Protocol-Version`. `checkRequest` refuses any other value or spelling of it, a header that is there twice, and a missing one. It is the first look of all three doors (`sendWire` for connected and managed accounts, `sendDiscovery`, `sendManager`). An upload (`isUpload`), for which the wire writes neither, may have none; one that is there has the same value. Every other address of that host needs both.
2. **The lists of an address.** `checkLists` in `T/accounts.ts` reads the notation as the wire writes it (`restli.ts`): its signs plain, everything else encoded. Where ids stand, every entry of a list is a whole URN of an account, a group, a LinkedIn campaign or a creative, and each is compared as an id. In `ids` itself all entries may be plain numbers, each compared too. Every other list holds words in capitals only. What is not written so is `unreadable` at every door, in the query and in the path. The words a person searches by and the mark of a page are texts: encoded signs in them stay what they are. For every other member brackets are looked for in the value decoded to its end; one that is broken, or encoded still after five rounds, is `unreadable`.
3. **Plain numbers.** In an address a path segment, or a part of a member where ids stand, that is digits alone is an id of any length and is compared, in a list or not. The digits may be of any script and have a sign or a blank beside them: such a part is an id as it is written. Counts, starts, days and amounts stand under members that hold no ids and are not touched.

A new version of the wire turns the door's test red, because it compares the list with what the real wire builds from all its `build*` fixtures.

## Done when

1. **Red first, then green.** 235 of the 787 tests in `platforms/linkedin/door.test.ts` failed before the change, all of them new. Every one passes now. After the review: the upload, the layers of encoding and the plain numbers had their tests red first as well; the one that pins the mark of a page is red when `pagetoken` is taken out of `LINKEDIN_TEXTS`.
2. **Each rule taken out is found.** 22 changes of the source, one at a time (each header, its value, its absence, the upload, the lists of query and path, the kinds of a URN, plain numbers, words, texts, layers of encoding, what is left behind a list): each was red. One was not at first, and got its test ("by another name, or by none"). After the review 12 more, each red.
3. **Every fixture as before.** 627 fixtures with a request of the five wires and the 223 samples of `transport/requests.ts`, before and after, by `checkRequest`, `checkAccount` at the three doors and `staysInAccount`: no difference. Of the 5,902 changed forms of those samples, 45 at LinkedIn have another answer; each is `unreadable` now. The repairs after the review changed none of these answers.
4. **One existing expectation changed,** to a stricter answer: in `request.test.ts`, a request without headers to `https://www.linkedin.com/feed` was taken and is now refused with `version`, because it is no upload; no wire builds it. Three inputs of tests got the headers the wire always sends, because a request without them is no longer looked at further: the LinkedIn request of `transport/support.ts` (had one of the two), the helper `get` of `accounts.test.ts`, and the headers of "are secrets the platform has" in `request.test.ts`.
5. **Tests.** `pnpm test packages/server/test/advertising/transport`: 18 files, 1270 passed. `pnpm test packages/server/test/advertising/platforms/linkedin`: 8 files, 1732 passed.
6. **Gate.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. No full verify, as the brief says.

## Deviations

- The brief names `organizationsLookup` as the one list of plain numbers. The wire writes the batch of `setEndDay` with plain numbers too (`setEndDay/build-several.json`), so `ids` takes them for both, and both are compared for a tenant's account.
- `transport/support.ts` was changed beside the files the brief names, for the reason above.
- `T/reach.ts` needed no change: it runs after both looks.

Search for existing code (rule 14): none, the check is our own.

Skipped: nothing. Nothing was sent to a platform.
