// WhatsApp message templates (docs/design/part-36.md 4.3, D11; autobuild/SPEC.md QINB.25): the only
// messages WhatsApp lets a business send once the 24-hour customer-service window has closed. They
// are created and reviewed at Meta, mirrored in `tenant.inbox_wa_templates` (TINB2S01) by the job
// `inbox.whatsapp.templates.sync`, and sent by a member through `inbox.messages.send` with
// `template: { name, language, params }`.
//
// Ported from the owner's repository (see THIRD_PARTY.md): from
// `packages/channels/whatsapp/src/server/templates.ts` `templateVariables`, `renderTemplateBody`,
// `bodyOf`, `templateStatusOf` and the sync's paging and upsert (`createTemplateService().sync`);
// from `jobs.ts` the per-number loop in which a failing number is recorded and the others go on;
// from `fallback.ts` the parameter rules (values never empty, no newlines nor long runs of spaces)
// and the rendering of the sent text. Changed: the Graph calls go through the connector transport
// (`templates_list` of `whatsapp_cloud`, source `inbox`, one `tenant.connector_calls` row each);
// one `commitChange` per channel; the daily schedule runs per tenant with `inbox.whatsapp` (the
// source's cron read every business); a template's parameters are given by the member, positional
// (`{{1}}`) or named (`{{first_name}}`), and checked against its body here. Not ported: the
// template writes at Meta (create, remove: TINB2S10 and later), the status webhook's handler, and
// the automatic fallback that silently replaced a free text by a template (the spec refuses with
// a hint instead, docs/DECISIONS.md TINB2S07).
import {
  type Actor,
  commitChange,
  type Json,
  platformApi,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { waitsForDatabase } from '../../hosting/waits.ts';
import type { InboxBindings } from '../binding.ts';
import { connectorTransport } from '../channels/connector-transport.ts';
import type { OutboundMessage } from '../channels/contract.ts';
import { inboxText } from '../text.ts';
import { normalizeLanguage } from './events.ts';

/** The job that mirrors the templates of the tenant's WhatsApp channels. */
export const INBOX_WA_TEMPLATES_SYNC_JOB = 'inbox.whatsapp.templates.sync';
/** The schedule's interval: daily, besides the event the sync procedure queues. */
export const TEMPLATES_SYNC_EVERY_SECONDS = 86_400;
/** The event of a channel whose templates could not be read: `{ channelId, code }`. */
export const INBOX_WA_TEMPLATES_SYNC_FAILED = 'inbox.whatsapp.templates.sync_failed';
/** The event of a channel whose templates were mirrored: `{ channelId, synced }`. */
export const INBOX_WA_TEMPLATES_SYNCED = 'inbox.whatsapp.templates.synced';

/** The most pages of 100 templates read per channel (the source's bound). */
export const MAX_SYNC_PAGES = 20;
/** The most parameters a template send takes. */
export const MAX_TEMPLATE_PARAMS = 50;
/** The most characters of one parameter value. */
export const MAX_TEMPLATE_PARAM_LENGTH = 1024;
/** The table's bound on a template's components (`inbox_wa_templates_components_size`). */
const MAX_COMPONENTS_BYTES = 65_536;

/** The states of `tenant.inbox_wa_templates.status`. */
export type WaTemplateStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'paused'
  | 'disabled';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
const POSITION = /^[1-9][0-9]*$/;

/** The parameter names (or positions) a body uses, in order of first appearance. */
export function templateVariables(body: string): string[] {
  const seen: string[] = [];
  for (const match of body.matchAll(VARIABLE)) {
    const name = match[1] as string;
    if (!seen.includes(name)) seen.push(name);
  }
  return seen;
}

/** Whether a body's variables (`templateVariables`) are positions (`{{1}}`), not names. */
export function positionalVariables(variables: readonly string[]): boolean {
  return variables.length > 0 && variables.every((v) => POSITION.test(v));
}

/** Fills `{{name}}` (or `{{1}}`) placeholders; unknown ones stay as they are. */
export function renderTemplateBody(body: string, values: Readonly<Record<string, string>>): string {
  return body.replace(VARIABLE, (whole, name: string) =>
    Object.hasOwn(values, name) ? (values[name] as string) : whole,
  );
}

/** The body text of a template's components as Meta stores them. */
export function bodyOf(components: readonly unknown[]): string | null {
  for (const component of components) {
    if (component === null || typeof component !== 'object') continue;
    const record = component as Record<string, unknown>;
    if (String(record.type).toUpperCase() === 'BODY' && typeof record.text === 'string') {
      return record.text;
    }
  }
  return null;
}

/** What a template says around its body, as its reader sees it. */
export interface TemplateFrame {
  header?: string;
  footer?: string;
  /** The words on its buttons, in their order. */
  buttons?: string[];
}

/** The buttons that go out as they are; any other kind takes a value with each send. */
const PLAIN_BUTTONS = ['QUICK_REPLY', 'PHONE_NUMBER', 'URL'];

/**
 * The header, footer and buttons of a template that a send with body values alone can carry
 * (`templateMessage`); null for one that needs more, which Meta would refuse: a picture, video,
 * document or place as header, a variable in the header or in a button's address, or a part or
 * button this version does not know.
 */
export function plainFrame(components: readonly unknown[]): TemplateFrame | null {
  const frame: TemplateFrame = {};
  for (const component of components) {
    if (component === null || typeof component !== 'object') continue;
    const { type, format, text, buttons } = component as Record<string, unknown>;
    const said = typeof text === 'string' ? text : '';
    switch (String(type).toUpperCase()) {
      case 'BODY':
        break;
      case 'HEADER':
        if (String(format ?? 'TEXT').toUpperCase() !== 'TEXT' || said.includes('{{')) return null;
        if (said !== '') frame.header = said;
        break;
      case 'FOOTER':
        if (said !== '') frame.footer = said;
        break;
      case 'BUTTONS': {
        const words: string[] = [];
        for (const button of Array.isArray(buttons) ? buttons : []) {
          const { type: kind, text: word, url } = (button ?? {}) as Record<string, unknown>;
          if (!PLAIN_BUTTONS.includes(String(kind).toUpperCase())) return null;
          if (typeof url === 'string' && url.includes('{{')) return null;
          if (typeof word === 'string' && word !== '') words.push(word);
        }
        if (words.length > 0) frame.buttons = words;
        break;
      }
      default:
        return null;
    }
  }
  return frame;
}

/** Meta's template states (webhook `event` or API `status`) as ours. Null: leave as is. */
export function templateStatusOf(meta: string): WaTemplateStatus | null {
  switch (meta.toUpperCase()) {
    // A flagged template can still be sent; a pause follows if quality stays low.
    case 'APPROVED':
    case 'REINSTATED':
    case 'UNARCHIVED':
    case 'FLAGGED':
      return 'approved';
    case 'PENDING':
    case 'IN_APPEAL':
      return 'pending';
    case 'REJECTED':
      return 'rejected';
    case 'PAUSED':
      return 'paused';
    case 'DISABLED':
    case 'DELETED':
    case 'PENDING_DELETION':
    case 'ARCHIVED':
    case 'LOCKED':
    case 'LIMIT_EXCEEDED':
      return 'disabled';
    default:
      return null;
  }
}

// ---- Parameters and rendering ----

/** A template's parameters as a member gives them: positional, or by name. */
export type TemplateParams = readonly string[] | Readonly<Record<string, string>>;

/** What a template send is: the template and its parameters. */
export interface TemplateInput {
  name: string;
  language: string;
  params?: TemplateParams;
}

export type TemplateParamCheck =
  | {
      readonly ok: true;
      /** The values by variable (`"1"` for `{{1}}`), cleaned as Meta takes them. */
      readonly values: Readonly<Record<string, string>>;
      /** Positional (`{{1}}`) or named (`{{first_name}}`) parameters. */
      readonly positional: boolean;
    }
  | { readonly ok: false; readonly expected: number; readonly given: number };

/**
 * A parameter value as Meta takes it: no newlines, tabs or long runs of spaces, trimmed; null
 * when empty, too long or not text.
 */
function cleanValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.replace(/\s+/gu, ' ').trim();
  if (clean.length === 0 || clean.length > MAX_TEMPLATE_PARAM_LENGTH) return null;
  return clean;
}

