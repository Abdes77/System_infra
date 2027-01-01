// `print.*` (step T10AS06; docs/design/part-10.md 2.6, 2.13, 2.19, 2.20 and 4.2 "Procedures"):
// - templates: the print templates of the caller's resolved configuration for one record type.
// - preview: the document of a template for one record, built in the request with the request's
//   own access (so the builder's preview header is honoured exactly as `withAccess` decided) and
//   the logo of `brandingOf`; `strictProblems` are the hidden used fields of a `legal` template,
//   for a caller whose own published grants hold `config.edit.pages` only: anyone else gets `[]`,
//   not a word about a field hidden from them.
// - render: asks for the PDF. `FORBIDDEN` for a record the caller reads but may not export (design
//   part 12, 2.14); the job builds the document under the caller's export rules. Refused under an
//   honoured preview header (a kept file is a copy, so it comes only from the published
//   configuration) and without a renderer or file storage. One
//   `commitChange` locks the caller's requests (`pg_advisory_xact_lock` on tenant and user),
//   claims the `commandId` (a repeat answers the first output), counts the caller's `queued` and
//   `running` outputs (10 at most), creates the row with the caller's `permissionsVersion`, and
//   queues the job `print.render`, which makes the file as the caller.
// - outputGet, outputList: the caller's own rows only (`user_id` in every statement), without the
//   notice of hidden fields a report's row may hold; a strict render refused for a hidden field is
//   `print_not_for_person` to who may not edit the pages, and a file past its time is `expired`.
// - outputDownload: `outputForDownload` (the copy rule of permissions.md §5.2, judged on the
//   caller's own published access: refused with `print_preview` under an honoured preview header),
//   `FORBIDDEN` when the caller may no longer export the output's record (design part 12, 2.14),
//   then a link signed for 60 seconds, as a download, named from the page title and the record's
//   label read now.
// - outputAttach (T10AS07, design 2.21): one of the caller's own outputs that the copy rule still
//   gives them (so never under an honoured preview header), not attached yet, whose record they
//   may still export (`FORBIDDEN` otherwise, as a download), becomes an
//   attachment of an `attachment` field the caller sees and may write, saved through the caller's
//   own store (`attachStart`, `store.update`, `attachFinish` of `print/outputs.ts`); on any
//   failure after the first step the file is put back to an output unless a record claimed it.
// - emailPreview (T10AS08): the subject, HTML and text of an e-mail template (`emailOf`, which
//   `renderEmailTemplate` of `print/email.ts` shares), built in the request with the request's own
//   access as `preview` is, in the language and time zone asked for (else the caller's
//   language and UTC); it writes nothing.
// A page the caller's configuration does not hold, a page that is no `print.document` (no
// `email.document` for `emailPreview`), and a record the caller's store does not return are
// `NOT_FOUND`, like an id of another tenant.
import { Buffer } from 'node:buffer';
import type { ResolvedConfig } from '@erp/config';
import {
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type Json,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { NotFoundError, type RecordRow, type RecordStore } from '@erp/records';
import { objectStore } from '../adapters/object-store.ts';
import { pdfRendererMode } from '../adapters/pdf.ts';
import { brandingOf } from '../branding.ts';
import { accessVersion } from '../context.ts';
import { cleanFileName } from '../files/detect.ts';
import { PRINT_RENDER_JOB } from '../jobs/print-render.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { exportAccess } from '../print/access.ts';
import { buildPrint } from '../print/build.ts';
import { emailOf } from '../print/email.ts';
import { attachedFileName } from '../print/file-name.ts';
import { PrintRenderError } from '../print/load.ts';
import {
  attachFinish,
  attachStart,
  attachUndo,
  copyAllowed,
  createOutput,
  isPreviewRequest,
  listOutputs,
  type OutputPosition,
  type OutputRow,
  outputForDownload,
  ownOutput,
  PDF_CONTENT_TYPE,
  readOutput,
  XLSX_CONTENT_TYPE,
} from '../print/outputs.ts';
import { findTemplate, listTemplates, titleOfPage } from '../print/template.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

// "My files" of every member: made by printing or by exporting a report, so either feature is enough.
registerShellEntries({
  key: 'print.outputs',
  place: 'user',
  labelKey: 'print:myFiles',
  opens: { route: '/outputs' },
  feature: ['print.templates', 'reports.export'],
  order: 20,
});

/** The languages of the catalogs (as `SWITCH_LANGUAGES` of `@erp/i18n`, which the server may not import). */
export const PRINT_LANGUAGES: readonly string[] = ['en', 'ar-XB'];
/** The most outputs of one person that may be `queued` or `running` at once. */
export const MAX_PRINT_PENDING = 10;
/** How long a download link works: 60 seconds. */
export const PRINT_DOWNLOAD_SECONDS = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An IANA name: `UTC`, `Europe/Paris`, `America/Argentina/Buenos_Aires`, `Etc/GMT+1`. */
const ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,3}$/;
/** A language tag of an `Accept-Language` header. */
const LOCALE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

