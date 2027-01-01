// `POST /api/inbox/hooks/test`: the test channel's webhook (docs/design/part-36.md D4, D5 and 5;
// autobuild/SPEC.md QINB.12). Ported from the owner's repository
// (`packages/pipeline/src/ingest/webhook.ts`, `handleWebhook`, see THIRD_PARTY.md) onto the
// pattern of `email-events.ts`.
//
// The route is open to the internet on any host, and a tenant id never comes from the request:
//   1. The body is read as its exact bytes, at most 1 MiB (`413`), and kept only when it is valid
//      UTF-8 (the text then encodes back to the same bytes, which the signature covers).
//   2. The account id is read from the unproven body for one use: `inbox_route_find('test',
//      account)`, which names the tenant and the channel (none for a suspended, closed or shut
//      tenant, TINB2S15a). Then `getTenantDb(tenantId)`, the channel row (it must be that test
//      channel of that account) and its secret, opened from its box. Nothing else of the tenant
//      is read, and nothing is written, before step 3. Exactly one box is opened either way: the
//      channel's, or the dummy box of `inbox/refusal.ts` when the account, the channel or its box
//      is unknown.
//   3. The signature (HMAC-SHA256 over `<timestamp>.<body>`, 5 minutes either side, constant-time
//      comparison) is checked once with the channel's secret, or with a fixed dummy secret when
//      the account, the channel or its secret is unknown.
//   4. Proven: a channel that is not `active`, or a tenant that is not active or lacks
//      `inbox.core` or `inbox.test`, also answers `401` and writes nothing.
//   5. The body is parsed (`400` for one the adapter cannot read), every message is staged with
//      `stageInbound` (a repeat of a provider id stages nothing) and every delivery status is
//      applied (`signals.ts`, forward only). `204`; `503` with `retry-after` when a status arrived
//      while its message was being sent, so the provider delivers the body again (its messages
//      are staged once all the same). Then the signals (`applySignals`, TINB3S07): a reply from the
//      provider's own app holds the lead. Every message, status and signal must name the proven
//      channel's account (`400` otherwise).
// Every `401` is the one refusal of `inbox/refusal.ts`: the same status, headers (apart from
// `x-request-id`) and body, after the same work, sent no earlier than `INBOX_REFUSAL_FLOOR_MS`
// after the request started (TINB2S15b). A valid request is never delayed.
// No answer echoes anything of the request, and nothing of the body or the secret is logged.
//
// `GET` and `POST /api/inbox/hooks/meta`: Meta's one app webhook for every tenant's WhatsApp
// numbers, Pages and Instagram accounts (design D4, D5, 5 and 6; QINB.28, KINB4; TINB2S06), in this
// module beside the test channel's, with the same route lookup, staging and refusal:
//   - `GET`: the subscription handshake (`verifyMetaWebhook`): `200` with the challenge as plain
//     text only for the right `hub.verify_token` (`META_WEBHOOK_VERIFY_TOKEN`), else `403`.
//   - `POST`: the exact bytes, at most 1 MiB (`413`); `X-Hub-Signature-256` proven with
//     `META_APP_SECRET` (an HMAC over those bytes, constant-time) before anything of the body is
//     parsed or looked up; a missing or wrong signature, or no app secret, is the one `401` of
//     `inbox/refusal.ts`. Then each entry is mapped by its own account, never by another entry's:
//     a WhatsApp change by its `value.metadata.phone_number_id` (route `whatsapp`), an
//     account-level WhatsApp change by the entry's business account (route `whatsapp_account`),
//     a Page entry by its id (route `messenger`), an Instagram entry by its id (route
//     `instagram`). `inbox_route_find` names the tenant (only an active one); the channel row
//     (that kind, that account, `active` or `error`) and the tenant's features (`inbox.core` and
//     `inbox.whatsapp` or `inbox.meta`) must agree, else the entry is dropped; so is one whose
//     tenant another region's deployment serves (docs/design/part-31.md 2.18). A kept entry is
//     parsed by its adapter's per-entry parser, and its messages, statuses and signals are
//     staged and applied in that tenant only. `200` once every kept entry is done; a status that
//     must come again, or a failure, is `503` with `retry-after` (Meta delivers the body again;
//     a staged provider id is staged once).
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { bodyLimit } from 'hono/body-limit';
import { scrubError } from '../adapters/scrub.ts';
import type { ChannelContext, ParsedWebhook, WebhookRequest } from '../inbox/channels/contract.ts';
import { channelAdapter } from '../inbox/channels/registry.ts';
import { testChannelSecret } from '../inbox/channels/test/adapter.ts';
import { TEST_CHANNEL_SECRET_NAME, TEST_HOOK_PATH } from '../inbox/channels/test/webhook.ts';
import { metaAppIdFromEnv } from '../inbox/messenger/credentials.ts';
import { OBJECT_OF, parseMetaMessagingEntry } from '../inbox/messenger/webhook.ts';
import {
  META_SIGNATURE_HEADER,
  metaWebhookSecretsFromEnv,
  verifyMetaSignature,
  verifyMetaWebhook,
} from '../inbox/meta/signature.ts';
import {
  checkSignature,
  DUMMY_SIGNING_SECRET,
  NIL_ID,
  openInboxBox,
  refusalStart,
  refuseAfterFloor,
} from '../inbox/refusal.ts';
import {
  applyAccountSignals,
  applySignals,
  applyStatuses,
  type SignalChannel,
} from '../inbox/signals.ts';
import { stageInbound } from '../inbox/stage.ts';
import { ACCOUNT_EVENT_FIELDS } from '../inbox/whatsapp/events.ts';
import { parseWhatsAppEntry, WHATSAPP_OBJECT } from '../inbox/whatsapp/webhook.ts';
import { tooLarge } from '../middleware/errors.ts';
import { wrongRegionRefusal } from '../middleware/hosting.ts';
import type { RouteModule } from './types.ts';

