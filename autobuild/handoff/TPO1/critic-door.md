**Verdict**
- **Ready:** TPO1S07d. Finding 1 is a SHOULD and need not hold it.
- **Ready once its sentences are in:** TPO1S07 (2, 3), TPO1S07e (4, 5, 6), TPO1S07b (7, 8). Five MUST/SHOULD changes touch who may post where; the MUSTs are 2, 4, 5 and 7.
- I read the code and briefs only. I ran no test, database command or edit.

Paths: briefs are in `/home/user/System_infra/autobuild/steps/`, the sender is `/home/user/System_infra/packages/server/src/connectors/send/`.

## Findings, by order of building

**1. SHOULD · TPO1S07d.md:33-34 · an operation the wire does not have**
- In `packages/posts/src/wire.ts:297-321`, `granted`, `facts`, `edit`, `remove`, `comments` and `figures` are optional. `granted()` takes no page, but the brief gives it one.
- Order of events:
  1. TPO1S09 asks `facts` for Facebook. `pretendedWire` has no `facts` there (TPO1S07c.md says so).
  2. `requestOf` calls `undefined`, which throws.
  3. TPO1S07.md:43 turns whatever is refused into `wrong_account`, with an alarm to staff.
- New sentence: "An operation the wire does not have (`granted`, `facts`, `edit`, `remove`, `figures`, `comments` and its parts are optional in the contract) is `not_offered`: the door answers `not_sent`, `not_offered`, without the alarm; `granted` takes no argument, as in the contract."

**2. MUST · TPO1S07.md:45-46 (and :57) · when a request goes as the Page, and with which hosts**
- The brief never says which requests use `sendAsPage`.
- `page.ts:45-48` reads the token at the fixed host `graph.facebook.com`, but with the `hosts` of the same `Call` (`send.ts:155-156`).
- Order of events, Reel (TPO1S07b.md:72):
  1. The `Call` has `hosts: ['rupload.facebook.com']`.
  2. The token read goes to `graph.facebook.com`, and the gate says `host_not_allowed`.
  3. That code is not in `REFUSALS` (`outcome.ts:71-91`), so `bug()` throws.
- Order of events, pretended Facebook and Instagram (TPO1S07c, where `transport.ts` is protected):
  1. The host is `facebook.pretended.invalid`, so the token read throws in the same way.
  2. `GET /accounts` (`stand-in/wire.ts:185`) is refused by `asksForPageToken` and by `isPlainMetaRead` (`page-tokens.ts:15, 43, 51-57`). The result is `wrong_account`, and TPO1S07c may not repair it.
- New sentence: "The host of the request decides: at `graph.facebook.com` and `rupload.facebook.com` every request of `sendForChannel` goes through `sendAsPage`, every one of `sendForSignIn` through `sendThrough`, and after `checkRequest` the rule of `asksForPageToken` holds, for `accounts` and `granted` that of `isPlainMetaRead`; at any other host of our table (only the seam and the fake add one) neither rule holds and `sendThrough` sends. `checkRequest` gets the request's own host alone; `Call.hosts` of a `sendAsPage` holds `graph.facebook.com` beside it, since the sender reads the token with the same hosts."

**3. SHOULD · TPO1S07.md:37-39 · a network that is not built or not configured**
- TPO1S07d.md:30 defines the state (`ready`, `not_configured`, `not_built`), but no point of the order asks it. The head of `connectors/send/index.ts` leaves "what is configured" to the caller.
- Order of events:
  1. Until TPO10 to TPO12 `wireOf` is empty, so point 1 finds no wire with the right `network`: `wrong_account` with an alarm.
  2. If the app's client is missing at Meta, `gateSecrets` throws (`secrets.ts:72`) in the middle of the call.
- New sentence, at the start of point 1 after the row is read: "A network whose state (networks.ts) is not `ready`, or that has no wire yet, is `not_sent`, `not_available`, without the alarm, before its wire is compared."

**4. MUST · TPO1S07e.md:28, 31, 32 · the signatures cannot do the check**
- Line 26 checks an address against the wire's `uploadHosts` and the row of our table. `sealPrepared` and `openPrepared` are told only company, channel and target, so they do not know the network.
- Order of events:
  1. S07e builds the functions as written. Either the host check is missing, or the builder invents another signature.
  2. TPO1S07b calls the written signature and may not change `upload-box.ts` (TPO1S07b.md:21).
- S07b also needs the row itself for `checkRequest`, and no function for that is named.
- New sentence: "`sealPrepared(tenantId, { network, channelId, targetId }, done)` and `openPrepared(tenantId, { network, channelId, targetId }, done, box)` take `network` from the channel's row, never from the caller of the door, and read `uploadHosts` from `wireOf(network)`; `uploadPlaceOf(network)` gives `{ host, path, token }` or null, for TPO1S07b."

