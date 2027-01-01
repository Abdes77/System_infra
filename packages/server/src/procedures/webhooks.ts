// `webhooks`: the addresses a workspace sends its events to (docs/design/part-09.md 4.3;
// docs/DECISIONS.md, "T09E plan"). The request path has checked the feature `webhooks.core` (else
// NOT_FOUND) and the grant `manageMembers` (else FORBIDDEN) before a handler runs. The reads and
// writes are those of ../webhooks/store.ts; this file holds the rules of who may do what:
//
// - A call carries what the endpoint's role may see, so `create`, `resume`, and `update` of where
//   it sends, what it sends or its start need a caller who holds all of that role
//   (`actingAs`): else an administrator could have a wider role's data sent to an address of
//   their own. The role, the caller's rights and the schema are those of the published
//   configuration, never a draft's or a preview's, and they are judged again in the transaction
//   that writes, on the version it holds: a publish or a role taken away meanwhile counts.
// - `create`, `update`, `rotateSecret` and `resume` ask the grant `manageMembers` once more there too,
//   as the making of an API key does: the request path's answer may be older than the write.
// - `create`, `update`, `rotateSecret` and `resume` are refused to a support session before any
//   other check: it must leave no lasting copy of the workspace's data behind, and its sign-in
//   always counts as fresh.
// - `create`, `rotateSecret`, `resume`, and `update` of the address or the status need a sign-in
//   of the last 15 minutes.
// - The id of a record in a delivery is shown only to a caller who may read that record now.

import { effectiveConfig, rolesOf, toSchemaView } from '@erp/config';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { parseUrl } from '@erp/egress';
import { ForbiddenError, NotFoundError } from '@erp/records';
import { egress } from '../adapters/egress.ts';
import { assertFreshSignIn, SIGNIN_FRESH_SECONDS } from '../auth/index.ts';
import { holdingPublished } from '../delegation.ts';
import { isOwnHost } from '../domain.ts';
import { takeHourlySlot } from '../limits/hourly-slots.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { sendWebhook } from '../webhooks/deliver.ts';
import { webhookEvents } from '../webhooks/events.ts';
import { webhookLimit } from '../webhooks/limits.ts';
import { webhookBody } from '../webhooks/payload.ts';
import {
  createEndpoint,
  type EndpointAddress,
  type EndpointRead,
  listDeliveries,
  listEndpoints,
  MAX_WEBHOOK_TESTS_PER_HOUR,
  type RoleCheck,
  readEndpoint,
  recentWebhookTests,
  recordWebhookTest,
  redeliver,
  removeEndpoint,
  resumeEndpoint,
  rotateEndpointSecret,
  updateEndpoint,
  WEBHOOK_TEST_TOPIC,
  WebhookVersionError,
} from '../webhooks/store.ts';
import { webhookText } from '../webhooks/text.ts';
import { callerHolder, holderIn, NOBODY } from '../workflows/caller-holder.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { type PublishHolder, serviceRoleIssues } from '../workflows/publish-check.ts';
import { localeOf, readableRecords } from './approvals.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

type Issue = ValidationError['issues'][number];
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const DELIVERIES_PAGE = 20;

/** Runs a handler and answers the refusals of the checks and the store with the contract's errors. */
const guarded = <T>(errors: unknown, run: () => Promise<T>): Promise<T> =>
  mapped(errors as Raise, async () => {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof WebhookVersionError)) throw error;
      throw (errors as Raise).CONFLICT?.({ data: { reason: 'version' } }) ?? error;
    }
  });

/** Refuses a support session. */
function assertNotStaff(t: TenantContext, errors: unknown): void {
  if (t.actor.staffId) throw (errors as Raise).FORBIDDEN?.();
}

/** The step-up; an absent sign-in time (a context without a sign-in) is stale. */
const assertFresh = (t: TenantContext): void =>
  assertFreshSignIn(
    { authenticatedAt: t.session.authenticatedAt ?? new Date(0) },
    SIGNIN_FRESH_SECONDS,
  );

const refuseIfAny = (issues: readonly Issue[]): void => {
  if (issues.length > 0) throw new ValidationError([...issues]);
};

const endpointLimit = (t: TenantContext): number => webhookLimit(t.limits, 'webhooks.endpoints');

/** The endpoint `id` of the caller's workspace. */
async function endpointOf(t: TenantContext, id: string): Promise<EndpointRead> {
  const endpoint = await readEndpoint(t.db, id);
  if (!endpoint) throw new NotFoundError('unknown webhook endpoint');
  return endpoint;
}

// ---------- the checks of what is given ----------

/** The events the workspace can ask for: those whose feature it has. */
const offeredEvents = (t: TenantContext) =>
  webhookEvents().filter((e) => e.subscribable !== false && t.features.includes(e.feature));

