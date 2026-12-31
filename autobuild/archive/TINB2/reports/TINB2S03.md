STATUS: DONE

# TINB2S03 · Connectors `whatsapp_cloud` and `meta_messaging`, with error detail and byte answers in `callConnector`

## Done when

1. **`pnpm verify` exits 0 within 900 s.** Ran `pnpm verify` (second run, after the probe fix below):
   `verify: pnpm typecheck ok in 35.6 s`, `pnpm lint ok in 4.6 s`, `pnpm check ok in 52.8 s`,
   `Test Files 895 passed | 18 skipped (913)`, `verify: pnpm test ok in 862.5 s`, `verify: ok in 862.6 s`,
   exit 0 (wall clock 14m22.9s).
   The first run failed after 944.9 s on two flakes caused by other test files running at the same time:
   - `restore/source.test.ts`: pg_dump hit a `pgboss_t_*` schema that another file had just dropped. The file passes on its own; nothing was changed.
   - the lock probe of `call.test.ts` hit a deadlock (40P01). It locked `integration_connections` and then `connector_calls`, while `tenant_fn.purge_tenant` in another file deletes in table-name order (`connector_calls` first). The probe now locks in the purge's order. The check itself is unchanged: both tables are still locked ACCESS EXCLUSIVE, and the 55P03 control case still passes.
   The second run passed.
2. **`pnpm test packages/server/test/connectors` passes:** `Test Files 8 passed (8)`, `Tests 129 passed (129)`.
   How long each new or changed file took inside `pnpm verify`:
   - `whatsapp-cloud.test.ts`: 0.35 s (12 tests)
   - `meta-messaging.test.ts`: 0.05 s (9 tests)
   - `call.test.ts`: 1.47 s (28 tests, 8 of them new)
   - `leak.test.ts`: 5.54 s (15 tests, 1 new)
   - `registry.test.ts`: 0.01 s
   - `inbox-meta.live.test.ts`: 0 s (skipped)
