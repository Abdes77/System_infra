// `buildPrint` (design part 10, 2.13, 2.15, 2.16, 4.2 "Server" and 10.1): one template built for
// one record exactly as one person may see it. The template is looked up in the person's resolved
// configuration (`findTemplate`), the printed record is read with the person's store (null is
// `print_record_missing`, strict or not), the walk collects what the blocks read, `loadPrintCtx`
// reads it through the same store, and the blocks print. A `print.document` becomes the HTML of
// `@erp/print/html`; an `email.document` gives its body and the subject and preheader with their
// `{= }` segments resolved by the loader (no second formula path: T10AS08 only cleans the text).
//
// The root `report` (design part 10, 2.25 to 2.27, 4.3 "Server") builds a report page the same
// way, but of the page the person sees (`reportPageOf`, step TUI10S04): what names a hidden field
// or a record type they may not read is in no file, and no notice counts it. The scope is as for
// templates with the export format in the page scope and the initial periods of its
// `report.params` for the periods the request says nothing of (empty values sent are "All time").
// Then a registry of the report definitions only (any other block is left out and counted), the
// same loader with a deadline, and the document of `@erp/print/html` (a PDF) or the sheets of
// `buildReportSheets` (a spreadsheet); with nothing to show, the page's title alone. Its notices are
// catalog keys and counts only.
//
// A report page may also be given (`page`): one the server made for this build, the paper form of
// a screen. It takes the same path; only the lookup is left out, and its registry holds the three
// blocks of `screenDefs` as well.
import type { BlockNode, LocalizedText, ResolvedPage } from '@erp/config';
import { platformApi, type TenantDb } from '@erp/db';
import { type BuiltDocument, DEFAULT_PAPER, type DocNode, type XlsxSheet } from '@erp/print';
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
  buildReportSheets,
  calculatedIssues,
  dataAsOfLine,
  exportPaper,
  REPORT_FORMAT_KEY,
  type ReportFormat,
  registerReportBlocks,
  registerScreenBlocks,
  reportExport,
  withInitialPeriods,
} from '@erp/print/report';
import type { ExportSettings } from '@erp/print/report/settings';
import {
  buildTree,
  collectNeeds,
  createPrintRegistry,
  featureOn,
  migrated,
  type PrintCtx,
  type PrintNeed,
  type PrintNotice,
  type PrintRegistry,
  type PrintWalk,
  type Scope,
  shows,
  slotNodes,
  throughNodes,
} from '@erp/print/walk';
import type { RecordStore } from '@erp/records';
import type { ScopeValue } from '@erp/records/expr';
import type { MemberAccess } from '../context.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { type LoadedPrint, loadPrintCtx, PrintRenderError } from './load.ts';
import { findTemplate, reportPageOf, titleOfPage } from './template.ts';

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
  /** The page, looked up in the person's configuration. Exactly one of `pageId` and `page`. */
  pageId?: string | undefined;
  /**
   * A report page made by the server for this one build, only with the root `report`. The caller
   * decided that the person may have it: nothing is looked up, and the report blocks print
   * whether or not the tenant has the report features. What the page reads is still read as the
   * person. Never pass a page that came from outside unchecked.
   */
  page?: ResolvedPage | undefined;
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
  /** A report only: the export format, `pdf` (default) or `xlsx` (`scope.page.$reportFormat`). */
  format?: ReportFormat | undefined;
  /**
   * An epoch time in ms given to the loader: past it the load throws `PrintDeadlineError`
   * (a report export's 15 seconds, design 2.25). Absent: no deadline.
   */
  deadline?: number | undefined;
  /**
   * A report only: asked once, after everything is loaded, for the instant the records were read
   * as of when they came from the reporting copy; the document then says "Data as of". Null (or
   * absent): the document says nothing.
   */
  dataAsOf?: (() => Date | null) | undefined;
}

export interface BuildNotice {
  /** `print:notice.<reason>`, and for a report also `reports:notice.<reason>`. */
  key: string;
  count: number;
}

