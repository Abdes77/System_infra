// The names on a card (docs/design/part-46.md D5): what an id in the input of an action is called
// by the person who confirms it. Every name is read with the caller's own rights: through the
// `list` or `get` procedure of its group behind the gate (`callAsUser`), through the caller's
// record store, or from the caller's own configuration. A reader lives for one card, and so does
// what it read. An id without a name ends the card (`CardHiddenError`): nobody can judge it.
import { effectiveConfig, type LiveObject, parseConfigDoc, type StoredObject } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { ForbiddenError, ValidationError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { isSystemField } from '@erp/records/model';
import { parseSlotId } from '@erp/scheduling';
import { ORPCError } from '@orpc/server';
import { parseMentions } from '../comments/mentions.ts';
import { readableComment } from '../comments/store.ts';
import { findRegistration } from '../finance/registrations.ts';
import { boundInbox, messageItemOf } from '../inbox/leads.ts';
import { InboxBindingError } from '../inbox/records.ts';
import { columns, invoicingTypes } from '../invoicing/context.ts';
import { shownPayment } from '../invoicing/payments.ts';
import type { TenantContext } from '../middleware/context.ts';
import { passesGate } from '../middleware/gate.ts';
import { reportable } from '../middleware/procedure-errors.ts';
import { listPeople } from '../notifications/people.ts';
import { findTemplate } from '../print/template.ts';
import { localeOf } from '../procedures/approvals.ts';
import { callerOf } from '../procedures/comments.ts';
import { ButtonStartError, checkButtonStart } from '../procedures/workflows.ts';
import { purchasingTypes } from '../purchasing/context.ts';
import { readScheduleBinding } from '../schedule/binding.ts';
import { webhookEvent } from '../webhooks/events.ts';
import { readDelivery } from '../webhooks/store.ts';
import { webhookText } from '../webhooks/text.ts';
import { listHooks } from '../workflows/hooks.ts';
import { textIn } from '../workflows/render.ts';
import type { CardRow, CardTools, CardType, CardValue, IdKind } from './rules/index.ts';
import { callAsUser, contractProcedures, GateRefusedError } from './run.ts';
import { screenRows } from './screen-rows.ts';
import { type SettingNow, settingRows } from './setting-rows.ts';
import { assistantText } from './text.ts';
import { oneLine } from './unseen.ts';

/** The card is `hidden`: it names something the caller may not see, or that is not there. */
export class CardHiddenError extends Error {
  constructor() {
    super('the card is hidden');
    this.name = 'CardHiddenError';
  }
}

/** Whether an error says "not for this caller, or not there"; anything else is a failure. */
export const isRefusal = (error: unknown): boolean =>
  error instanceof CardHiddenError ||
  error instanceof GateRefusedError ||
  error instanceof NotFoundError ||
  error instanceof ForbiddenError ||
  error instanceof ValidationError ||
  error instanceof InboxBindingError ||
  (error instanceof ORPCError && !reportable(error));

/** An id as people know it, and what else says which one it is. */
export interface Named {
  value: CardValue;
  /** The field type of `value` when it is not a text. */
  type?: string;
  rows?: CardRow[];
}

export interface CardReader extends CardTools {
  lang: string;
  /** What an id names; null when the caller cannot see it. */
  named(kind: IdKind, id: string, beside: Members): Promise<Named | null>;
}

type Members = Record<string, unknown>;
type Listed = Record<string, unknown> & { name: string };

/** The pages of a list that are read for one id. */
const PAGES_MAX = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value.trim());

const row = (key: string, value: CardValue, type?: string): CardRow => ({
  labelKey: `assistant:card.${key}`,
  ...(type === undefined ? {} : { type }),
  value,
});

/** A name, or null for an empty one: an id nobody gave a name names nothing. */
const nameOf = (value: unknown, rows?: CardRow[]): Named | null =>
  typeof value === 'string' && value.trim() !== ''
    ? { value: oneLine(value), ...(rows ? { rows } : {}) }
    : null;