export const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

/** `lang` when it is a catalog language, else English. */
export function catalogLang(lang: string | undefined): string {
  return lang !== undefined && PRINT_LANGUAGES.includes(lang) ? lang : 'en';
}

/** The IANA time zone `value` in its canonical form; `UTC` when absent; else `VALIDATION`. */
export function zoneOf(value: string | undefined): string {
  if (value === undefined) return 'UTC';
  if (value.length <= 64 && ZONE.test(value)) {
    try {
      const zone = new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
      if (zone.length <= 64) return zone;
    } catch {
      // Not a zone `Intl` knows: refused below.
    }
  }
  throw refuse('timeZone', 'invalid');
}

/** The first language of the request's `Accept-Language` header, else English. */
function requestLang(headers: Headers): string {
  const first = headers.get('accept-language')?.split(',')[0]?.split(';')[0]?.trim();
  return first && LOCALE.test(first) ? first : 'en';
}

/** The record as the caller's store returns it; null for one the caller may not read or no id. */
async function readable(store: RecordStore, typeId: string, id: string): Promise<RecordRow | null> {
  try {
    return await store.get(typeId, id);
  } catch {
    return null;
  }
}

/** The print template `pageId` of the caller's configuration; `NOT_FOUND` otherwise. */
function templateOf(ctx: TenantContext, pageId: string) {
  const found = findTemplate(ctx.config, pageId, 'print.document');
  if (!found) throw new NotFoundError('unknown template');
  return found;
}

/** The page title of an output in the language it was asked in, from the configuration now. */
const titleOf = (config: ResolvedConfig, row: OutputRow): string =>
  titleOfPage(config, row.pageId, row.lang);

/** The notice that counts the fields hidden from the person: never answered, also of old rows. */
const HIDDEN_FIELDS_NOTICE = 'reports:notice.hidden';

/** The notices of a row a person is told: catalog keys and counts only, nothing about hidden fields. */
function noticesOf(value: Json): { key: string; count: number }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((n) => {
    const o = n as { key?: unknown; count?: unknown } | null;
    return o &&
      typeof o.key === 'string' &&
      o.key !== HIDDEN_FIELDS_NOTICE &&
      typeof o.count === 'number' &&
      Number.isInteger(o.count)
      ? [{ key: o.key, count: o.count }]
      : [];
  });
}

/**
 * Why a file could not be made, as the person who asked is told: that a field hidden from them
 * stands in the template (`print_hidden_field` of a strict render) is said only to who may edit
 * the pages, by their own published grants, as `strictProblems` is; the row keeps the exact code.
 */
const errorOf = (ctx: TenantContext, code: string | null): string | null =>
  code === 'print_hidden_field' && ctx.grants['config.edit.pages'] !== true
    ? 'print_not_for_person'
    : code;

/**
 * The state of a row as the person is told it: a made file past its time is `expired` from that
 * moment, as the copy rule treats it, and not only once the daily cleanup has been there.
 */
const stateOf = (row: OutputRow): OutputRow['state'] =>
  row.state === 'done' && new Date(row.expiresAt).getTime() <= Date.now() ? 'expired' : row.state;

/** An output as `print.outputGet` answers it. */
function outputOf(ctx: TenantContext, row: OutputRow) {
  return {
    id: row.id,
    source: row.source,
    format: row.format,
    state: stateOf(row),
    title: titleOf(ctx.config, row),
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    expiresAt: row.expiresAt,
    size: row.size,
    error: errorOf(ctx, row.error),
    notices: noticesOf(row.notices),
    attached: row.attachedAt !== null,
  };
}

// ---------- the cursor of `outputList` (and of `voice.recordingList`) ----------

const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const invalidCursor = () => refuse('cursor', 'invalid_cursor');