/** The paper of a report's PDF: the first `report.export` block's, margins 20/15/20/15 mm. */
export interface ReportPaperSettings {
  paper: ExportPaper['size'];
  orientation: ExportPaper['orientation'];
  marginsMm: { top: number; end: number; bottom: number; start: number };
}
type ExportPaper = ReturnType<typeof exportPaper>;

export interface BuildParts {
  settings: DocumentSettings | EmailSettings | ReportPaperSettings;
  body: DocNode;
  header: DocNode | null;
  footer: DocNode | null;
  /** E-mail only: the subject in `lang` with its segments resolved. */
  subject?: string;
  /** E-mail only, when the template has one: the preheader in `lang`, segments resolved. */
  preheader?: string;
}

export interface BuiltPrint {
  /** The HTML document of a `print.document` or a report's PDF; null for an e-mail or sheets. */
  document: BuiltDocument | null;
  /** A report exported as a spreadsheet only: its sheets, "Parameters" first. */
  sheets?: XlsxSheet[];
  parts: BuildParts;
  /**
   * The page title in `lang` (`titleOfPage`: empty when `config.resolved` does not give it); of a
   * given page its own.
   */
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
let reports: PrintRegistry | undefined;
let given: PrintRegistry | undefined;
/** The report definitions of `@erp/print/report` only, registered once. */
function reportRegistry(): PrintRegistry {
  if (!reports) {
    reports = createPrintRegistry();
    registerReportBlocks(reports);
  }
  return reports;
}

/** The registry of a given page: the report definitions and the screen's three, registered once. */
function givenRegistry(): PrintRegistry {
  if (!given) {
    given = createPrintRegistry();
    registerReportBlocks(given);
    registerScreenBlocks(given);
  }
  return given;
}

/** The report features a given page's blocks print under, whatever the tenant has. */
const GIVEN_FEATURES = ['reports.pages', 'reports.export'] as const;

/** The print definitions of `@erp/print/blocks`, registered once. */
function printRegistry(): PrintRegistry {
  if (!registry) {
    registry = createPrintRegistry();
    registerPrintBlocks(registry);
  }
  return registry;
}

/** `YYYY-MM-DD` of `now` in `timeZone`; the UTC date when the zone is refused. */
export function todayIn(now: Date, timeZone: string): string {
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
 * `strict`, `PrintStrictError` for a hidden used field or a missing image. The root `report`
 * builds the report page `pageId` (`print_template_missing` when the person's configuration holds
 * no such page with report blocks) as a PDF's document or, with `format: 'xlsx'`, as `sheets`;
 * past `deadline` the loader throws `PrintDeadlineError`. The root `report` also takes a `page`
 * the server made instead of `pageId`. Anything but exactly one of the two, or `page` with another
 * root, is a caller's mistake and throws a plain `Error`.
 */
export async function buildPrint(input: BuildPrintInput): Promise<BuiltPrint> {
  const { access, store, db, tenantId, lang, timeZone } = input;
  if (db.tenantId !== tenantId) throw new Error('buildPrint: the database is not of the tenant');
  if ((input.pageId === undefined) === (input.page === undefined)) {
    throw new Error('buildPrint: exactly one of pageId and page must be given');
  }
  if (input.root === 'report') return buildReport(input);
  if (input.pageId === undefined) {
    throw new Error('buildPrint: a given page is built with the root report only');
  }
  const found = findTemplate(access.config, input.pageId, input.root);
  if (!found) throw new PrintRenderError('print_template_missing');
  const { page, settings } = found;
  const typeId = settings.typeId;

  if (input.recordId !== undefined && typeId !== undefined) {
    let row = null;
    try {
      row = await store.get(typeId, input.recordId);
    } catch (error) {
      // The database lets the tenant in later: nothing says that the record is gone.
      if (waitsForDatabase(error)) throw error;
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
  const email = input.root === 'email.document' ? (settings as EmailSettings) : null;
  // The inner blocks carry `print.templates`; in an e-mail they belong to `print.emails` (design
  // part 10, section 7: a company with e-mails alone designs e-mail templates, body and all).
  const walk: PrintWalk = {
    registry: printRegistry(),
    features:
      email && features.includes('print.emails') ? [...features, 'print.templates'] : features,
    scope,
  };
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
  const title = titleOfPage(access.config, page.id, lang);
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

// ---------- reports ----------

/** The first `report.export` node of the page in page order, its settings migrated, or null. */
function firstExport(root: BlockNode): ExportSettings | null {
  const visit = (node: BlockNode): ExportSettings | null => {
    if (node.type === reportExport.type) {
      const m = migrated(reportExport, node);
      if (m) return m.settings as ExportSettings;
    }
    for (const child of throughNodes(node)) {
      const found = visit(child);
      if (found) return found;
    }
    return null;
  };
  return visit(root);
}

/** The paper of the page's first `report.export` (A4 portrait without one), default margins. */
function reportPaper(root: BlockNode): ReportPaperSettings {
  const settings = firstExport(root);
  const paper = settings ? exportPaper(settings) : exportPaper({ formats: ['pdf'] });
  return {
    paper: paper.size,
    orientation: paper.orientation,
    marginsMm: { ...DEFAULT_PAPER.marginsMm },
  };
}

/** The names of the variables the page's `report.params` items of kind `user` set. */
function personVarsOf(root: BlockNode): string[] {
  const out = new Set<string>();
  const visit = (node: BlockNode): void => {
    if (node.type === 'report.params') {
      const items = (node.settings as { items?: unknown } | undefined)?.items;
      for (const item of Array.isArray(items) ? items : []) {
        if (typeof item !== 'object' || item === null) continue;
        const { kind, var: name } = item as { kind?: unknown; var?: unknown };
        if (kind === 'user' && typeof name === 'string') out.add(name);
      }
    }
    for (const child of throughNodes(node)) visit(child);
  };
  visit(root);
  return [...out];
}

/**
 * The shown leaves of the page that the report registry has no definition for (a screen block
 * on a report page): the document lacks them. The walk's rules, as `buildTree` follows them;
 * a definition whose settings do not migrate is the walk's `migrate` notice already.
 */
function leftOutNodes(root: BlockNode, walk: PrintWalk): number {
  let count = 0;
  const visit = (node: BlockNode): void => {
    if (!shows(node.visibleWhen, walk.scope)) return;
    const def = walk.registry.get(node.type);
    if (!def) {
      const inside = throughNodes(node);
      if (inside.length === 0 && node !== root) count += 1;
      for (const child of inside) visit(child);
      return;
    }
    if (!featureOn(def, walk) || !migrated(def, node)) return;
    for (const child of Object.values(slotNodes(def, node)).flat()) visit(child);
  };
  visit(root);
  return count;
}

/** The notices of a report: the walk's (but `report.export`'s), then the report's own counts. */
function reportNotices(
  walked: readonly PrintNotice[],
  loaded: LoadedPrint,
  counts: { leftOut: number; calculated: number },
): BuildNotice[] {
  const own: [string, number][] = [
    ['leftOut', counts.leftOut],
    ['firstRows', loaded.truncated],
    ['calculated', counts.calculated],
    ['tooSlow', loaded.empty.tooSlow],
    ['refused', loaded.empty.refused],
    ['groupsTruncated', loaded.empty.groupsTruncated],
  ];
  return [
    ...countNotices(
      walked.filter((n) => n.type !== reportExport.type),
      0,
    ),
    ...own
      .filter(([, count]) => count > 0)
      .map(([key, count]) => ({
        key: `reports:notice.${key}`,
        count,
      })),
  ];
}

/** `body` with `node` before its content. */
function withFirst(body: DocNode, node: DocNode): DocNode {
  return { kind: 'stack', children: [node, ...(body.kind === 'stack' ? body.children : [body])] };
}

/** The line "Data as of" of a PDF. */
const asOfNode = (ctx: PrintCtx, at: Date): DocNode => ({
  kind: 'keyValues',
  rows: [dataAsOfLine(ctx, at)],
});

/**
 * The given `page`, else the report page `pageId` as the person sees it; `print_template_missing`
 * when that is not theirs or no report block of it is left for them.
 */
function reportPage(input: BuildPrintInput): ResolvedPage {
  if (input.page !== undefined) return input.page;
  const page = input.pageId === undefined ? null : reportPageOf(input.access.config, input.pageId);
  if (!page) {
    throw new PrintRenderError(
      'print_template_missing',
      "print_template_missing: the page is not the person's or not built of report blocks they see",
    );
  }
  return page;
}

/** The body of a report's PDF: the blocks, or the page's title when there is nothing to show. */
function titledWhenEmpty(tree: DocNode, title: string): DocNode {
  if (tree.kind !== 'stack' || tree.children.length > 0 || title === '') return tree;
  return { kind: 'stack', children: [{ kind: 'text', text: title, style: 'heading' }] };
}

/** `buildPrint` of the root `report`: a report page as a PDF's document or a spreadsheet's sheets. */
async function buildReport(input: BuildPrintInput): Promise<BuiltPrint> {
  const { access, store, db, tenantId, lang, timeZone } = input;
  const page = reportPage(input);
  const format: ReportFormat = input.format === 'xlsx' ? 'xlsx' : 'pdf';
  const now = input.now ?? new Date();
  const today = todayIn(now, timeZone);
  const pageScope: Record<string, ScopeValue> = {};
  for (const p of page.params) pageScope[p.name] = null;
  pageScope[REPORT_FORMAT_KEY] = format;
  const declared: Record<string, ScopeValue> = {};
  for (const v of page.vars) declared[v.name] = v.initial ?? null;
  for (const [name, value] of Object.entries(input.vars ?? {})) declared[name] = value;
  const scope: Scope = {
    user: { id: input.userId ?? null },
    now: now.toISOString(),
    today,
    page: pageScope,
    vars: withInitialPeriods(page.root, declared, today, Object.keys(input.vars ?? {})),
  };

  const features =
    access.features ?? (await platformApi().tenant_runtime(tenantId))?.features ?? [];
  const isGiven = input.page !== undefined;
  const walk: PrintWalk = {
    registry: isGiven ? givenRegistry() : reportRegistry(),
    features: isGiven ? [...features, ...GIVEN_FEATURES] : features,
    scope,
    recordTypes: access.config.recordTypes,
    timeZone,
  };
  const loaded = await loadPrintCtx({
    store,
    schema: access.schema,
    policy: access.policy,
    needs: collectNeeds(page.root, walk),
    scope,
    lang,
    timeZone,
    tenantId,
    db,
    recordTypes: access.config.recordTypes,
    deadline: input.deadline,
    personVars: personVarsOf(page.root),
    // Today only the copy of a screen that is mailed, and a mail cannot be called back.
    failOnReadError: isGiven,
  });
  const { ctx } = loaded;
  // A given page is in no configuration: its title is the one its maker gave it.
  const title = isGiven ? pickText(page.title, lang) : titleOfPage(access.config, page.id, lang);
  const dataAsOf = input.dataAsOf?.() ?? null;
  const settings = reportPaper(page.root);
  const result = {
    title,
    usedFieldIds: loaded.usedFieldIds,
    hiddenFieldIds: loaded.hiddenFieldIds,
  };

  if (format === 'xlsx') {
    const built = buildReportSheets(page.root, walk, ctx, dataAsOf);
    return {
      ...result,
      document: null,
      // A page with nothing to show is a workbook of one empty sheet with the page's title.
      sheets: built.sheets.length > 0 ? built.sheets : [{ name: title, columns: [], rows: [] }],
      parts: { settings, body: { kind: 'stack', children: [] }, header: null, footer: null },
      notices: reportNotices([], loaded, {
        leftOut: built.leftOut,
        calculated: built.calculatedInvalid,
      }),
    };
  }

  const { tree, notices } = buildTree(page.root, walk, ctx);
  const shown = titledWhenEmpty(tree, title);
  const body = dataAsOf ? withFirst(shown, asOfNode(ctx, dataAsOf)) : shown;
  const document = buildDocument({
    body,
    paper: {
      size: settings.paper,
      orientation: settings.orientation,
      marginsMm: settings.marginsMm,
    },
    lang,
    title,
  });
  return {
    ...result,
    document,
    parts: { settings, body, header: null, footer: null },
    notices: reportNotices(notices, loaded, {
      leftOut: leftOutNodes(page.root, walk),
      calculated: calculatedIssues(page.root, walk, ctx),
    }),
  };
}