/** The address in the form the URL parser gives it, or the code of why no call may go there. */
async function addressOf(given: string): Promise<EndpointAddress | { refused: string }> {
  const parsed = parseUrl(given);
  if (parsed === null) return { refused: 'host_not_allowed' };
  const { href, hostname } = parsed;
  // A placeholder of the gate, as given or once the parser took tabs and line ends out: an
  // endpoint has no secrets a call may name.
  const placeholder = [given, href].some((url) => url.includes('{{secret:'));
  // The parser may make the text longer than the table takes.
  if (placeholder || href.length > 2000) return { refused: 'host_not_allowed' };
  const checked = egress().check(href, { hosts: [hostname] });
  if (!checked.ok) return { refused: checked.code };
  if (await isOwnHost(checked.host)) return { refused: 'self_host' };
  return { url: href, host: checked.host };
}

/** What of an endpoint a caller gives, checked; `issues` is empty when all of it is allowed. */
async function checkedInput(
  t: TenantContext,
  given: {
    url?: string | undefined;
    events?: readonly string[] | undefined;
    typeIds?: readonly string[] | null | undefined;
  },
) {
  const issues: Issue[] = [];
  let address: EndpointAddress | undefined;
  if (given.url !== undefined) {
    const found = await addressOf(given.url);
    if ('refused' in found) {
      issues.push({ path: 'url', code: 'invalid_url', message: found.refused });
    } else address = found;
  }
  const events = given.events && [...new Set(given.events)];
  if (events) {
    const offered = new Set(offeredEvents(t).map((e) => e.topic));
    const unknown = events.filter((topic) => !offered.has(topic));
    if (unknown.length > 0) {
      issues.push({ path: 'events', code: 'unknown_event', message: unknown.join(', ') });
    }
  }
  const typeIds = given.typeIds && [...new Set(given.typeIds)];
  if (typeIds) {
    const published = await publishedConfig(t.db.tenantId);
    const known = new Set(
      published?.effective.objects.filter((o) => o.kind === 'record_type').map((o) => o.id),
    );
    const unknown = typeIds.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      issues.push({ path: 'typeIds', code: 'unknown_type', message: unknown.join(', ') });
    }
  }
  return { issues, address, events, typeIds };
}

/** Refuses a caller who does not manage members, by the rights they hold where it is asked. */
const assertManages = (holder: PublishHolder): void => {
  if (holder.grants.manageMembers !== true) throw new ForbiddenError();
};

/** Runs `write` with the check that the caller manages members, for its transaction. */
const asManager = <T>(t: TenantContext, write: (manages: RoleCheck) => Promise<T>): Promise<T> =>
  holdingPublished(t.db.tenantId, (stack, hold) =>
    write(async (tx) => {
      await hold(tx);
      const { userId } = t.actor;
      assertManages(userId ? await holderIn(tx, stack, userId) : NOBODY);
    }),
  );

/**
 * Runs `write` when the caller may have an endpoint act as the role `roleId`; else refuses with
 * `issues` and why. `write` hands its check to the store, which asks it in the transaction, and
 * there that they still manage members.
 */
async function actingAs<T>(
  t: TenantContext,
  roleId: string,
  issues: readonly Issue[],
  write: (mayActAs: RoleCheck) => Promise<T>,
): Promise<T> {
  const notFound: Issue = { path: 'roleId', code: 'role_not_found' };
  if ((await publishedConfig(t.db.tenantId)) === null) throw new ValidationError([notFound]);
  return holdingPublished(t.db.tenantId, async (stack, hold) => {
    const effective = effectiveConfig(stack);
    const [role] = rolesOf(effective, [roleId]);
    const roleIssues = (holder: PublishHolder): Issue[] => {
      if (!role) return [notFound];
      const exceeds = serviceRoleIssues(holder, toSchemaView(effective), role);
      if (exceeds.length === 0) return [];
      return [{ path: 'roleId', code: 'run_as_exceeds', message: JSON.stringify(exceeds) }];
    };
    // Staff have no holder; they were refused before, and would hold nothing here.
    refuseIfAny([...issues, ...roleIssues((await callerHolder(t)) ?? NOBODY)]);
    return write(async (tx) => {
      await hold(tx);
      const { userId } = t.actor;
      const holder = userId ? await holderIn(tx, stack, userId) : NOBODY;
      refuseIfAny(roleIssues(holder));
      assertManages(holder);
    });
  });
}

// ---------- the procedures ----------