3. **`node tools/checks/egress-only.mjs` exits 0:** `egress-only ok: 1937 files read, 632 server files checked for outward calls, 10 allowed in tools/checks/egress-allow.json`.
4. **Without the `META_LIVE_*` variables, `pnpm test:live inbox-meta` prints the skip line:** it printed `live inbox-meta: skipped`, then `Test Files 1 skipped (1)`.
5. **Each operation with its method, host and path** (`V` = `v27.0`, `DEFAULT_GRAPH_API_VERSION` of `inbox/meta/graph.ts`):

   `whatsapp_cloud` (feature `inbox.whatsapp`):
   - Hosts: `graph.facebook.com` and `lookaside.fbsbx.com`.
   - Settings: `phoneNumberId` and `businessAccountId`, both digits.
   - Secret: `accessToken`, sent only as `authorization: Bearer {{secret:accessToken}}`.

   | operation | method | host | path |
   |---|---|---|---|
   | send_message | POST | graph.facebook.com | `/V/{phoneNumberId}/messages` (the adapter's text, interactive or template body) |
   | mark_read | POST | graph.facebook.com | `/V/{phoneNumberId}/messages` (`readBody`, optional typing indicator) |
   | media_info | GET | graph.facebook.com | `/V/{mediaId}?phone_number_id={phoneNumberId}` |
   | media_download (raw) | GET | lookaside.fbsbx.com only | the media URL given (token in header; 25 MiB, 3 redirects, 15 s) |
   | templates_list | GET | graph.facebook.com | `/V/{businessAccountId}/message_templates?fields=id,name,language,status,category,components,rejected_reason&limit=100[&after=]` (5 MiB) |
   | account_check (the connection test) | GET | graph.facebook.com | `/V/{businessAccountId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating` |

   `meta_messaging` (feature `inbox.meta`):
   - Hosts: `graph.facebook.com`, `*.fbcdn.net`, `*.fbsbx.com` and `*.cdninstagram.com`.
   - Settings: `pageId` (required) and `instagramAccountId` (optional), both digits.
   - Secret: `pageAccessToken`, sent only as a Bearer header placeholder.

   | operation | method | host | path |
   |---|---|---|---|
   | send_message | POST | graph.facebook.com | `/V/{pageId}/messages` (`recipient`, then `messaging_type: RESPONSE`, or `MESSAGE_TAG` + `tag: HUMAN_AGENT`, plus `message`; or a `sender_action` alone) |
   | media_download (raw) | GET | a host under `*.fbcdn.net`, `*.fbsbx.com` or `*.cdninstagram.com`, never the apex | the CDN link given (no token sent; 25 MiB, 3 redirects, 15 s) |
   | account_check (the connection test) | GET | graph.facebook.com | `/V/me?fields=id,name,instagram_business_account{id,username}` |
   | user_profile | GET | graph.facebook.com | `/V/{userId}?fields=name` (messenger) or `fields=name,username` (instagram) |

   Every operation has `readError` = `graphErrorDetail`, which returns `{ code, error_subcode, type, usage }`.

What the tests prove:
- Each connector has a refusal case: a media URL on another host, an apex, a placeholder, another scheme, port or user, a bad setting, and a bad message or id.
- The token is sent in the header only. It never appears in a URL or in the gate's record, and none is sent to a CDN link.
- `call.test.ts` has new cases:
  - `readError`: the detail is cleaned of injected and named secrets, in its keys too; the call record, audit and outbox hold no part of it.
  - No detail is returned when `readError` throws, returns null or returns too much, or when the operation has no `readError` (`http` behaves as before).
  - `raw`: the bytes come back cleaned, with every byte value around the cleaned stretch unchanged; the content type is returned; the record holds no body; the default 1 MiB limit can be raised to the operation's own limit, and a larger answer is `response_too_large`; an operation that is not raw gets no bytes.
- `leak.test.ts` adds one case covering both connectors:
  - It plants both tokens through `connections.create` (and checks that a token with a space is refused) and runs `connections.test` on each.
  - It calls all 10 operations through `callConnector`. A Graph 400 echoes the token into every field the detail reads, and the media download bytes are added as sinks; the positive controls show the tokens reached the server only in headers.
  - The sink counts and the sealed-box count (9 → 11) are updated.

## Deviations

- **Labels:** the brief named `packages/server/src/connectors/locales/en.json`, but connector labels live in the client catalog `packages/i18n/locales/en.json` under namespace `connectors`. That is where `registry.test.ts` and the screens read them, so they went there, and `ar-XB.json` was regenerated with `pnpm i18n:test-language`. The server file holds only text the server sends itself, and these connectors send none. (DECISIONS)
- **Shared helpers:** the pieces both connectors use (token check, JSON reading, `graphErrorDetail`, `mediaUrlOf`, the media policy) are in `types/whatsapp-cloud.ts`, and `meta-messaging.ts` imports them, so no new file was added outside the step's paths.
- **The 25 MiB limit:** `META_MEDIA_MAX_BYTES` is its own constant, kept equal to `MAX_ATTACHMENT_BYTES` by a test. Importing `adapters/object-store.ts` (through `inbox/meta/media.ts`) would pull adapter code into the registry that server-admin reads, which `registry.test.ts` forbids.
- **`send_message` inputs:**
  - `whatsapp_cloud` takes the whole message body that the adapter builds with its port of `send.ts` (TINB2S04) and only checks it, so `textBody` and `templateBody` are not ported twice.
  - `meta_messaging` takes `recipientId`, plus `message` or `senderAction`, plus `humanAgent`, and sets `messaging_type` and the `HUMAN_AGENT` tag itself. (DECISIONS)
- **Error detail shape:** flat, `{ code, error_subcode, type, usage }`. `usage` (the usage header, for rate-limit waits) is an addition, so `classifyGraphError` of `inbox/meta/errors.ts` can be fed directly. `callConnector` drops a detail over 2,048 characters, or one that `readError` fails to read. (DECISIONS)
- **List outputs:** `templates` and `phoneNumbers` are returned but not declared in `output`, because the shared contract's output types are `text`, `number`, `boolean` and `date` only.
- **Tests outside the step's paths:**
  - `registry.test.ts` now expects the four connector keys and the two new feature keys, adds refusal cases for a bad `readError` or `raw`, and its no-adapter-import check covers the two new files.
  - The `call.test.ts` lock probe order was changed (see Done when 1).
- **`autobuild/FABLE_OWED.md`:** that line is for the independent reviewer; builders write nothing under `autobuild/` except their report (rule 11).

## Skipped

- The live check `pnpm test:live inbox-meta` needs a Meta app, a test number and its token. This is `docs/HUMAN_TODO.md` entry 9.TINB2-2. Variables: `META_LIVE_ACCESS_TOKEN`, `META_LIVE_PHONE_NUMBER_ID`, `META_LIVE_BUSINESS_ACCOUNT_ID`, added empty with a comment to `.env.example`.

## Reuse (rules 14, 15)

- Reused: `defineConnector`, `callConnector`, the connection secret box, the outgoing-call gate (including its redirect and wildcard host checks), and the request builders of `inbox/meta/graph.ts` (TINB2S02). No new HTTP client and no new secret store.
- Ported (request shapes only, from source commit 5e75fe36), each with a THIRD_PARTY.md row:
  - whatsapp `send.ts` (`readBody` and the body shapes), `server/templates.ts` paging, and the `server/connections.ts` phone-number read;
  - messenger-instagram `send.ts` (`RESPONSE`, `HUMAN_AGENT_TAG`, sender actions);
  - `META_MEDIA_HOST_SUFFIXES`.
- New code: `user_profile` and `account_check` via `/me`, which have no equivalent in the source.
- No search was needed: this step is platform-specific glue around existing code.

## UI deferred

None. No screen was built. The existing connections and admin connector screens list the two new types from the catalog.
