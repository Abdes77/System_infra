STATUS: DONE

Step TADHS01, "Vendor facts, reuse and the shared files". Documents only; no code.

## Done when

1. **`docs/research/advertising-sign-in.md` has the eight headings, and every fact has page and date
   or `not confirmed`.** Headings: `## Google`, `## Meta`, `## Microsoft`, `## TikTok`,
   `## LinkedIn`, `## Method overrides`, `## Dead tokens`, `## Differs from the spec`, `## Reuse`,
   `## Shared files`. Each fact ends with a page key; the "Pages" table of its section gives the
   address and the page's own date; all pages were read on 22 December 2026 (said once at the top).
   A script compared the keys used with the keys defined: `undefined set() unused set()`.
2. **Each unconfirmed fact has its `41-TADH-` line.** `41-TADH-1` to `41-TADH-9` at the end of
   "Advertising (part 41)" in `docs/HUMAN_TODO.md`. `grep 'not confirmed' ... | grep -v '41-TADH'`
   prints nothing.
3. **`node tools/verify.mjs --only check` exits 0.** Output: `verify: pnpm check ok in 69.5 s`,
   `verify: ok in 69.7 s`, `exit 0`.

## Shared files

No remote branch changes `oauth/flow.ts`, `oauth/callback.ts`, `packages/egress/src/{types,request,check}.ts`
or `packages/server/src/adapters/egress.ts`, so the step does not stop. 16 of 71 branches ahead of
`origin/main` change other files of the table; the list with commits is in the document.

## What later steps must know (details in "Differs from the spec")

- LinkedIn: seven scopes; no `token_type` in the answer; a dead refresh token is `invalid_request`,
  not `invalid_grant` (TADHS05, TADHS09).
- TikTok: some scope numbers are larger than JavaScript holds exactly, and `storeTokens` throws above
  100 scopes (TADHS04).
- Loopback in the sign-in tool works for Google and Microsoft only, with rules of its own (TADHS10).
- Meta's code exchange is documented with GET only; POST stays and waits for 41-TADH-2.
- Google's revoke ends every grant of that person to our project, also in another tenant.
- `docs/HUMAN_TODO.md` lines 41-TADH-1 to 9 are taken: TADHS18 starts at 41-TADH-10, and its brief says
  "`41-TADH-1` and on".

## Reuse (rule 14)

Searched: installed packages; every generic need is met there (`jose` 6.3.0, `node:crypto`, the OAuth
flow on `main`). An encryption and decryption with the planned `jose` settings ran on Node 22.
Nothing was copied.

Deviations:

- Nine `41-TADH-` lines instead of one per fact: facts settled by the same live check share a line.
- Three public metadata or documentation addresses that are not pages in the narrow sense were read:
  the OpenID metadata of Google and Microsoft, and TikTok's documentation text (named in the brief).
  No call went to an advertising API.
- Meta's published client library was unpacked from the npm registry in the scratch folder to look for
  a method override; none was found in the parts searched, and nothing of it was used. TikTok's
  library was searched for the authorize address, also without a result.
- The authorize address of TikTok is supported only by a third party's page; it is marked as such.

Skipped: the live checks of 41-TADH-1 to 41-TADH-9 (no platform application exists).

No `Verify:` line: documents-only step.