export const INBOX_TEST_HOOK_PATH = TEST_HOOK_PATH;
/** The largest webhook body read: 1 MiB. */
export const INBOX_HOOK_MAX_BYTES = 1024 * 1024;
/** The features a tenant needs for its test channel to take webhooks. */
export const INBOX_TEST_HOOK_FEATURES = ['inbox.core', 'inbox.test'] as const;
/** Seconds a provider is asked to wait before it delivers a body with a held status again. */
export const INBOX_HOOK_RETRY_SECONDS = 5;

const REQUEST_ID = 'inbox.hooks.test';

/** Meta's webhook: one path for WhatsApp, Messenger and Instagram. */
export const INBOX_META_HOOK_PATH = '/api/inbox/hooks/meta';
/** The route kind of a WhatsApp Business Account (its account-level events). */
export const WHATSAPP_ACCOUNT_ROUTE = 'whatsapp_account';
/** The kinds of channel Meta's webhook serves. */
export type MetaHookKind = 'whatsapp' | 'messenger' | 'instagram';
/** The features a tenant needs for a channel of each kind to take Meta's webhooks. */
export const INBOX_META_HOOK_FEATURES: Readonly<Record<MetaHookKind, readonly string[]>> = {
  whatsapp: ['inbox.core', 'inbox.whatsapp'],
  messenger: ['inbox.core', 'inbox.meta'],
  instagram: ['inbox.core', 'inbox.meta'],
};

const META_REQUEST_ID = 'inbox.hooks.meta';
/**
 * The channel states that take Meta's webhooks: `active`, and `error` (set by the platform, not
 * by an administrator: a channel Meta blocked keeps its messages, and Meta's `unblock` must reach
 * it). A `paused`, `disabled` or `unverified` channel takes nothing.
 */
const META_RECEIVING: readonly string[] = ['active', 'error'];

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

/** The test channel the route names: its row and its box, read before any proof. */
interface FoundChannel {
  tenantId: string;
  db: TenantDb;
  id: string;
  status: string;
  externalId: string;
  settings: unknown;
  secretBox: unknown;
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
  return {
    tenantId: route.tenantId,
    db,
    id: row.id,
    status: row.status,
    externalId: row.external_id,
    settings: row.settings,
    secretBox: row.secret_box,
  };
}