/**
 * Whether `params` fill the variables of `body` exactly: a positional template (`{{1}}`…`{{n}}`)
 * takes a list of n values, a named one an object with exactly its names; every value is text that
 * is not empty once cleaned. `expected` is the number of variables, `given` the number of values.
 */
export function checkTemplateParams(
  body: string,
  params: TemplateParams | undefined,
): TemplateParamCheck {
  const variables = templateVariables(body);
  const positional = positionalVariables(variables);
  const given =
    params === undefined ? 0 : Array.isArray(params) ? params.length : Object.keys(params).length;
  const refused = { ok: false as const, expected: variables.length, given };
  if (variables.length === 0) {
    return given === 0 ? { ok: true, values: {}, positional: false } : refused;
  }
  if (given !== variables.length || params === undefined) return refused;
  const values: Record<string, string> = {};
  if (Array.isArray(params)) {
    if (!positional) return refused;
    // Positions 1…n, each once.
    for (let index = 0; index < params.length; index += 1) {
      const key = String(index + 1);
      const value = cleanValue(params[index]);
      if (!variables.includes(key) || value === null) return refused;
      values[key] = value;
    }
  } else {
    if (positional) return refused;
    for (const variable of variables) {
      const value = Object.hasOwn(params, variable)
        ? cleanValue((params as Record<string, string>)[variable])
        : null;
      if (value === null) return refused;
      values[variable] = value;
    }
  }
  return { ok: true, values, positional };
}