/** `base64url(JSON.stringify({ v: 1, at, id }))`: opaque to the client. */
export const encodeCursor = (p: OutputPosition): string =>
  Buffer.from(JSON.stringify({ v: 1, at: p.at, id: p.id }), 'utf8').toString('base64url');

export function decodeCursor(cursor: string): OutputPosition {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) throw invalidCursor();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  const c = parsed as { v?: unknown; at?: unknown; id?: unknown } | null;
  if (
    typeof c !== 'object' ||
    c === null ||
    c.v !== 1 ||
    typeof c.at !== 'string' ||
    !AT.test(c.at) ||
    Number.isNaN(Date.parse(c.at)) ||
    new Date(Date.parse(c.at)).toISOString().slice(0, 19) !== c.at.slice(0, 19) ||
    typeof c.id !== 'string' ||
    !UUID.test(c.id)
  ) {
    throw invalidCursor();
  }
  return { at: c.at, id: c.id };
}

// ---------- attach ----------

/**
 * The field `fieldId` of `typeId` as the caller of `ctx` may write it: `unknown_field` for no
 * field of the type or a field hidden from them, `not_attachment` for a field of another kind,
 * `read_only` for a field read-only for them. (The store drops values of hidden and read-only
 * fields without a refusal, so they are refused here, before anything is written.)
 */
function attachableField(ctx: TenantContext, typeId: string, fieldId: string): void {
  const type = ctx.schema.types.find((t) => t.id === typeId);
  const rule = ctx.policy.types[typeId] ?? ctx.policy.all;
  const field = type?.fields.find((f) => f.id === fieldId);
  if (!field || rule === undefined || rule.hidden.includes(fieldId)) {
    throw refuse('fieldId', 'unknown_field');
  }
  if (field.type !== 'attachment') throw refuse('fieldId', 'not_attachment');
  if (rule.readonly.includes(fieldId)) throw refuse('fieldId', 'read_only');
}

/** The ids of an attachment value as the caller sees it. */
function idsIn(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

// ---------- render ----------
//
// `reports.export` (procedures/reports.ts) asks for its files with the helpers below too: the same
// lock, the same count of every output of the person (prints and report exports), the same replay.

/** Stops the change of a repeated `commandId`: nothing is written, the first output answers. */
export class RenderReplay extends Error {
  constructor(readonly outputId: string) {
    super('print.render: the command was seen before');
    this.name = 'RenderReplay';
  }
}

/** Locks the print requests of one person in this tenant until the transaction ends. */
export async function lockRequester(tx: TenantWriteTx, userId: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
    `print.render:${tx.tenantId}:${userId}`,
  ]);
}

/**
 * Refuses with `{ path: 'pageId', code: 'too_many' }` while `MAX_PRINT_PENDING` outputs of the
 * person, of either source (`print` or `report`), are `queued` or `running`. Called after
 * `lockRequester` in the same transaction, so two requests cannot both pass it.
 */