/**
 * Whether the channel's tenant is active and has the test channel's features. The plan's, on purpose:
 * what the billing state takes away for now never loses a message a provider delivers. It is recorded,
 * and nothing acts on it meanwhile (`inbox/channel-allowance.ts`).
 */
async function tenantTakesHooks(tenantId: string): Promise<boolean> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (runtime?.status !== 'active') return false;
  return INBOX_TEST_HOOK_FEATURES.every((key) => runtime.features.includes(key));
}

// ---- Meta (TINB2S06) ----

/** An account id read from a proven body: a short string without U+0000, else null. */
function accountOf(value: unknown): string | null {
  const id = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  if (typeof id !== 'string' || id.length === 0 || id.length > 200) return null;
  return id.includes('\u0000') ? null : id;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * One part of a proven Meta body with the account it names: a channel's (a WhatsApp change of a
 * number, a Page entry, an Instagram entry) or a WhatsApp Business Account's (its account-level
 * changes). `parse` runs the adapter's per-entry parser on that part only.
 */
type MetaUnit =
  | { target: 'channel'; kind: MetaHookKind; account: string; parse: () => ParsedWebhook }
  | { target: 'account'; account: string; parse: () => ParsedWebhook };

const MESSAGE_FIELDS: ReadonlySet<string> = new Set(['messages', 'smb_message_echoes']);
const ACCOUNT_FIELDS: ReadonlySet<string> = new Set(ACCOUNT_EVENT_FIELDS);

/** The parts of a proven body, each with its own account; null for a body that is no webhook. */
function metaUnits(json: unknown, now: Date): MetaUnit[] | null {
  if (!isObject(json) || typeof json.object !== 'string' || !Array.isArray(json.entry)) {
    return null;
  }
  const units: MetaUnit[] = [];
  if (json.object === WHATSAPP_OBJECT) {
    for (const entry of json.entry) {
      if (!isObject(entry) || !Array.isArray(entry.changes)) continue;
      for (const change of entry.changes) {
        if (!isObject(change) || typeof change.field !== 'string') continue;
        // The entry with this change only, so each change is mapped by its own account.
        const one = { ...entry, changes: [change] };
        if (MESSAGE_FIELDS.has(change.field)) {
          const value = change.value;
          const metadata = isObject(value) ? value.metadata : undefined;
          const account = accountOf(isObject(metadata) ? metadata.phone_number_id : undefined);
          if (account === null) continue;
          units.push({
            target: 'channel',
            kind: 'whatsapp',
            account,
            parse: () => parseWhatsAppEntry(one, now),
          });
        } else if (ACCOUNT_FIELDS.has(change.field)) {
          const account = accountOf(entry.id);
          if (account === null) continue;
          units.push({ target: 'account', account, parse: () => parseWhatsAppEntry(one, now) });
        }
      }
    }
    return units;
  }
  const kind: MetaHookKind | null =
    json.object === OBJECT_OF.messenger
      ? 'messenger'
      : json.object === OBJECT_OF.instagram
        ? 'instagram'
        : null;
  if (kind === null) return units;
  const appId = metaAppIdFromEnv();
  for (const entry of json.entry) {
    if (!isObject(entry)) continue;
    const account = accountOf(entry.id);
    if (account === null) continue;
    units.push({
      target: 'channel',
      kind,
      account,
      parse: () => parseMetaMessagingEntry(entry, { channel: kind, appId, now }),
    });
  }
  return units;
}

/** Where a unit lands: its tenant, and for a channel's unit the channel. */
interface MetaTarget {
  tenantId: string;
  db: TenantDb;
  channel: SignalChannel | null;
}

/** The lookups of one request, so a body naming one account many times looks it up once. */
class MetaLookups {
  private readonly targets = new Map<string, Promise<MetaTarget | null>>();
  private readonly features = new Map<string, Promise<readonly string[] | null>>();

