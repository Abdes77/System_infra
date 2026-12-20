// `POST /api/inbox/hooks/test`: the test channel's webhook (docs/design/part-36.md D4, D5 and 5;
// autobuild/SPEC.md QINB.12). Ported from the owner's repository
// (`packages/pipeline/src/ingest/webhook.ts`, `handleWebhook`, see THIRD_PARTY.md) onto the
// pattern of `email-events.ts`.
//
// The route is open to the internet on any host, and a tenant id never comes from the request:
//   1. The body is read as its exact bytes, at most 1 MiB (`413`), and kept only when it is valid
//      UTF-8 (the text then encodes back to the same bytes, which the signature covers).
//   2. The account id is read from the unproven body for one use: `inbox_route_find('test',
//      account)`, which names the tenant and the channel. Then `getTenantDb(tenantId)`, the
//      channel row (it must be that test channel of that account) and its secret, opened from its
//      box. Nothing else of the tenant is read, and nothing is written, before step 3.
//   3. The signature (HMAC-SHA256 over `<timestamp>.<body>`, 5 minutes either side, constant-time
//      comparison) is checked with the channel's secret, or with a fixed dummy secret when the
//      account, the channel or its secret is unknown, so both answer `401` after the same work.
//   4. Proven: a channel that is not `active`, or a tenant that is not active or lacks
//      `inbox.core` or `inbox.test`, also answers `401` and writes nothing.
//   5. The body is parsed (`400` for one the adapter cannot read), every message is staged with
//      `stageInbound` (a repeat of a provider id stages nothing) and every delivery status is
//      applied (`signals.ts`, forward only). `204`; `503` with `retry-after` when a status arrived
//      while its message was being sent, so the provider delivers the body again (its messages
//      are staged once all the same). Then the conversation signals (TINB3S07, `applySignals`): a
//      reply from the provider's own app holds the lead. Every message, status and signal must
//      name the proven channel's account (`400` otherwise).
// No answer echoes anything of the request, and nothing of the body or the secret is logged.
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { bodyLimit } from 'hono/body-limit';
import { scrubError } from '../adapters/scrub.ts';
import { SecretsUnavailableError } from '../connectors/secret-box.ts';
import type { ChannelContext, ParsedWebhook, WebhookRequest } from '../inbox/channels/contract.ts';
import { channelAdapter } from '../inbox/channels/registry.ts';
import { openChannelSecrets } from '../inbox/channels/secrets.ts';
import { testChannelSecret } from '../inbox/channels/test/adapter.ts';
import { TEST_CHANNEL_SECRET_NAME, TEST_HOOK_PATH } from '../inbox/channels/test/webhook.ts';
import { applySignals, applyStatuses } from '../inbox/signals.ts';
import { stageInbound } from '../inbox/stage.ts';
import { errorResponse, tooLarge } from '../middleware/errors.ts';
import type { RouteModule } from './types.ts';

export const INBOX_TEST_HOOK_PATH = TEST_HOOK_PATH;
/** The largest webhook body read: 1 MiB. */
export const INBOX_HOOK_MAX_BYTES = 1024 * 1024;
/** The features a tenant needs for its test channel to take webhooks. */
export const INBOX_TEST_HOOK_FEATURES = ['inbox.core', 'inbox.test'] as const;
/** Seconds a provider is asked to wait before it delivers a body with a held status again. */
export const INBOX_HOOK_RETRY_SECONDS = 5;

/**
 * The secret checked when the account, its channel or its secret is unknown: the signature is
 * computed all the same, and the answer is `401` whatever it says.
 */
const DUMMY_SECRET = 'inbox-test-hook-dummy-secret-never-valid';

/** The id of a dummy channel context; never a channel's. */
const NIL_ID = '00000000-0000-0000-0000-000000000000';

const REQUEST_ID = 'inbox.hooks.test';

/** The account id the unproven body names, or null. Read for the route lookup only. */
function claimedAccount(rawBody: string): string | null {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const account = (json as Record<string, unknown>).accountId;
  if (typeof account !== 'string' || account.length === 0 || account.length > 200) return null;
  // No stored id holds U+0000 and the database refuses it as text: an unknown account.
  return account.includes('\u0000') ? null : account;
}

/** The test channel the route names: its row and opened secret, read before any proof. */
interface FoundChannel {
  tenantId: string;
  db: TenantDb;
  id: string;
  status: string;
  externalId: string;
  settings: unknown;
  secret: string | null;
}