/** The reader of one card of `input`. */
export async function cardReader(ctx: TenantContext, input: unknown): Promise<CardReader> {
  const lang = await localeOf(ctx);
  const own = (key: string) => assistantText(`assistant.card.${key}`, lang);
  const text = (map: Record<string, string>) => oneLine(textIn(map, lang));
  const hide = (): never => {
    throw new CardHiddenError();
  };

  // ---------- the procedures of the groups, each asked once ----------

  const metaOf = (path: string) => {
    const procedure = contractProcedures().get(path);
    if (!procedure) throw new Error(`the contract has no procedure "${path}"`);
    return procedure.meta;
  };
  const passes = (path: string) => passesGate(ctx, metaOf(path));
  const asked = new Map<string, Promise<unknown>>();
  function call<T>(path: string, given?: unknown): Promise<T> {
    const key = `${path} ${JSON.stringify(given)}`;
    const answer = asked.get(key) ?? callAsUser(ctx, path, metaOf(path), given);
    asked.set(key, answer);
    return answer as Promise<T>;
  }
  const byId = <T>(items: readonly T[], id: string, key = 'id'): T | undefined =>
    items.find((item) => (item as Members)[key] === id);
  /** The item of a list in pages, looked for page by page. */
  async function inPages(path: string, list: string, limit: number, id: string) {
    let cursor: string | null = null;
    for (let page = 0; page < PAGES_MAX; page += 1) {
      const answer: Members = await call(path, { limit, ...(cursor === null ? {} : { cursor }) });
      const found = byId(answer[list] as Listed[], id);
      cursor = answer.nextCursor as string | null;
      if (found !== undefined || cursor === null) return found;
    }
    return undefined;
  }

  // ---------- types and records ----------

  function type(id: unknown): CardType {
    const found = ctx.config.recordTypes.find((t) => t.id === String(id).toLowerCase());
    const access = found && (ctx.policy.types[found.id] ?? ctx.policy.all);
    if (!found || !access?.read.allow) return hide();
    return {
      id: found.id,
      name: found.name,
      fields: found.fields
        .filter((f) => !f.unpublished && !access.hidden.includes(f.id))
        .map((f) => (f.computed || isSystemField(found, f) ? { ...f, filled: true } : f)),
    };
  }
  async function values(typeId: string, id: unknown): Promise<Members> {
    const found = isUuid(id) ? await ctx.store.get(type(typeId).id, id.toLowerCase()) : null;
    return found?.values ?? hide();
  }
  /** The label of a record; without one the first text the caller sees of it. */
  async function recordName(typeId: string, id: string, rows?: CardRow[]): Promise<Named | null> {
    const shown = type(typeId);
    const labels = await ctx.store.labels(shown.id, [id]);
    if (!Object.hasOwn(labels, id)) return null;
    const label = nameOf(labels[id], rows);
    if (label !== null) return label;
    const held = await values(shown.id, id);
    const texts = shown.fields.filter((f) =>
      ['text', 'longText', 'email', 'phone'].includes(f.type),
    );
    const first = texts.map((f) => held[f.id]).find((v) => nameOf(v) !== null);
    return nameOf(first, rows);
  }
  const fieldOf = (typeId: unknown, id: string): Named | null => {
    const types = typeId === undefined ? ctx.config.recordTypes.map((t) => t.id) : [typeId];
    for (const each of types) {
      const rule = ctx.policy.types[String(each)] ?? ctx.policy.all;
      if (typeId === undefined && !rule?.read.allow) continue;
      const shown = type(each);
      const field = byId(shown.fields, id);
      if (!field) continue;
      const rows = typeId === undefined ? [row('type', text(shown.name))] : undefined;
      return nameOf(text(field.name), rows);
    }
    return null;
  };

  // ---------- the objects of the draft ----------

  /** The objects by id: of the layers, as published, in the draft, and those this input adds. */
  async function draftObjects(): Promise<Map<string, LiveObject>> {
    const objects = new Map<string, LiveObject>();
    if (!passes('builder.draftGet')) return objects;
    const draft = await loadConfigInput(ctx.tenant.id, {
      preview: { stack: 'full', readOnly: true },
    });
    const published = effectiveConfig(await loadConfigInput(ctx.tenant.id)).objects;
    const known: StoredObject[] = [
      ...draft.layers.flatMap((layer) => parseConfigDoc(layer.doc).objects),
      ...published,
      ...effectiveConfig(draft).objects,
    ];
    for (const object of known) {
      if (object.body !== undefined) objects.set(object.id, object as LiveObject);
    }
    // An object the change adds is called what the change calls it, but never in the place of one
    // that is there.
    for (const op of ((input as Members)?.ops as unknown[] | undefined) ?? []) {
      const added = (op as { object?: LiveObject } | null)?.object;
      if (typeof added?.id !== 'string' || typeof added.body !== 'object') continue;
      if (added.body !== null && !objects.has(added.id)) objects.set(added.id, added);
    }
    return objects;
  }
  let draft: Promise<Map<string, LiveObject>> | undefined;
  async function draftName(id: string): Promise<string | null> {
    draft ??= draftObjects();
    const objects = await draft;
    const object = objects.get(id);
    if (!object) return null;
    const body = object.body as { typeId?: string } & Record<string, unknown>;
    const map = body.name ?? body.title ?? body.label;
    const called =
      (typeof map === 'object' && map !== null ? text(map as Record<string, string>) : '') ||
      oneLine(String(object.key));
    const owner = object.kind === 'field' ? objects.get(String(body.typeId)) : undefined;
    const name = owner?.kind === 'record_type' ? `${text(owner.body.name)} / ${called}` : called;
    const kind = own(`objectKinds.${object.kind}`);
    return assistantText('assistant.card.object', lang, { kind, name });
  }

  // ---------- one entry per kind ----------

  const person = async (id: string): Promise<Named | null> => {
    const [found] = await listPeople(ctx.tenant.id, { ids: [id] });
    if (!found) return null;
    // Somebody without a name is known by their address, to those who manage the members.
    return nameOf(found.name) ?? (passes('members.list') ? kinds.member(id, {}) : null);
  };
  const inboxRecord = async (key: 'inbox_conversation' | 'lead', id: string) =>
    recordName((await boundInbox(ctx.db))[key].typeId, id);
  const rowOf = (key: string, found: Named | null): CardRow[] =>
    found === null ? [] : [row(key, found.value)];
  const labelRow = (record: unknown): CardRow[] =>
    rowOf('record', nameOf((record as { label?: unknown } | null)?.label));
  async function buttonOf(id: unknown) {
    if (typeof id !== 'string') return null;
    try {
      const { body, typeId } = await checkButtonStart(ctx, { workflowId: id.toLowerCase() });
      return { name: body.name, typeId };
    } catch (error) {
      if (error instanceof ButtonStartError) return null;
      throw error;
    }
  }
  async function withMentions(body: string): Promise<string> {
    let shown = body;
    for (const id of parseMentions(body)) {
      // A mention of nobody here is plain text to the comment store too.
      if ((await listPeople(ctx.tenant.id, { ids: [id] })).length === 0) continue;
      const found = await person(id);
      if (found === null) return hide();
      shown = shown.replace(new RegExp(`@\\[${id}\\]`, 'gi'), () => `@${String(found.value)}`);
    }
    return shown;
  }

  const kinds: Record<IdKind, (id: string, beside: Members) => Promise<Named | null>> = {
    type: async (id) => nameOf(text(type(id).name)),
    field: async (id, beside) => fieldOf(beside.typeId, id),
    record: (id, beside) => recordName(String(beside.typeId), id),
    person,
    member: async (id) => {
      const { members } = await call<{ members: Listed[] }>('members.list');
      const found = byId(members, id, 'userId');
      if (!found) return null;
      return nameOf(found.name ? `${found.name} (${found.email})` : found.email);
    },
    role: async (id) => {
      const found = byId(ctx.config.roles, id);
      return found ? nameOf(text(found.name)) : null;
    },
    invitation: async (id) => {
      const { invitations } = await call<{ invitations: Listed[] }>('members.list');
      return nameOf(byId(invitations, id)?.email);
    },
    unit: async (id) => {
      const { units } = await call<{ units: { name: Record<string, string> }[] }>('org.unitsList');
      const found = byId(units, id);
      return found ? nameOf(text(found.name)) : null;
    },
    group: async (id) => {
      const { groups } = await call<{ groups: { name: Record<string, string> }[] }>(
        'org.groupsList',
      );
      const found = byId(groups, id);
      return found ? nameOf(text(found.name)) : null;
    },
    connection: async (id) =>
      nameOf(byId((await call<{ items: Listed[] }>('connections.list')).items, id)?.name),
    sender: async (id) => {
      const found = byId((await call<{ items: Listed[] }>('emailSenders.list')).items, id);
      return found ? nameOf(`${found.displayName} (${found.address})`) : null;
    },
    channel: async (id) =>
      nameOf(byId((await call<{ items: Listed[] }>('inbox.channels.list')).items, id)?.name),
    conversation: async (id) => {
      if (!passes('inbox.conversations.get')) return null;
      const b = (await boundInbox(ctx.db)).inbox_conversation;
      const leadId = (await values(b.typeId, id))[b.fields.lead];
      const lead = isUuid(leadId) ? await kinds.lead(leadId, {}).catch(noName) : null;
      return (await recordName(b.typeId, id, rowOf('lead', lead))) ?? lead;
    },
    lead: async (id) => (passes('inbox.leads.list') ? inboxRecord('lead', id) : null),
    message: async (id) => {
      if (!passes('inbox.messages.list')) return null;
      const b = await boundInbox(ctx.db);
      const item = await messageItemOf(ctx.db, ctx.store, b, id);
      const body = item.row.values[b.inbox_message.fields.body];
      if (typeof body !== 'string' || body.trim() === '') return null;
      const { conversationId } = item;
      const thread = conversationId
        ? await kinds.conversation(conversationId, {}).catch(noName)
        : null;
      return { value: body, rows: [...rowOf('conversation', thread), ...(thread?.rows ?? [])] };
    },
    comment: async (id) => {
      if (!passes('comments.list')) return null;
      const found = await readableComment(callerOf(ctx), id);
      const record = await recordName(found.type_id, found.record_id);
      const author = (await person(found.author_id))?.value ?? own('unknown');
      const rows = [...rowOf('record', record), row('author', author)];
      return { value: await withMentions(found.body), rows };
    },
    mentions: async (body) => ({ value: await withMentions(body) }),
    fact: async (id) => {
      const all = { includeArchived: true };
      const { items } = await call<{ items: Listed[] }>('knowledge.items.list', all);
      return nameOf(byId(items, id)?.title);
    },
    source: async (id) =>
      nameOf(byId((await call<{ sources: Listed[] }>('knowledge.sources.list')).sources, id)?.url),
    // Nothing tells a person which picture an id is, and a card draws none.
    picture: async () => null,
    // From what every member reads: a member may check a VAT number for an entity.
    entity: async (id) => {
      const { entities } = await call<{ entities: Listed[] }>('money.context');
      const found = byId(entities, id);
      return found ? nameOf(`${found.name} (${found.code})`) : null;
    },
    registration: async (id) => {
      if (!passes('finance.tax.registrations.list')) return null;
      const found = await findRegistration(ctx.db, id);
      if (!found) return null;
      const { country, region, scheme, vatNumber, legalEntityId } = found;
      const entity = await kinds.entity(legalEntityId, {});
      const place = [country, region, scheme, vatNumber].filter(Boolean).join(' ');
      return nameOf(place, rowOf('entity', entity));
    },
    // A draft has no number yet: it is known by its buyer, as a posting would fill that in, by what
    // kind of document it is, its company and its day.
    invoice: async (id) => {
      const types = passes('invoicing.documents.calculate') ? invoicingTypes(ctx.schema) : null;
      if (types === null) return null;
      const held = await values(types.invoice.id, id);
      const fields = columns(types.invoice);
      const at = (column: string) => held[fields[column] ?? ''];
      const customer =
        types.customer !== null && isUuid(at('customer_id'))
          ? await recordName(types.customer.id, String(at('customer_id'))).catch(noName)
          : null;
      const kind = byId(type(types.invoice.id).fields, fields.kind ?? '')?.options;
      const called = kind && byId(kind, String(at('kind')));
      const day = at('issue_date');
      const rows = [
        ...(called ? [row('kind', text(called.label))] : []),
        ...rowOf('entity', await kinds.entity(String(at('legal_entity_id')), {})),
        ...(typeof day === 'string' ? [row('day', day, 'date')] : []),
      ];
      return nameOf(at('number'), rows) ?? nameOf(at('buyer_name') || customer?.value, rows);
    },
    // By its amount, its day and its invoice, to who may list the payments of that invoice.
    payment: async (id) => {
      const found = passes('invoicing.payments.list') ? await shownPayment(ctx, id) : null;
      const invoice = found && (await kinds.invoice(found.documentId, {}));
      if (!found || !invoice) return null;
      const rows = [row('paidOn', found.paidOn, 'date'), ...rowOf('invoice', invoice)];
      return { value: found.amount, type: 'money', rows };
    },
    // As an invoice; a draft has no number yet and is known by its supplier.
    purchaseOrder: async (id) => {
      const types = passes('purchasing.orders.calculate') ? purchasingTypes(ctx.schema) : null;
      if (types === null) return null;
      const held = await values(types.order.id, id);
      const fields = columns(types.order);
      const at = (column: string) => held[fields[column] ?? ''];
      const supplierId = at('supplier_id');
      const supplier = isUuid(supplierId)
        ? await recordName(types.supplier.id, supplierId).catch(noName)
        : null;
      const day = at('order_date');
      const rows = [
        ...rowOf('entity', await kinds.entity(String(at('legal_entity_id')), {})),
        ...(typeof day === 'string' ? [row('day', day, 'date')] : []),
      ];
      return nameOf(at('number'), rows) ?? nameOf(supplier?.value, rows);
    },
    // Only a line of the order the same call names: another one would be refused there.
    purchaseOrderLine: async (id, beside) => {
      const types = passes('purchasing.orders.calculate') ? purchasingTypes(ctx.schema) : null;
      if (types === null) return null;
      const held = await values(types.orderLine.id, id);
      const fields = columns(types.orderLine);
      const at = (column: string) => held[fields[column] ?? ''];
      if (at('order_id') !== String(beside.id).toLowerCase()) return null;
      const productId = at('product_id');
      const product = isUuid(productId)
        ? await recordName(types.product.id, productId).catch(noName)
        : null;
      return nameOf(at('description')) ?? nameOf(product?.value);
    },
    // By its number, and always with its order; a draft has no number yet and is known by the order.
    purchaseReceipt: async (id) => {
      const types = passes('purchasing.orders.calculate') ? purchasingTypes(ctx.schema) : null;
      if (types === null) return null;
      const held = await values(types.receipt.id, id);
      const fields = columns(types.receipt);
      const at = (column: string) => held[fields[column] ?? ''];
      const orderId = at('order_id');
      const order = isUuid(orderId) ? await kinds.purchaseOrder(orderId, {}).catch(noName) : null;
      const day = at('receipt_date');
      const days = typeof day === 'string' ? [row('day', day, 'date')] : [];
      const number = nameOf(at('number'), [...rowOf('purchaseOrder', order), ...days]);
      return number ?? nameOf(order?.value, days);
    },
    // Only a line of the receipt the same call names, by the order line named with it, which must be
    // one of the receipt's order: a draft's line has no text of its own yet. When it receives another
    // order line by then, the posting is refused.
    purchaseReceiptLine: async (id, beside) => {
      const types = passes('purchasing.orders.calculate') ? purchasingTypes(ctx.schema) : null;
      if (types === null) return null;
      const held = await values(types.receiptLine.id, id);
      const fields = columns(types.receiptLine);
      const receiptId = held[fields.receipt_id ?? ''];
      if (!isUuid(receiptId) || receiptId !== String(beside.id).toLowerCase()) return null;
      const receipt = await values(types.receipt.id, receiptId);
      const orderId = receipt[columns(types.receipt).order_id ?? ''];
      return kinds.purchaseOrderLine(String(beside.orderLineId), { id: orderId });
    },
    notification: async (id) =>
      nameOf((await inPages('notifications.list', 'items', 50, id))?.title),
    device: async (id) => {
      const mine = byId((await call<{ devices: Listed[] }>('offline.devices')).devices, id);
      if (mine) return nameOf(mine.label);
      if (!passes('offline.devicesAll')) return null;
      const { devices } = await call<{ devices: Listed[] }>('offline.devicesAll');
      const found = byId(devices, id);
      if (!found) return null;
      return nameOf(found.label, rowOf('person', await person(String(found.userId))));
    },
    portalUser: async (id) => {
      const found = await inPages('portalUsers.list', 'users', 100, id);
      return found ? nameOf(`${found.name} (${found.email})`) : null;
    },
    page: async (id) => {
      const found = byId(ctx.config.pages, id);
      return found ? nameOf(text(found.title)) : null;
    },
    printed: async (id, beside) => {
      const found = findTemplate(ctx.config, String(beside.pageId), 'print.document');
      if (!found) return null;
      const { typeId } = found.settings;
      return recordName(typeId, id, [row('type', text(type(typeId).name))]);
    },
    output: async (id) => {
      const found = await call<Members>('print.outputGet', { outputId: id });
      return nameOf(found.title, [row('format', String(found.format))]);
    },
    import: async (id) => {
      const found = await call<Members>('records.importStatus', { importId: id });
      return nameOf(found.status, [
        row('rows', Number(found.rows)),
        row('rowsDone', Number(found.done)),
      ]);
    },
    importSchedule: async (id) =>
      nameOf(byId((await call<{ items: Listed[] }>('importSchedules.list')).items, id)?.name),
    dataSource: async (id) => {
      const found = ctx.config.dataSources?.find((source) => source.id === id);
      return found ? nameOf(text(found.name)) : null;
    },
    // Known by the text its next number would have.
    counter: async (scope, { fieldId }) => {
      const { counters } = await call<{ counters: Members[] }>('money.numbering.list');
      const found = counters.find((c) => c.scope === scope && c.fieldId === fieldId);
      return nameOf(found?.sample);
    },
    file: async (id, { typeId, recordId }) => {
      if (recordId !== undefined) {
        const { files } = await call<{ files: Listed[] }>('files.info', { typeId, recordId });
        const held = byId(files, id);
        if (held) return nameOf(held.name);
      }
      const { files } = await call<{ files: Listed[] }>('files.pending', { fileIds: [id] });
      return nameOf(byId(files, id)?.name);
    },
    slot: async (id) => {
      const start = parseSlotId(id);
      return start === null ? null : { value: start.toISOString(), type: 'dateTime' };
    },
    booking: async (id) => {
      const booking = (await readScheduleBinding(ctx.db)).bindings?.schedule_booking;
      if (!booking || !passes('schedule.bookings.upcoming')) return null;
      const at = (await values(booking.typeId, id))[booking.fields.starts_at];
      const rows = typeof at === 'string' ? [row('startsAt', at, 'dateTime')] : [];
      return recordName(booking.typeId, id, rows);
    },
    workflow: async (id) =>
      nameOf(byId((await call<{ items: Listed[] }>('workflows.list')).items, id)?.name),
    button: async (id) => {
      const found = await buttonOf(id);
      return found ? nameOf(text(found.name)) : null;
    },
    buttonRecord: async (id, beside) => {
      const typeId = (await buttonOf(beside.workflowId))?.typeId;
      if (!typeId) return null;
      return recordName(typeId, id, [row('type', text(type(typeId).name))]);
    },
    run: async (id) => {
      const { run } = await call<{ run: Members }>('workflows.runGet', { runId: id });
      const startedAt = row('startedAt', String(run.startedAt), 'dateTime');
      return nameOf(run.workflowName, [...labelRow(run.record), startedAt]);
    },
    webhook: async (id) => {
      if (!passes('workflowHooks.list')) return null;
      const hook = byId(await listHooks(ctx.db), id);
      if (!hook) return null;
      const { workflowId } = hook;
      const { items } = await call<{ items: Listed[] }>('workflowHooks.list', { workflowId });
      const workflow = await kinds.workflow(workflowId, {});
      return nameOf(byId(items, id)?.url, rowOf('workflow', workflow));
    },
    endpoint: async (id) =>
      nameOf(byId((await call<{ items: Listed[] }>('webhooks.list')).items, id)?.name),
    delivery: async (id) => {
      const found = passes('webhooks.deliveries') ? await readDelivery(ctx.db, id) : null;
      const event = found && webhookEvent(found.topic);
      if (!event) return null;
      const { typeId, recordId } = found;
      const rows = rowOf('endpoint', await kinds.endpoint(found.endpointId, {}));
      if (typeId !== null && recordId !== null) {
        const record = await recordName(typeId, recordId).catch(noName);
        rows.push(row('record', record?.value ?? own('unknown')));
      }
      return nameOf(webhookText(event.labelKey, lang), rows);
    },
    approval: async (id) => {
      const found = await call<Members>('approvals.get', { id });
      return nameOf(found.title || found.workflowName, labelRow(found.record));
    },
    draft: async (id) => {
      const name = await draftName(id);
      if (name !== null) return { value: name };
      return (await person(id)) ?? (await kinds.connection(id, {}));
    },
    share: async (id) => {
      const found = await inPages('screens.sharedList', 'items', 50, id);
      if (!found) return null;
      const recipients = found.recipients as { address: string }[];
      return nameOf(found.title, [
        row('kind', String(found.kind)),
        row('createdAt', String(found.createdAt), 'dateTime'),
        row(
          'emails',
          recipients.map(({ address }) => address),
        ),
      ]);
    },
    // Its own rows name it (`screenRows`); an id that comes here is one they left out.
    block: async () => null,
    filter: async (id, beside) => {
      const field = fieldOf(String(beside.typeId), id);
      if (field) return field;
      const targets = type(beside.typeId).fields.flatMap((f) => f.targetTypeId ?? []);
      for (const target of new Set([String(beside.typeId), ...targets])) {
        const record = await recordName(target, id).catch(noName);
        if (record) return record;
      }
      return (await person(id)) ?? (await kinds.unit(id, {}));
    },
  };

  async function named(kind: IdKind, id: string, beside: Members): Promise<Named | null> {
    try {
      return await kinds[kind](isUuid(id) ? id.trim().toLowerCase() : id, beside);
    } catch (error) {
      return noName(error);
    }
  }

  const name: CardTools['name'] = async (kind, id, beside = {}, otherwise) => {
    const found = typeof id === 'string' ? await named(kind, id, beside) : null;
    return found === null ? (otherwise ?? hide()) : String(found.value);
  };

  return {
    lang,
    named,
    type,
    values,
    text,
    own,
    hide,
    name,
    lockedThrough: async (legalEntityId, area) => {
      const { locks } = await call<{ locks: Members[] }>('finance.periods.list', { legalEntityId });
      return (byId(locks, String(area), 'area')?.lockedThrough as string | undefined) ?? null;
    },
    screen: (doc) => screenRows(ctx, doc, { name, hide }),
    setting: async (module, key, change) => {
      const view = await call<{ settings: SettingNow[] }>('settings.module.get', { module });
      const now = byId(view.settings, String(key), 'key');
      const person = (id: string, otherwise?: string) => name('person', id, {}, otherwise);
      const words = { lang, own, person, hide };
      return settingRows({ module: String(module), key: String(key), now }, change, words);
    },
  };
}

/** No name for a refusal; any other error is thrown on. */
function noName(error: unknown): null {
  if (isRefusal(error)) return null;
  throw error;
}