  find(unit: MetaUnit): Promise<MetaTarget | null> {
    const kind = unit.target === 'channel' ? unit.kind : WHATSAPP_ACCOUNT_ROUTE;
    const key = `${kind}\u0000${unit.account}`;
    let found = this.targets.get(key);
    if (found === undefined) {
      found =
        unit.target === 'channel'
          ? this.channel(unit.kind, unit.account)
          : this.account(unit.account);
      this.targets.set(key, found);
    }
    return found;
  }

  /**
   * The features of an active tenant, or null. The plan's, on purpose: see `tenantTakesHooks`.
   */
  private tenantFeatures(tenantId: string): Promise<readonly string[] | null> {
    let found = this.features.get(tenantId);
    if (found === undefined) {
      found = platformApi()
        .tenant_runtime(tenantId)
        .then((runtime) => (runtime?.status === 'active' ? runtime.features : null));
      this.features.set(tenantId, found);
    }
    return found;
  }

  private async takesHooks(tenantId: string, kind: MetaHookKind): Promise<boolean> {
    const features = await this.tenantFeatures(tenantId);
    return (
      features !== null && INBOX_META_HOOK_FEATURES[kind].every((key) => features.includes(key))
    );
  }

  /** The `active` channel of that kind and account, in a tenant that takes its hooks. */
  private async channel(kind: MetaHookKind, account: string): Promise<MetaTarget | null> {
    const route = await platformApi().inbox_route_find(kind, account);
    if (!route) return null;
    const db = getTenantDb(route.tenantId);
    const [row] = await db.read((tx) =>
      tx.query<{ id: string; kind: string; status: string; external_id: string }>(
        `select id, kind, status, external_id from tenant.inbox_channels
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, route.channelId],
      ),
    );
    if (row?.kind !== kind || row.external_id !== account) return null;
    if (!META_RECEIVING.includes(row.status)) return null;
    if (!(await this.takesHooks(route.tenantId, kind))) return null;
    return { tenantId: route.tenantId, db, channel: { id: row.id, kind, externalId: account } };
  }

  /** The tenant whose WhatsApp channel claimed the business account, when it takes the hooks. */
  private async account(account: string): Promise<MetaTarget | null> {
    const route = await platformApi().inbox_route_find(WHATSAPP_ACCOUNT_ROUTE, account);
    if (!route) return null;
    const db = getTenantDb(route.tenantId);
    const [row] = await db.read((tx) =>
      tx.query<{ kind: string }>(
        'select kind from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, route.channelId],
      ),
    );
    if (row?.kind !== 'whatsapp') return null;
    if (!(await this.takesHooks(route.tenantId, 'whatsapp'))) return null;
    return { tenantId: route.tenantId, db, channel: null };
  }
}

/** What handling one unit asks of the answer. */
type UnitResult = 'done' | 'dropped' | 'retry';

/** Stages and applies one unit in its own tenant only. */
async function handleMetaUnit(unit: MetaUnit, lookups: MetaLookups): Promise<UnitResult> {
  const target = await lookups.find(unit);
  if (target === null) return 'dropped';
  const parsed = unit.parse();
  const options = { requestId: META_REQUEST_ID };
  if (unit.target === 'account') {
    await applyAccountSignals(target.db, unit.account, parsed.signals, options);
    return 'done';
  }
  const channel = target.channel as SignalChannel;
  // The parser names the account of the part it read: anything else is not this channel's.
  const own = <T extends { channel: string; externalAccountId: string }>(items: readonly T[]) =>
    items.filter((item) => item.channel === unit.kind && item.externalAccountId === unit.account);
  for (const message of own(parsed.messages)) {
    await stageInbound(target.db, { id: channel.id, kind: unit.kind }, message, options);
  }
  const counts = await applyStatuses(target.db, channel.id, own(parsed.statuses), options);
  await applySignals(target.db, channel, own(parsed.signals), options);
  return counts.retry > 0 ? 'retry' : 'done';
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
          const startedAt = refusalStart();
          const requestId = c.get('requestId');
          const unauthorized = () => refuseAfterFloor(startedAt, requestId);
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

          // 2. The route and the secret, from the account the body names: one box opened, the
          //    channel's or the dummy one.
          const account = rawBody === null ? null : claimedAccount(rawBody);
          const channel = account === null ? null : await findChannel(account);
          const opened = openInboxBox(
            channel?.tenantId ?? null,
            channel === null
              ? null
              : {
                  id: channel.id,
                  kind: 'test',
                  externalId: channel.externalId,
                  settings: channel.settings,
                  secretBox: channel.secretBox,
                },
          );
          const secret = opened === null ? null : testChannelSecret(opened);

          // 3. The signature, with the channel's secret or the dummy one.
          const adapter = channelAdapter('test');
          const context: ChannelContext = {
            channelId: channel?.id ?? NIL_ID,
            tenantId: channel?.tenantId ?? NIL_ID,
            kind: 'test',
            externalId: channel?.externalId ?? 'unknown',
            credentials: { [TEST_CHANNEL_SECRET_NAME]: secret ?? DUMMY_SIGNING_SECRET },
            settings: channel?.settings ?? {},
          };
          const verify = adapter.verify;
          const verification = verify
            ? await checkSignature(() => verify.call(adapter, request, context))
            : { outcome: 'rejected' as const, reason: 'no_verify' };
          if (
            rawBody === null ||
            channel === null ||
            secret === null ||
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
            await applySignals(
              channel.db,
              { id: channel.id, kind: 'test', externalId: channel.externalId },
              parsed.signals,
              { requestId: REQUEST_ID },
            );
          } catch (error) {
            console.error(`inbox: hook_failed kind=test ${scrubError(error)}`);
            throw error;
          }
          return c.body(null, 204);
        },
      );

      // Meta's subscription handshake.
      app.get(INBOX_META_HOOK_PATH, (c) => {
        const verification = verifyMetaWebhook(
          { method: 'GET', url: c.req.url, headers: {}, query: c.req.query(), rawBody: '' },
          metaWebhookSecretsFromEnv(),
        );
        if (verification.outcome !== 'challenge') return c.body(null, 403);
        return c.body(verification.body, 200, { 'content-type': 'text/plain; charset=utf-8' });
      });

      // Meta's events: proven first, then each part in its own tenant.
      app.post(
        INBOX_META_HOOK_PATH,
        bodyLimit({
          maxSize: INBOX_HOOK_MAX_BYTES,
          onError: (c) => tooLarge(c.get('requestId')),
        }),
        async (c) => {
          const startedAt = refusalStart();
          const requestId = c.get('requestId');
          // 1. The exact bytes.
          const bytes = new Uint8Array(await c.req.arrayBuffer());
          if (bytes.byteLength > INBOX_HOOK_MAX_BYTES) return tooLarge(requestId);
          // 2. The app secret's signature over those bytes, before anything else.
          const { appSecret } = metaWebhookSecretsFromEnv();
          const header = c.req.header(META_SIGNATURE_HEADER);
          const proven = await checkSignature(() => verifyMetaSignature(appSecret, bytes, header));
          if (!proven) return refuseAfterFloor(startedAt, requestId);

          // 3. The body, now proven.
          let json: unknown;
          try {
            json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          } catch {
            return c.body(null, 400);
          }
          const units = metaUnits(json, new Date());
          if (units === null) return c.body(null, 400);

          // 4. Each part in the tenant of its own account.
          const lookups = new MetaLookups();
          let again = false;
          for (const unit of units) {
            try {
              if ((await handleMetaUnit(unit, lookups)) === 'retry') again = true;
            } catch (error) {
              // The tenant of the account is served by another region's deployment, so its
              // database was not opened (`WrongRegionError`): dropped like an account nobody has.
              // To be asked again would never help, and would hold up the other parts of the body.
              if (wrongRegionRefusal(error)) continue;
              // The other parts still land; Meta delivers the body again for this one.
              console.error(`inbox: hook_failed kind=meta ${scrubError(error)}`);
              again = true;
            }
          }
          if (again) {
            return c.body(null, 503, { 'retry-after': String(INBOX_HOOK_RETRY_SECONDS) });
          }
          return c.body(null, 200);
        },
      );
    },
  };
}
