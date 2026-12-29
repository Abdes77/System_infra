# TADHS01 · Vendor facts, reuse and the shared files

## Outcome

`docs/research/advertising-sign-in.md` tells every later builder of this track, per platform, what the
sign-in really looks like (read on the vendor's page today), which package or code of this repository
serves each need, and whether another branch now changes the files this track edits. No code.

## Read

- autobuild/SPEC.md: "Words", "Where the track starts", Q41.402, Q41.404, Q41.405, Q41.411, Q41.425,
  "Decisions taken by default" 3, 4, 12
- autobuild/CHAIN_E.md: differences 3, 5, 7
- autobuild/specs/part-41/platform-reuse.md: lines 1 to 170 (outgoing calls, OAuth, secrets, jobs)
- docs/research/advertising-apis-search.md and advertising-apis-social.md: the sign-in parts only
  (`grep -n -i 'oauth\|sign-in\|token'`); a start, not the truth

## Owns

- docs/research/advertising-sign-in.md (new); docs/HUMAN_TODO.md (lines in the last section only)
- docs/DECISIONS.md: one line per choice, `- TADHS01: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## What to write

1. **Git, read only.** The checkout is shallow: `git fetch --unshallow origin` (when
   `git rev-parse --is-shallow-repository` says `true`), then `git fetch origin`. No other git command
   that writes. For every remote branch with commits that are not in `origin/main`, list which files of
   the spec's table "Existing files the track edits" it changes
   (`git diff --name-only origin/main...origin/<branch> -- <files>`). Write the table, with branch and
   commit, under "Shared files". If a branch other than this one changes `connectors/oauth/flow.ts`,
   `connectors/oauth/callback.ts`, `packages/egress/src/{types,request,check}.ts` or
   `packages/server/src/adapters/egress.ts`, report `STATUS: BLOCKED` with the branch and the lines.
2. **Vendor facts.** With WebFetch, WebSearch or `curl` (documentation pages only, never an API call,
   never a sign-in; `CHAIN_E.md` difference 7). For Google, Meta, Microsoft, TikTok, LinkedIn one
   section each: authorize address and its query members; token address, method, content type, body
   members, how the client proves itself; the answer's members, types and an example copied from the
   page; error answers; token life, refresh and rotation; revoking; scopes with exact names (for
   LinkedIn also those that lead forms and organization Pages need: the spec leaves them open); PKCE;
   whether a loopback redirect (`http://127.0.0.1:<port>`) is allowed; for Meta the read of a Page's
   token (`GET /<page>?fields=access_token`), `appsecret_proof` and the header
   `X-Business-Use-Case-Usage`. **Each fact names the page and the date read**, or is marked
   `not confirmed`. A TikTok page is empty without a browser; its text is at
   `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id>`.
   Look once more at the two open facts of Q41.405: TikTok's authorize address, and Meta's token
   endpoint by POST.
   Three more questions, for later steps: (a) Microsoft: after `SignupCustomer`, is the new account's
   customer id (the header `CustomerId`) the new customer or our own? (b) which method overrides do Meta
   (`method`, `batch`), LinkedIn (`X-HTTP-Method-Override`) and the others accept? (c) how do Meta (HTTP 400,
   code 190) and TikTok (HTTP 200, `code` 40105) report a dead token?
3. **Differences.** A list "Differs from the spec": where the page contradicts Q41.402 to Q41.405, with
   the value later steps must use. Later briefs tell their builders that this list wins over the spec's
   table of addresses, scopes and answer members (never over its security rules).
4. **Reuse.** A table: need, code or package used, path. At least: OAuth flow, state and session
   binding, secret box, refresh lease, gate and its redaction, encryption for a public key (`jose`,
   6.3.0 in the catalog, MIT, today a dev dependency of `packages/server`), cron entry pattern
   (`packages/server/src/feed/expire-job.ts`), alert rules, test vendor, test gate, staff sign-in in
   tests. Rule 14: installed first; name what is written new and why.
5. **docs/HUMAN_TODO.md**, at the end of the section "Advertising (part 41)": one line
   `- **41-TADH-<n>** ...` for each fact that stays unconfirmed: what to check, where, and the live check
   (start one connection of that connector on the test hosting once its variables are set).

## What applies to a documents-only step

No `pnpm verify` and no `Verify:` line: only `node tools/verify.mjs --only check`.

## Done when

- docs/research/advertising-sign-in.md has the headings `## Google`, `## Meta`, `## Microsoft`,
  `## TikTok`, `## LinkedIn`, `## Differs from the spec`, `## Reuse`, `## Shared files`, and every fact
  has page and date or `not confirmed`
- each unconfirmed fact has its `41-TADH-` line in docs/HUMAN_TODO.md
- `node tools/verify.mjs --only check` exits 0

## Out of scope

- Code, fixtures, and the documents of TADHS18.