async function findChannel(account: string): Promise<FoundChannel | null> {
  const route = await platformApi().inbox_route_find('test', account);
  if (!route) return null;
  const db = getTenantDb(route.tenantId);
  const [row] = await db.read((tx) =>
    tx.query<{
      id: string;
      kind: string;
      status: string;
      external_id: string;
      settings: unknown;
      secret_box: unknown;
    }>(
      `select id, kind, status, external_id, settings, secret_box from tenant.inbox_channels
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, route.channelId],
    ),
  );
  if (row?.kind !== 'test' || row.external_id !== account) return null;
  let secret: string | null = null;
  if (row.secret_box !== null && row.secret_box !== undefined) {
    try {
      const opened = openChannelSecrets(route.tenantId, {
        id: row.id,
        kind: 'test',
        externalId: row.external_id,
        settings: row.settings,
        secretBox: row.secret_box,
      });
      secret = testChannelSecret(opened);
    } catch (error) {
      if (!(error instanceof SecretsUnavailableError)) throw error;
    }
  }
  return {
    tenantId: route.tenantId,
    db,
    id: row.id,
    status: row.status,
    externalId: row.external_id,
    settings: row.settings,
    secret,
  };
}

/** Whether the channel's tenant is active and has the test channel's features. */
async function tenantTakesHooks(tenantId: string): Promise<boolean> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return false;
  return INBOX_TEST_HOOK_FEATURES.every((key) => runtime.features.includes(key));
}

export function inboxHooksRoute(): RouteModule {
  return {
    name: 'inbox-hooks',
    stage: 'open',
    mount(app) {
      app.post(
        INBOX_TEST_HOOK_PATH,
        bodyLimit({
          maxSize: INBOX_HOOK_MAX_BYTES,
          onError: (c) => tooLarge(c.get('requestId')),
        }),
        async (c) => {
          const requestId = c.get('requestId');
          const unauthorized = () => errorResponse('UNAUTHENTICATED', undefined, requestId);
          // 1. The exact bytes.
          const bytes = new Uint8Array(await c.req.arrayBuffer());
          if (bytes.byteLength > INBOX_HOOK_MAX_BYTES) return tooLarge(requestId);
          let rawBody: string | null;
          try {
            rawBody = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
          } catch {
            rawBody = null;
          }
          const request: WebhookRequest = {
            method: 'POST',
            url: c.req.url,
            headers: Object.fromEntries(c.req.raw.headers.entries()),
            query: {},
            rawBody: rawBody ?? '',
          };

          // 2. The route and the secret, from the account the body names.
          const account = rawBody === null ? null : claimedAccount(rawBody);
          const channel = account === null ? null : await findChannel(account);

          // 3. The signature, with the channel's secret or the dummy one.
          const adapter = channelAdapter('test');
          const context: ChannelContext = {
            channelId: channel?.id ?? NIL_ID,
            tenantId: channel?.tenantId ?? NIL_ID,
            kind: 'test',
            externalId: channel?.externalId ?? 'unknown',
            credentials: { [TEST_CHANNEL_SECRET_NAME]: channel?.secret ?? DUMMY_SECRET },
            settings: channel?.settings ?? {},
          };
          const verification = adapter.verify
            ? await adapter.verify(request, context)
            : { outcome: 'rejected' as const, reason: 'no_verify' };
          if (
            rawBody === null ||
            channel === null ||
            channel.secret === null ||
            verification.outcome !== 'verified'
          ) {
            return unauthorized();
          }

          // 4. A channel or tenant that takes no webhooks.
          if (channel.status !== 'active' || !(await tenantTakesHooks(channel.tenantId))) {
            return unauthorized();
          }

          // 5. Messages staged, statuses applied.
          let parsed: ParsedWebhook | null;
          try {
            parsed = adapter.parse ? await adapter.parse(request) : null;
          } catch {
            parsed = null;
          }
          if (parsed === null) return c.body(null, 400);
          if (
            [...parsed.messages, ...parsed.statuses, ...parsed.signals].some(
              (item) => item.externalAccountId !== channel.externalId,
            )
          ) {
            return c.body(null, 400);
          }
          try {
            for (const message of parsed.messages) {
              await stageInbound(channel.db, { id: channel.id, kind: 'test' }, message, {
                requestId: REQUEST_ID,
              });
            }
            const counts = await applyStatuses(channel.db, channel.id, parsed.statuses, {
              requestId: REQUEST_ID,
            });
            if (counts.retry > 0) {
              return c.body(null, 503, { 'retry-after': String(INBOX_HOOK_RETRY_SECONDS) });
            }
            // A reply from the provider's own app holds the lead (TINB3S07).
            await applySignals(channel.db, channel.id, parsed.signals, { requestId: REQUEST_ID });
          } catch (error) {
            console.error(`inbox: hook_failed kind=test ${scrubError(error)}`);
            throw error;
          }
          return c.body(null, 204);
        },
      );
    },
  };
}
