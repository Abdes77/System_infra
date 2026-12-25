STATUS: DONE

# TADL2S09b: two observations, advertising transport, LinkedIn, low

Both were confirmed by tests that were red on eba227023 and are closed. `T` is `packages/server/src/advertising/transport`.

## The rule now

1. **The versions of a request.** `LINKEDIN_HEADERS` in `T/request.ts` holds the value the wire writes for `LinkedIn-Version` and for `X-Restli-Protocol-Version`. `checkRequest` refuses any other value or spelling of it, a header that is there twice, and a missing one. It is the first look of all three doors (`sendWire` for connected and managed accounts, `sendDiscovery`, `sendManager`). At the host of the uploads, for which the wire writes neither, they may be absent; one that is there has the same value.
2. **The lists of an address.** `checkLists` in `T/accounts.ts` reads the notation as the wire writes it (`restli.ts`): its signs plain, everything else encoded. Where ids stand, every entry of a list is a whole URN of an account, a group, a LinkedIn campaign or a creative, and each is compared as an id. In `ids` itself all entries may be plain numbers, each compared too. Every other list holds words in capitals only. What is not written so is `unreadable` at every door, in the query and in the path. The words a person searches by and the mark of a page are texts: encoded signs in them stay what they are.

A new version of the wire turns the door's test red, because it compares the list with what the real wire builds from all its `build*` fixtures.

## Done when

1. **Red first, then green.** 235 of the 787 tests in `platforms/linkedin/door.test.ts` failed before the change, all of them new. Every one passes now.
2. **Each rule taken out is found.** 22 changes of the source, one at a time (each header, its value, its absence, the upload, the lists of query and path, the kinds of a URN, plain numbers, words, texts, layers of encoding, what is left behind a list): each was red. One was not at first, and got its test ("by another name, or by none").
3. **Every fixture as before.** 627 fixtures with a request of the five wires and the 223 samples of `transport/requests.ts`, before and after, by `checkRequest`, `checkAccount` at the three doors and `staysInAccount`: no difference. Of the 5,902 changed forms of those samples, 45 at LinkedIn have another answer; each is `unreadable` now.
4. **No existing expectation changed.** Three inputs of tests got the headers the wire always sends, because a request without them is no longer looked at further: the LinkedIn request of `transport/support.ts` (had one of the two), the helper `get` of `accounts.test.ts`, and the headers of "are secrets the platform has" in `request.test.ts`.
5. **Tests.** `pnpm test packages/server/test/advertising/transport`: 18 files, 1270 passed. `pnpm test packages/server/test/advertising/platforms/linkedin`: 8 files, 1730 passed.
6. **Gate.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. No full verify, as the brief says.

## Deviations

- The brief names `organizationsLookup` as the one list of plain numbers. The wire writes the batch of `setEndDay` with plain numbers too (`setEndDay/build-several.json`), so `ids` takes them for both, and both are compared for a tenant's account.
- `transport/support.ts` was changed beside the files the brief names, for the reason above.
- `T/reach.ts` needed no change: it runs after both looks.

Search for existing code (rule 14): none, the check is our own.

Skipped: nothing. Nothing was sent to a platform.
