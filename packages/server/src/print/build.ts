// `buildPrint` (design part 10, 2.13, 2.15, 2.16, 4.2 "Server" and 10.1): one template built for
// one record exactly as one person may see it. The template is looked up in the person's resolved
// configuration (`findTemplate`), the printed record is read with the person's store (null is
// `print_record_missing`, strict or not), the walk collects what the blocks read, `loadPrintCtx`
// reads it through the same store, and the blocks print. A `print.document` becomes the HTML of
// `@erp/print/html`; an `email.document` gives its body and the subject and preheader with their
// `{= }` segments resolved by the loader (no second formula path: T10AS08 only cleans the text).
import type { LocalizedText } from '@erp/config';
import { platformApi, type TenantDb } from '@erp/db';
import type { BuiltDocument, DocNode } from '@erp/print';
import {
  documentParts,
  emailParts,
  emailScope,
  PRINT_TYPE_KEY,
  pickText,
  printedRecord,
  registerPrintBlocks,
  textSegments,
} from '@erp/print/blocks';
import type { DocumentSettings, EmailSettings } from '@erp/print/blocks/settings';
import { buildDocument } from '@erp/print/html';
import {
  collectNeeds,
  createPrintRegistry,
  type PrintCtx,
  type PrintNeed,
  type PrintNotice,
  type PrintRegistry,
  type PrintWalk,
  type Scope,
} from '@erp/print/walk';
import type { RecordStore } from '@erp/records';
import type { ScopeValue } from '@erp/records/expr';
import type { MemberAccess } from '../context.ts';
import { loadPrintCtx, PrintRenderError } from './load.ts';
import { findTemplate } from './template.ts';

export type BuildRoot = 'print.document' | 'email.document' | 'report';

/**
 * The person's access: their resolved configuration, schema and policy. `features` are the
 * tenant's feature keys; without them they are read from the tenant's runtime.
 */
export type PrintBuildAccess = Pick<MemberAccess, 'config' | 'schema' | 'policy'> & {
  features?: readonly string[] | undefined;
};

export interface BuildPrintInput {
  access: PrintBuildAccess;
  /** The person's record store (`access.store`); every read of the document goes through it. */
  store: RecordStore;
  db: TenantDb;
  tenantId: string;
  /** The person, for `user.id` in the scope and `USER()` in formulas; null when not given. */
  userId?: string | null | undefined;
  pageId: string;
  /** The printed record, of the template's `typeId`. */
  recordId?: string | undefined;
  /** Values of the page's variables. */
  vars?: Record<string, ScopeValue> | undefined;
  lang: string;
  timeZone: string;
  /** Refuse with `PrintStrictError` instead of printing a hidden field (design 2.15). */
  strict?: boolean | undefined;
  root: BuildRoot;
  /** The tenant's logo as the caller resolved it (`brandingOf`, or a job's payload). */
  logoFileId?: string | null | undefined;
  /** The instant of the build; default now. */
  now?: Date | undefined;
}

export interface BuildNotice {
  /** `print:notice.<reason>`. */
  key: string;
  count: number;
}

export interface BuildParts {
  settings: DocumentSettings | EmailSettings;
  body: DocNode;
  header: DocNode | null;
  footer: DocNode | null;
  /** E-mail only: the subject in `lang` with its segments resolved. */
  subject?: string;
  /** E-mail only, when the template has one: the preheader in `lang`, segments resolved. */
  preheader?: string;
}

export interface BuiltPrint {
  /** The HTML document of a `print.document`; null for an e-mail. */
  document: BuiltDocument | null;
  parts: BuildParts;
  /** The page title in `lang`. */
  title: string;
  notices: BuildNotice[];
  usedFieldIds: string[];
  hiddenFieldIds: string[];
}

const NOTICE_REASONS: readonly PrintNotice['reason'][] = [
  'error',
  'empty',
  'migrate',
  'placement',
  'truncated',
];

let registry: PrintRegistry | undefined;
/** The print definitions of `@erp/print/blocks`, registered once. */
function printRegistry(): PrintRegistry {
  if (!registry) {
    registry = createPrintRegistry();
    registerPrintBlocks(registry);
  }
  return registry;
}