/** The `template` message of the channel contract for a checked template send. */
export function templateMessage(
  name: string,
  language: string,
  check: Extract<TemplateParamCheck, { ok: true }>,
): Extract<OutboundMessage, { kind: 'template' }> {
  const keys = Object.keys(check.values);
  if (check.positional) {
    return {
      kind: 'template',
      templateName: name,
      languageCode: language,
      variables: keys
        .sort((a, b) => Number(a) - Number(b))
        .map((key) => check.values[key] as string),
    };
  }
  return {
    kind: 'template',
    templateName: name,
    languageCode: language,
    variables: [],
    ...(keys.length === 0 ? {} : { namedVariables: { ...check.values } }),
  };
}

/**
 * The parameters as the message record keeps them (`template_params`, a JSON array): a list of
 * values for a positional template, a list of `{ name, value }` for a named one.
 */
export function encodeTemplateParams(check: Extract<TemplateParamCheck, { ok: true }>): string {
  const keys = Object.keys(check.values);
  if (check.positional) {
    return JSON.stringify(
      keys.sort((a, b) => Number(a) - Number(b)).map((key) => check.values[key] as string),
    );
  }
  return JSON.stringify(keys.map((name) => ({ name, value: check.values[name] as string })));
}

/** The parameters of a message record's `template_params`; null when it is not one of ours. */
export function decodeTemplateParams(stored: unknown): TemplateParams | null {
  if (stored === undefined || stored === null || stored === '') return [];
  if (typeof stored !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  if (parsed.every((item) => typeof item === 'string')) return parsed as string[];
  const named: Record<string, string> = {};
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) return null;
    const { name, value } = item as { name?: unknown; value?: unknown };
    if (typeof name !== 'string' || typeof value !== 'string') return null;
    named[name] = value;
  }
  return named;
}

/**
 * The `template` part of a stored message record, from its template fields: null when the record
 * is no template message (or the binding has no template fields), `invalid` when its fields
 * cannot be read back.
 */
export function storedTemplateMessage(
  bindings: InboxBindings,
  values: Readonly<Record<string, unknown>>,
): Extract<OutboundMessage, { kind: 'template' }> | 'invalid' | null {
  const f = bindings.inbox_message.fields;
  if (!f.template_name) return null;
  const name = values[f.template_name];
  if (typeof name !== 'string' || name.trim() === '') return null;
  const language = f.template_language ? values[f.template_language] : undefined;
  if (typeof language !== 'string' || language.trim() === '') return 'invalid';
  const params = decodeTemplateParams(f.template_params ? values[f.template_params] : undefined);
  if (params === null) return 'invalid';
  if (Array.isArray(params)) {
    return { kind: 'template', templateName: name, languageCode: language, variables: [...params] };
  }
  const named = params as Record<string, string>;
  return {
    kind: 'template',
    templateName: name,
    languageCode: language,
    variables: [],
    ...(Object.keys(named).length === 0 ? {} : { namedVariables: { ...named } }),
  };
}

/** A template send as `queueOutbound` records it: the rendered text and the record's fields. */
export interface ResolvedTemplate {
  name: string;
  language: string;
  /** `template_params` of the record. */
  params: string;
  /** The body with its parameters filled: the record's `body`. */
  text: string;
}

/**
 * Checks a template send on the WhatsApp channel `channelId` and renders it. Throws
 * `ValidationError` (path `template`): `inbox_template_not_approved` when the channel has no
 * template of that name and language in state `approved`, `inbox_template_params` when the
 * parameters do not fit its body. A template without a body text is sent as it is; its name is
 * the text kept in the record.
 */