export const webhooks = {
  events: impl.webhooks.events.handler(async ({ context }) => {
    const t = tenantContext(context);
    const lang = await localeOf(t);
    return {
      events: offeredEvents(t).map((e) => ({
        topic: e.topic,
        label: webhookText(e.labelKey, lang),
      })),
    };
  }),

  list: impl.webhooks.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    const [endpoints, published] = await Promise.all([
      listEndpoints(t.db),
      publishedConfig(t.db.tenantId),
    ]);
    const roleNames = new Map(
      published?.effective.objects.flatMap((o) =>
        o.kind === 'role' ? [[o.id, o.body.name] as const] : [],
      ),
    );
    return {
      items: endpoints.map(({ roleId, ...endpoint }) => ({
        ...endpoint,
        role: { id: roleId, name: roleNames.get(roleId) ?? null },
      })),
      limit: endpointLimit(t),
    };
  }),

  create: impl.webhooks.create.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      assertNotStaff(t, errors);
      assertFresh(t);
      const { id, name, roleId } = input;
      const { issues, address, events, typeIds } = await checkedInput(t, input);
      return actingAs(t, roleId, issues, (mayActAs) => {
        const endpoint = {
          id,
          name,
          ...(address as EndpointAddress),
          events: events as string[],
          typeIds: typeIds ?? null,
          roleId,
        };
        return createEndpoint(t.db, t.actor, endpoint, endpointLimit(t), mayActAs);
      });
    }),
  ),

  update: impl.webhooks.update.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      assertNotStaff(t, errors);
      const { id, expectedVersion, name, status } = input;
      if (input.url !== undefined || status !== undefined) assertFresh(t);
      const { roleId, version } = await endpointOf(t, id);
      if (version !== expectedVersion) throw new WebhookVersionError();
      const { issues, address, events, typeIds } = await checkedInput(t, input);
      const sendsOtherwise =
        input.url !== undefined ||
        input.events !== undefined ||
        input.typeIds !== undefined ||
        status === 'active';
      const change = { name, address, events, typeIds, status };
      const write = (mayWrite: RoleCheck) =>
        updateEndpoint(
          t.db,
          t.actor,
          { id, expectedVersion, roleId, change },
          endpointLimit(t),
          mayWrite,
        );
      if (sendsOtherwise) return actingAs(t, roleId, issues, write);
      refuseIfAny(issues);
      return asManager(t, write);
    }),
  ),

  rotateSecret: impl.webhooks.rotateSecret.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      assertNotStaff(t, errors);
      assertFresh(t);
      return asManager(t, (manages) => rotateEndpointSecret(t.db, t.actor, input.id, manages));
    }),
  ),

  remove: impl.webhooks.remove.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      await removeEndpoint(t.db, t.actor, input.id);
      return { ok: true as const };
    }),
  ),

  test: impl.webhooks.test.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      const recorded = await recentWebhookTests(t.db, input.id);
      const { id: endpointId, name, target, at } = await endpointOf(t, input.id);
      if (!takeHourlySlot(`${t.db.tenantId}:${endpointId}`, recorded, MAX_WEBHOOK_TESTS_PER_HOUR)) {
        refuseIfAny([{ path: 'id', code: 'rate_limited' }]);
      }
      const eventId = newId();
      const event = { id: eventId, topic: WEBHOOK_TEST_TOPIC, createdAt: at };
      const body = webhookBody(event, { endpointId, name });
      // With no transaction open: a receiver may take 10 seconds to answer.
      const outcome = await sendWebhook(target, { id: eventId, body });
      await recordWebhookTest(t.db, t.actor, { endpointId, eventId, at }, outcome);
      const { status, code, ms } = outcome;
      return {
        ok: code === null,
        ...(status === null ? {} : { status }),
        ...(code === null ? {} : { code }),
        ms: ms ?? 0,
      };
    }),
  ),

  deliveries: impl.webhooks.deliveries.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      const { endpointId, status, cursor, limit = DELIVERIES_PAGE } = input;
      const page = await listDeliveries(t.db, endpointId, { status, cursor, limit });
      const readable = await readableRecords(t.store, page.items);
      return {
        items: page.items.map(({ typeId, recordId, ...delivery }) => ({
          ...delivery,
          recordId: readable.has(`${typeId}/${recordId}`) ? recordId : null,
        })),
        nextCursor: page.nextCursor,
      };
    }),
  ),

  redeliver: impl.webhooks.redeliver.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      await redeliver(t.db, t.actor, input.deliveryId);
      return { ok: true as const };
    }),
  ),

  resume: impl.webhooks.resume.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      assertNotStaff(t, errors);
      assertFresh(t);
      const { id, roleId } = await endpointOf(t, input.id);
      return actingAs(t, roleId, [], (mayActAs) =>
        resumeEndpoint(t.db, t.actor, { id, roleId }, mayActAs),
      );
    }),
  ),
};