**5. MUST · TPO1S07e.md:32 (used at TPO1S07b.md:30, proven at :69) · an upload address gets out unsealed**
- `namesAddress` finds only addresses that also stand in a box.
- Order of events:
  1. The network answers with an address, and a wrong wire puts it in `values` or `draftId` **only**. `addresses` stays empty.
  2. The old and the new box hold nothing to compare with, so nothing is found.
  3. The door answers `prepared` with the address in plain text, and TPO2 stores it unsealed.
- New sentence: "`namesAddress(network, addresses, value)`: whether any text in a value, at any depth, holds one of the addresses, whole or as its path with query, **or any address at the network's upload place (host and start of the path of our row; without a row, any host of the wire's `uploadHosts`), also when it stands in no box**."
- Add to Done when: "an address that stands in `values` alone, with `addresses` empty, is found."

**6. SHOULD · TPO1S07e.md:31 · missing keys look like an attack**
- `openSecrets` throws the same `SecretsUnavailableError` for a foreign box and for a missing or malformed `TENANT_SECRETS_KEYS` (`secret-box.ts:25-32, 124-149`).
- Order of events: the variable is missing after a deploy, and every upload is then `wrong_account` with an alarm.
- New sentence: "When `secretsKeysProblem()` names a problem, opening is `not_available`, which the door answers as `not_sent` without the alarm; only a box that does not open with usable keys is `wrong_account`."

**7. MUST · TPO1S07b.md:35-36 · a body in parts can name another account**
- X is mentioned only in brackets; nothing limits the form to X. The account reader of TPO1S07d looks at path, query and `body`. A request with `bodyOf` has no `body` (`wire.ts`: "Never together with `bodyOf`").
- Order of events:
  1. A wrong LinkedIn wire answers `prepare` with `POST /rest/posts`, `account` set to the row's id, and `bodyOf.before` set to `{"author":"urn:li:organization:<other>",…`.
  2. The reader sees no account. If the table of TPO1S07d lets `prepare` name an `object` there, the request passes.
  3. The door gives that API path as its `upload` place, so `checkRequest` skips the content type (`request.ts:176`).
  4. The same person's token posts as the other organisation.
- New sentence: "`bodyOf` without `uploadOf` passes only for a network in a closed table (X alone; the seam can add one), only with `multipart/form-data`, and only when `before` and `after` name no account; at every other network it is `wrong_account`, before `bytesOf` is asked."
- Add to Done when: "LinkedIn and Google with `bodyOf` on an API host, another account in `before`: nothing sent, nothing read."

**8. SHOULD · TPO1S07b.md:28 · `tokenSince` is lost**
- TPO1S07.md:31 wants `tokenSince` on every `answered`. S07b's closed list for `prepare` and `publish` ("`status` and exactly one of …") leaves it out.
- Order of events: `publish` answers a dead sign-in, and TPO1S09 (:28-30) then has nothing to compare with the stored token. It either turns nothing or takes down a channel that was just renewed.
- New sentence: "`answered` also carries `tokenSince`, as every answer of TPO1S07 does (null for an upload without the token), and so does a `not_sent` with `error`."

## Your questions
- **Do the four fit together?** Yes, except for the gaps above. The dependencies are right (S07d, then S07 and S07e, then S07b). Opening the box after points 1 to 5 and before the request is built agrees between S07 and S07b.
- **Can they be built on the sender as it is?** Yes, with the two optional members of S07. `moved-golden.json` can stay unchanged: advertising sets neither member, and the default stays 15,000 ms in the same place of the policy.
- **Protect lists:** they agree with the briefs. S07 rightly leaves `connectors/send` open. `upload-box.ts` is in S07b's text but not in its protect list; adding it is optional.
- **Scan of importers:** `importers.test.ts:19` already allows `posts/transport.ts` and `posts/uploads.ts`, so S07 has no row to add. S07d and S07e must teach the scan to look at names, because today any import counts. `NO_ROLE` is not exported (`page.ts:59`), so S07d writes 492 itself.
- **Another channel, tenant or network?** Network and tenant: I found no way. Another channel: only through finding 7.
- **A box with another `done`?** No. Two answers with the same `done` (YouTube's first step) open each other's box, but then nothing differs except the address, which stays with its box. That is harmless.
- **Table of timeouts:** sound, and it agrees with TPO1S09 and S09d. When the read of a Page's token hangs, the answer is `not_sent`, `paced`, not `lost` (`page.ts:70`), so the "each of the five" test must let that read answer.
- **Is S07 too much for one session?** It is at the limit, but I would not split it: the two sender members are few lines and the rest is one door. Let the builder commit those two members with their tests first, so a session that runs out leaves a whole piece.