export async function resolveTemplateSend(
  db: TenantDb,
  channelId: string,
  input: TemplateInput,
): Promise<ResolvedTemplate> {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const language =
    typeof input?.language === 'string' ? normalizeLanguage(input.language.trim()) : '';
  if (name.length === 0 || name.length > 512 || language.length < 2 || language.length > 15) {
    throw notApproved();
  }
  const [row] = await db.read((tx) =>
    tx.query<{ status: string; components: unknown }>(
      `select status, components from tenant.inbox_wa_templates
        where tenant_id = $1::uuid and channel_id = $2::uuid and name = $3 and language = $4`,
      [tx.tenantId, channelId, name, language],
    ),
  );
  if (row?.status !== 'approved') throw notApproved();
  const body = bodyOf(Array.isArray(row.components) ? row.components : []);
  const check = checkTemplateParams(body ?? '', input.params);
  if (!check.ok) {
    throw new ValidationError([
      {
        path: 'template',
        code: 'inbox_template_params',
        message: inboxText('error.inbox_template_params', {
          expected: check.expected,
          given: check.given,
        }),
      },
    ]);
  }
  const text = body === null ? name : renderTemplateBody(body, check.values).trim() || name;
  return { name, language, params: encodeTemplateParams(check), text };
}

function notApproved(): ValidationError {
  return new ValidationError([
    {
      path: 'template',
      code: 'inbox_template_not_approved',
      message: inboxText('error.inbox_template_not_approved'),
    },
  ]);
}

// ---- The sync job ----

/** One template as `templates_list` reads it (`whatsapp_cloud`'s `templateOf`). */
interface ListedTemplate {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string | null;
  components: Json[];
  rejectedReason: string | null;
}

function listedOf(item: unknown): ListedTemplate | null {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
  const t = item as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
  const id = text(t.id);
  const name = text(t.name);
  const language = text(t.language);
  const status = text(t.status);
  if (id === null || name === null || language === null || status === null) return null;
  const lang = normalizeLanguage(language);
  if (name.length > 512 || lang.length < 2 || lang.length > 15) return null;
  const components = Array.isArray(t.components) ? (t.components as Json[]) : [];
  // The table keeps at most 64 KiB of components (with room for the database's own spacing).
  if (new TextEncoder().encode(JSON.stringify(components)).byteLength > MAX_COMPONENTS_BYTES / 2) {
    return null;
  }
  return {
    id,
    name,
    language: lang,
    status,
    category: text(t.category),
    components,
    rejectedReason: text(t.rejectedReason),
  };
}

/** The WhatsApp channels the sync reads: those with a connection that are not disabled. */
async function syncChannels(
  db: TenantDb,
  only: string | null,
): Promise<{ id: string; connectionId: string }[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string; connection_id: string }>(
      `select id, connection_id from tenant.inbox_channels
        where tenant_id = $1::uuid and kind = 'whatsapp' and connection_id is not null
          and status in ('active', 'paused', 'error')
          and ($2::uuid is null or id = $2::uuid)
        order by id`,
      [tx.tenantId, only],
    ),
  );
  return rows.map((r) => ({ id: r.id, connectionId: r.connection_id }));
}

/**
 * A channel's listed templates; `complete` is false when Meta named a further page after the last
 * one read (`MAX_SYNC_PAGES`), so a template missing from the list may only be unread.
 */
type ListResult =
  | { ok: true; templates: ListedTemplate[]; complete: boolean }
  | { ok: false; code: string };

/** Every page of the channel's templates through the connector (source `inbox`). */
async function listTemplates(
  db: TenantDb,
  actor: Actor,
  channel: { id: string; connectionId: string },
  features: readonly string[],
  key: string,
): Promise<ListResult> {
  const transport = connectorTransport(db, actor, {
    connectionId: channel.connectionId,
    features,
  });
  const templates: ListedTemplate[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_SYNC_PAGES; page += 1) {
    const result = await transport.call(
      'templates_list',
      after === null ? {} : { after },
      `${key}:${channel.id}:${page}`,
    );
    if (!result.ok) return { ok: false, code: result.code };
    const listed = result.output.templates;
    for (const item of Array.isArray(listed) ? listed : []) {
      const template = listedOf(item);
      if (template) templates.push(template);
    }
    const next = result.output.after;
    after = typeof next === 'string' && next !== '' ? next : null;
    if (after === null) break;
  }
  return { ok: true, templates, complete: after === null };
}

/**
 * Mirrors the listed templates of one channel in one `commitChange`: each upserted by name and
 * language with its state mapped (`templateStatusOf`, `pending` for one Meta names otherwise); a
 * row Meta held before (`external_id` set) and no longer lists becomes `disabled`, but only when
 * the list is `complete` (a row past the last page read is not known to be gone); a draft never
 * submitted is left alone.
 */