export async function refuseTooMany(tx: TenantWriteTx, userId: string): Promise<void> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.print_outputs
      where tenant_id = $1::uuid and user_id = $2::uuid
        and state in ('queued', 'running')`,
    [tx.tenantId, userId],
  );
  if (Number(row?.n ?? 0) >= MAX_PRINT_PENDING) throw refuse('pageId', 'too_many');
}

/** The output id `completeCommand` stored for the command; a key of another kind is refused. */
export function replayedOutput(result: Json | null): string {
  const id = (result as { id?: unknown } | null)?.id;
  if (typeof id !== 'string' || !UUID.test(id)) throw refuse('commandId', 'key_reused');
  return id;
}

/**
 * The file of one record is an export of it (design part 12, 2.14): the caller, who still reads
 * the record (the copy rule), must still be allowed to export it, or it is `FORBIDDEN`. A file
 * about no record (a report) was built under the caller's export rules and passes.
 */
async function needExport(ctx: TenantContext, row: OutputRow): Promise<void> {
  if (row.typeId === null || row.recordId === null) return;
  if (!(await ctx.store.allows(row.typeId, 'export', row.recordId))) throw new ForbiddenError();
}

export const print = {
  templates: impl.print.templates.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      return { templates: listTemplates(ctx.config, input.typeId, requestLang(ctx.headers)) };
    }),
  ),

  preview: impl.print.preview.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const lang = catalogLang(input.lang);
      const timeZone = zoneOf(input.timeZone);
      const found = templateOf(ctx, input.pageId);
      const branding = await brandingOf(ctx.tenant);
      let built: Awaited<ReturnType<typeof buildPrint>>;
      try {
        built = await buildPrint({
          access: {
            config: ctx.config,
            schema: ctx.schema,
            policy: ctx.policy,
            features: ctx.features,
          },
          store: ctx.store,
          db: ctx.db,
          tenantId: ctx.tenant.id,
          userId: ctx.user.id,
          pageId: found.page.id,
          recordId: input.recordId,
          lang,
          timeZone,
          root: 'print.document',
          logoFileId: branding.logoFileId ?? null,
        });
      } catch (error) {
        if (error instanceof PrintRenderError)
          throw new NotFoundError('unknown template or record');
        throw error;
      }
      const doc = built.document;
      if (!doc) throw new NotFoundError('unknown template');
      return {
        html: doc.html,
        headerHtml: doc.headerHtml,
        footerHtml: doc.footerHtml,
        paper: doc.paper,
        dir: doc.dir,
        title: built.title,
        notices: built.notices,
        // Their own published grants (`ctx.grants`), never those of a preview's configuration.
        strictProblems:
          found.settings.legal === true && ctx.grants['config.edit.pages'] === true
            ? built.hiddenFieldIds
            : [],
      };
    }),
  ),

  emailPreview: impl.print.emailPreview.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const lang = input.lang === undefined ? requestLang(ctx.headers) : catalogLang(input.lang);
      const timeZone = zoneOf(input.timeZone);
      const found = findTemplate(ctx.config, input.pageId, 'email.document');
      if (!found) throw new NotFoundError('unknown template');
      let built: Awaited<ReturnType<typeof buildPrint>>;
      try {
        built = await buildPrint({
          access: {
            config: ctx.config,
            schema: ctx.schema,
            policy: ctx.policy,
            features: ctx.features,
          },
          store: ctx.store,
          db: ctx.db,
          tenantId: ctx.tenant.id,
          userId: ctx.user.id,
          pageId: found.page.id,
          recordId: input.recordId,
          lang,
          timeZone,
          root: 'email.document',
        });
      } catch (error) {
        if (error instanceof PrintRenderError)
          throw new NotFoundError('unknown template or record');
        throw error;
      }
      return emailOf(built, lang);
    }),
  ),

  render: impl.print.render.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { db, actor, user } = ctx;
      const lang = catalogLang(input.lang);
      const timeZone = zoneOf(input.timeZone);
      // A made file is a stored copy: it comes only from the published configuration.
      if (isPreviewRequest(ctx)) throw refuse('pageId', 'print_preview');
      const found = templateOf(ctx, input.pageId);
      const typeId = found.settings.typeId;
      const record = await readable(ctx.store, typeId, input.recordId);
      if (!record) throw new NotFoundError('unknown record');
      // A server PDF is an export (design part 12, 2.14): a record the caller reads but may not
      // export is `FORBIDDEN`. Asked of the store the job builds the document with, whose rule
      // also refuses links beside another condition (`actionPolicy`, permissions.md §2.13): the
      // job would find no record there.
      if ((await exportAccess(db, ctx, actor).store.get(typeId, record.id)) === null) {
        throw new ForbiddenError();
      }
      if (pdfRendererMode() === null || objectStore() === null) {
        throw refuse('pageId', 'print_unavailable');
      }
      const logoFileId = (await brandingOf(ctx.tenant)).logoFileId ?? null;
      const permVersion = accessVersion(ctx);
      const pageId = found.page.id;
      const recordId = record.id;
      const outputId = newId();
      const ids = { outputId, pageId, typeId, recordId };
      const commandId = input.commandId;
      try {
        await commitChange(db, {
          actor,
          action: 'print.requested',
          object: { kind: 'print_output', id: outputId },
          authorize: async () => {},
          validate: async (tx) => {
            // Every request of this person waits here for the one before it to end, so the count
            // below sees every output committed before it, and two requests cannot both pass it.
            await lockRequester(tx, user.id);
            if (commandId !== undefined) {
              const claim = await claimCommand(tx, {
                commandId,
                actor,
                action: 'print.requested',
                object: { kind: 'print_request', id: `${pageId}:${recordId}` },
              });
              if (claim.replay) throw new RenderReplay(replayedOutput(claim.result));
            }
            await refuseTooMany(tx, user.id);
          },
          apply: async (tx) => {
            await createOutput(tx, {
              id: outputId,
              userId: user.id,
              pageId,
              typeId,
              recordId,
              lang,
              timeZone,
              permVersion,
            });
            if (commandId !== undefined) {
              // The identifiers of what the command wrote: the output, of the printed type.
              await completeCommand(tx, commandId, { typeId, id: outputId, version: 1 });
            }
            return ids;
          },
          audit: () => ids,
          events: () => [
            { topic: 'print.requested', payload: ids },
            jobEvent(PRINT_RENDER_JOB, logoFileId ? { outputId, logoFileId } : { outputId }),
          ],
        });
      } catch (error) {
        if (error instanceof RenderReplay) return { outputId: error.outputId };
        throw error;
      }
      return { outputId };
    }),
  ),

  outputGet: impl.print.outputGet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const row = await readOutput(ctx.db, input.outputId, ctx.user.id);
      if (!row) throw new NotFoundError('unknown output');
      return outputOf(ctx, row);
    }),
  ),

  outputList: impl.print.outputList.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const after = input?.cursor !== undefined ? decodeCursor(input.cursor) : null;
      const page = await listOutputs(ctx.db, ctx.user.id, { after, limit: input?.limit ?? 20 });
      return {
        items: page.rows.map((row) => outputOf(ctx, row)),
        nextCursor: page.next ? encodeCursor(page.next) : null,
      };
    }),
  ),

  outputDownload: impl.print.outputDownload.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const row = await outputForDownload(ctx, input.outputId);
      await needExport(ctx, row);
      const store = objectStore();
      if (!store) throw refuse('outputId', 'print_unavailable');
      let label = '';
      if (row.typeId !== null && row.recordId !== null) {
        try {
          label = (await ctx.store.labels(row.typeId, [row.recordId]))[row.recordId] ?? '';
        } catch {
          label = '';
        }
      }
      const xlsx = row.format === 'xlsx';
      const stem = [titleOf(ctx.config, row), label]
        .map((s) => s.trim())
        .filter((s) => s !== '')
        .join(' - ');
      const fileName = cleanFileName(`${stem || 'document'}.${xlsx ? 'xlsx' : 'pdf'}`);
      return store.signDownload({
        tenantId: ctx.db.tenantId,
        fileId: row.fileId as string,
        fileName: fileName || `${row.id}.${xlsx ? 'xlsx' : 'pdf'}`,
        contentType: xlsx ? XLSX_CONTENT_TYPE : PDF_CONTENT_TYPE,
        inline: false,
        expiresInS: PRINT_DOWNLOAD_SECONDS,
      });
    }),
  ),

  outputAttach: impl.print.outputAttach.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { db, actor, user, store } = ctx;
      const { typeId, recordId, fieldId, expectedVersion } = input;
      const own = await ownOutput(ctx, input.outputId);
      const record = await readable(store, typeId, recordId);
      if (!record) throw new NotFoundError('unknown record');
      const output = await copyAllowed(ctx, own, { unattached: true });
      // A report is about no record (design 2.21 speaks of documents): its file stays in "My
      // files". Refused after the copy rule (a stale file keeps its answer), before any change.
      if (output.source === 'report') throw refuse('outputId', 'report_not_attachable');
      // Attached, the file is given to every reader of that record: it needs `export` still, as a
      // download does.
      await needExport(ctx, output);
      attachableField(ctx, typeId, fieldId);
      const ref = {
        outputId: output.id,
        userId: user.id,
        fileId: output.fileId as string,
        fileName: attachedFileName(
          ctx.config.pages.find((p) => p.id === output.pageId),
          output,
        ),
      };
      const target = { typeId: record.typeId, recordId: record.id, fieldId };
      // 1. The file becomes an attachment no sweep removes for a day.
      await attachStart(db, actor, ref);
      let attached = false;
      try {
        // 2. The claim, by the caller's own store: refused as `records.update` refuses.
        const values = [...idsIn(record.values[fieldId]), ref.fileId];
        const row = await store.update(target.typeId, target.recordId, {
          expectedVersion,
          values: { [fieldId]: values },
        });
        // 3. The output is attached.
        await attachFinish(db, actor, ref, target);
        attached = true;
        return { row };
      } finally {
        if (!attached) {
          try {
            await attachUndo(db, actor, ref);
          } catch {
            // The daily `print.outputs.cleanup` puts the kind back.
          }
        }
      }
    }),
  ),
};
