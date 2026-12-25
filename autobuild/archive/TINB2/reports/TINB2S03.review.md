# TINB2S03 review

No changes needed.

The only edit I made was to add the owed row to `autobuild/FABLE_OWED.md`, as the brief's "For the reviewer" section asks. No code or test changed.

What I checked (diff 6ea211e0..76ea2c55, plus the gate and callers around it):

- **How tokens are sent.** Both connectors send the token only as `authorization: Bearer {{secret:<name>}}`. The gate puts secrets only into the URL and headers, never into the body (`packages/egress/src/request.ts` 553-560), so message text that contains a placeholder cannot leak a token. `graphUrl` refuses braces in the path and `{{` in query values. `mediaUrlOf` refuses braces, a user name or password, a port, a fragment and anything that is not https. The `meta_messaging` `media_download` sends no token (the leak test confirms the CDN request has no `authorization` header).
- **Which hosts a media download can reach.** `whatsapp_cloud` reaches only `lookaside.fbsbx.com`. `meta_messaging` reaches only hosts below `fbcdn.net`, `fbsbx.com` or `cdninstagram.com`, never the bare domain itself (`isMetaCdnHost` plus the gate's wildcard rule; tests cover the bare domains, look-alike names and `graph.facebook.com`). Redirects are followed at most 3 times. Every hop is checked against the connector's fixed hosts again, and the gate drops headers that carried a placeholder when a hop changes host. The policy is 25 MiB / 3 redirects / 15 s; the test keeps 25 MiB equal to `MAX_ATTACHMENT_BYTES`, and a larger answer gives `response_too_large`.
- **`detail` and `raw` in `call.ts`.**
  - Both come from the answer after cleaning. The gate replaces the injected values byte by byte (latin1, so binary data passes through unchanged). `cleanResponse` and `cleanJson` remove the named values.
  - `detail` is left out when it is not an object, when reading it throws, or when it is over 2,048 characters.
  - The record is written before either is read, and it holds only method, host, path without query, status, code and sizes.
  - `call.test.ts` covers each case: the detail is cleaned of both the injected and the named form, and so are the bytes. The record, audit and outbox hold no part of the answer. A raw answer larger than the policy allows is refused, and an operation that is not raw gets no `body`.
- **Existing connectors.** The cases already in `call.test.ts` are unchanged; the only edit is the table order in `lockProbe`, explained as avoiding a deadlock, and it does not weaken the test. `http` and `slack` get no `detail` or `body` (new cases check this). The two callers (`workflows/steps/callConnector.ts`, `procedures/connections.ts`) use only `ok/status/output/code`, so the extra fields go nowhere they would be stored.
- **No duplicate client or secret store (the MUST).** Requests are built with the TINB2S02 builders in `inbox/meta/graph.ts` and sent only by `callConnector` and the gate. Secrets live only in the connection secret box. `egress-only.mjs` passes. The DECISIONS line the brief requires is there.
- **The brief.** All operations, settings and secrets are present. The `HUMAN_AGENT` tag and `RESPONSE` match the source's `send.ts`. The `phone_numbers` fields and the `message_templates` fields and paging match the source. The `.env.example` lines, the HUMAN_TODO entry and the live skip line are present. The THIRD_PARTY rows are present. Nothing is copied from n8n or from SPEC section 4 projects. No UI was added.
- **Documented deviations, which I accept.**
  - Labels go in `packages/i18n/locales/en.json`, where the existing slack labels live.
  - `whatsapp_cloud` `send_message` takes the message body the adapter has already built.
  - Lists in the output are not declared, because of the output-type contract.
- **Frozen contract files.** None changed.

**Minor note, not changed (same as existing behaviour).** `detail`, like every output, is cleaned again after decoding only of the values the connector names, not the injected ones. A token echoed with `\u` JSON escapes would therefore survive decoding. This is the same for every connector output since T08ES08, and the brief asks for "cleaned like an output". The Meta detail keeps only integer codes, a `type` of at most 100 characters and a header (headers have no JSON decoding).

Commands run:
- `pnpm test packages/server/test/connectors`: 8 files, 129 tests passed, 8.8 s.
- `node tools/checks/egress-only.mjs`: exit 0.
- `pnpm test:live inbox-meta` without `META_LIVE_*`: printed `live inbox-meta: skipped`.
- `pnpm verify`: exit 0 in 731.8 s, under the 900 s limit but with little headroom.