/** `YYYY-MM-DD` of `now` in `timeZone`; the UTC date when the zone is refused. */
function todayIn(now: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const date = `${get('year')}-${get('month')}-${get('day')}`;
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : now.toISOString().slice(0, 10);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** The notices counted by reason, in a fixed order; `truncated` lists from the loader. */
function countNotices(notices: readonly PrintNotice[], truncated: number): BuildNotice[] {
  const counts = new Map<string, number>();
  for (const n of notices) counts.set(n.reason, (counts.get(n.reason) ?? 0) + 1);
  if (truncated > 0) counts.set('truncated', (counts.get('truncated') ?? 0) + truncated);
  return NOTICE_REASONS.filter((r) => (counts.get(r) ?? 0) > 0).map((r) => ({
    key: `print:notice.${r}`,
    count: counts.get(r) ?? 0,
  }));
}

/** A text in `lang` with each `{= }` segment replaced by the formula's text on `printed`. */
function resolveText(
  text: LocalizedText,
  lang: string,
  ctx: PrintCtx,
  printed: { typeId: string; id: string } | null,
): string {
  return textSegments(pickText(text, lang))
    .map((s) => {
      if ('text' in s) return s.text;
      if (!printed) return '';
      return ctx.formula(printed.typeId, printed.id, s.formula)?.text ?? '';
    })
    .join('');
}

/** One formula need per segment of the e-mail's subject and preheader, every language. */
function emailTextNeeds(settings: EmailSettings, scope: Scope): PrintNeed[] {
  const printed = printedRecord(emailScope(settings, scope));
  if (!printed) return [];
  const texts = [...Object.values(settings.subject), ...Object.values(settings.preheader ?? {})];
  const formulas = new Set(
    texts.flatMap((t) => textSegments(t).flatMap((s) => ('formula' in s ? [s.formula] : []))),
  );
  return [...formulas].map(
    (formula): PrintNeed => ({
      source: 'formula',
      typeId: printed.typeId,
      id: printed.id,
      formula,
    }),
  );
}

/** The needs once each, in order. */
function unique(needs: readonly PrintNeed[]): PrintNeed[] {
  const out = new Map<string, PrintNeed>();
  for (const n of needs) out.set(JSON.stringify(n), n);
  return [...out.values()];
}

/**
 * Builds the template `pageId` (root `root`) for `recordId` as the person of `access` and
 * `store`. Throws `PrintRenderError` `print_template_missing` when their configuration holds no
 * such template and `print_record_missing` when their store does not return the record; with
 * `strict`, `PrintStrictError` for a hidden used field or a missing image.
 */
export async function buildPrint(input: BuildPrintInput): Promise<BuiltPrint> {
  const { access, store, db, tenantId, lang, timeZone } = input;
  if (input.root === 'report') throw new Error('buildPrint: report templates are not built yet');
  if (db.tenantId !== tenantId) throw new Error('buildPrint: the database is not of the tenant');
  const found = findTemplate(access.config, input.pageId, input.root);
  if (!found) throw new PrintRenderError('print_template_missing');
  const { page, settings } = found;
  const typeId = settings.typeId;

  if (input.recordId !== undefined && typeId !== undefined) {
    let row = null;
    try {
      row = await store.get(typeId, input.recordId);
    } catch {
      row = null;
    }
    if (!row) throw new PrintRenderError('print_record_missing');
  }

  const now = input.now ?? new Date();
  const pageScope: Record<string, ScopeValue> = {};
  for (const p of page.params) pageScope[p.name] = null;
  pageScope.id = input.recordId ?? null;
  if (typeId !== undefined) pageScope[PRINT_TYPE_KEY] = typeId;
  const vars: Record<string, ScopeValue> = {};
  for (const v of page.vars) vars[v.name] = v.initial ?? null;
  for (const [name, value] of Object.entries(input.vars ?? {})) vars[name] = value;
  const scope: Scope = {
    user: { id: input.userId ?? null },
    now: now.toISOString(),
    today: todayIn(now, timeZone),
    page: pageScope,
    vars,
  };

  const features =
    access.features ?? (await platformApi().tenant_runtime(tenantId))?.features ?? [];
  const walk: PrintWalk = { registry: printRegistry(), features, scope };
  const email = input.root === 'email.document' ? (settings as EmailSettings) : null;
  const needs = email
    ? unique([
        ...collectNeeds(page.root, { ...walk, scope: emailScope(email, scope) }),
        ...emailTextNeeds(email, scope),
      ])
    : collectNeeds(page.root, walk);

  const loaded = await loadPrintCtx({
    store,
    schema: access.schema,
    policy: access.policy,
    needs,
    scope,
    lang,
    timeZone,
    tenantId,
    db,
    recordTypes: access.config.recordTypes,
    logoFileId: input.logoFileId,
    strict: input.strict,
  });
  const { ctx } = loaded;
  const title = pickText(page.title, lang);
  const result = {
    title,
    usedFieldIds: loaded.usedFieldIds,
    hiddenFieldIds: loaded.hiddenFieldIds,
  };

  if (email) {
    const parts = emailParts(page.root, walk, ctx);
    if (!parts) throw new PrintRenderError('print_template_missing');
    const printed = printedRecord(emailScope(email, scope));
    const built: BuildParts = {
      settings: parts.settings,
      body: parts.body,
      header: null,
      footer: null,
      subject: resolveText(email.subject, lang, ctx, printed),
    };
    if (email.preheader) built.preheader = resolveText(email.preheader, lang, ctx, printed);
    return {
      ...result,
      document: null,
      parts: built,
      notices: countNotices(parts.notices, loaded.truncated),
    };
  }

  const parts = documentParts(page.root, walk, ctx);
  if (!parts) throw new PrintRenderError('print_template_missing');
  const doc = parts.settings;
  const document = buildDocument({
    body: parts.body,
    ...(parts.header ? { header: parts.header } : {}),
    ...(parts.footer ? { footer: parts.footer } : {}),
    paper: { size: doc.paper, orientation: doc.orientation, marginsMm: { ...doc.marginsMm } },
    lang,
    title,
    ...(doc.accent ? { accent: doc.accent } : {}),
  });
  return {
    ...result,
    document,
    parts: {
      settings: parts.settings,
      body: parts.body,
      header: parts.header,
      footer: parts.footer,
    },
    notices: countNotices(parts.notices, loaded.truncated),
  };
}