async function storeTemplates(
  db: TenantDb,
  actor: Actor,
  channelId: string,
  templates: readonly ListedTemplate[],
  complete: boolean,
): Promise<number> {
  return commitChange(db, {
    actor,
    action: 'inbox.whatsapp.templates.sync',
    object: { kind: 'inbox_channel', id: channelId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const seen = new Set<string>();
      const names: string[] = [];
      const languages: string[] = [];
      for (const t of templates) {
        const key = JSON.stringify([t.name, t.language]);
        if (seen.has(key)) continue;
        seen.add(key);
        names.push(t.name);
        languages.push(t.language);
        const status = templateStatusOf(t.status) ?? 'pending';
        const reason =
          t.rejectedReason !== null && t.rejectedReason !== 'NONE' ? t.rejectedReason : null;
        await tx.query(
          `insert into tenant.inbox_wa_templates
             (tenant_id, channel_id, name, language, status, category, components, external_id,
              rejection_reason, synced_at)
           values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb, $8, $9, now())
           on conflict (tenant_id, channel_id, name, language) do update
             set status = excluded.status, category = excluded.category,
                 components = excluded.components, external_id = excluded.external_id,
                 rejection_reason = excluded.rejection_reason, synced_at = now()`,
          [
            tx.tenantId,
            channelId,
            t.name,
            t.language,
            status,
            t.category,
            JSON.stringify(t.components),
            t.id,
            reason ? reason.slice(0, 500) : null,
          ],
        );
      }
      if (!complete) return seen.size;
      await tx.query(
        `update tenant.inbox_wa_templates
            set status = 'disabled', rejection_reason = 'DELETED', synced_at = now()
          where tenant_id = $1::uuid and channel_id = $2::uuid and external_id is not null
            and status <> 'disabled'
            and (name, language) not in (select * from unnest($3::text[], $4::text[]))`,
        [tx.tenantId, channelId, names, languages],
      );
      return seen.size;
    },
    audit: (synced) => ({ channelId, synced }),
    events: (synced) => [{ topic: INBOX_WA_TEMPLATES_SYNCED, payload: { channelId, synced } }],
  });
}

/** Records a channel whose templates could not be read (the code only), and goes on. */
async function recordFailure(
  db: TenantDb,
  actor: Actor,
  channelId: string,
  code: string,
): Promise<void> {
  const safe = /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'sync_failed';
  await commitChange(db, {
    actor,
    action: 'inbox.whatsapp.templates.sync_failed',
    object: { kind: 'inbox_channel', id: channelId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({ channelId, code: safe }),
    events: () => [{ topic: INBOX_WA_TEMPLATES_SYNC_FAILED, payload: { channelId, code: safe } }],
  });
}

/** What one run of the sync did, per channel. */
export interface TemplatesSyncSummary {
  synced: { channelId: string; templates: number }[];
  failed: { channelId: string; code: string }[];
}

/**
 * The handler of `inbox.whatsapp.templates.sync`: on its event (`{ channelId }`, queued by the
 * sync procedure: that channel of the run's tenant only) and on the daily schedule (no payload:
 * every WhatsApp channel of the tenant). A channel whose list fails, or whose rows cannot be
 * written, is recorded (`inbox.whatsapp.templates.sync_failed`) and the others go on.
 */
export async function syncWhatsAppTemplates(ctx: JobContext): Promise<TemplatesSyncSummary> {
  const payload = ctx.event?.payload as { channelId?: unknown } | null | undefined;
  const named = payload?.channelId;
  if (named !== undefined && (typeof named !== 'string' || !UUID.test(named))) {
    return { synced: [], failed: [] };
  }
  const channels = await syncChannels(ctx.db, named ?? null);
  const summary: TemplatesSyncSummary = { synced: [], failed: [] };
  if (channels.length === 0) return summary;
  // The tenant's keys that are on: `callConnector` refuses a connector whose key is off.
  const features = (await platformApi().tenant_runtime(ctx.tenantId))?.features ?? [];
  for (const channel of channels) {
    let code: string;
    try {
      const listed = await listTemplates(ctx.db, ctx.actor, channel, features, ctx.idempotencyKey);
      if (listed.ok) {
        const count = await storeTemplates(
          ctx.db,
          ctx.actor,
          channel.id,
          listed.templates,
          listed.complete,
        );
        summary.synced.push({ channelId: channel.id, templates: count });
        continue;
      }
      code = listed.code;
    } catch (error) {
      // It says nothing of this channel, and the others would meet it too.
      if (waitsForDatabase(error)) throw error;
      const thrown = (error as { code?: unknown } | null)?.code;
      code = typeof thrown === 'string' ? thrown : 'sync_failed';
    }
    await recordFailure(ctx.db, ctx.actor, channel.id, code);
    summary.failed.push({ channelId: channel.id, code });
  }
  return summary;
}
