// A screen as a PDF, as one person may see it now: the paper form of the screen (`screenPage`),
// built by `buildPrint` through that person's own store and rendered. Like every server PDF it is an
// export (`exportAccess`): a record the person may read but not export is in no row and no figure,
// and the copy says so when for something on it their right to export is narrower than their right
// to read.
// Nothing is stored and nothing is sent. Whether the workspace may make a copy at all is the
// caller's question (`mayExport`). The errors hold a code only: never a piece of the screen.
import { isDeepStrictEqual } from 'node:util';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { namedRule } from '@erp/permissions';
import { PrintLimitError } from '@erp/print';
import type { AccessPolicy, TypePolicy } from '@erp/records/model';
import { PdfRendererError, type PdfRendererErrorCode, renderPdf } from '../adapters/pdf.ts';
import type { MemberAccess } from '../context.ts';
import { MAX_ATTACHMENT_BYTES } from '../email/limits.ts';
import { CONVERT_FEATURE } from '../money/convert-totals.ts';
import { exportAccess } from '../print/access.ts';
import { type BuildNotice, buildPrint, todayIn } from '../print/build.ts';
import { PrintDeadlineError } from '../print/load.ts';
import { hiddenFor } from '../workflows/publish-check.ts';
import { type ScreenTree, screenPage } from './page.ts';
import { screenTypeIds } from './screen-types.ts';

export interface ScreenCopyInput {
  db: TenantDb;
  tenantId: string;
  userId: string;
  access: MemberAccess;
  features: readonly string[];
  screen: ScreenTree;
  title: string;
  lang: string;
  timeZone: string;
  /** An epoch time in ms: past it the copy is `too_large`. */
  deadline: number;
  now?: Date;
  signal?: AbortSignal;
}

export type ScreenCopyCode = 'too_large' | PdfRendererErrorCode;

export class ScreenCopyError extends Error {
  readonly code: ScreenCopyCode;
  constructor(code: ScreenCopyCode) {
    super(`screen copy: ${code}`);
    this.name = 'ScreenCopyError';
    this.code = code;
  }
}

/** The notices that mean a part of the screen is not in the copy. */
const MISSING_NOTICES: ReadonlySet<string> = new Set([
  'reports:notice.leftOut',
  'reports:notice.tooSlow',
  'reports:notice.refused',
  'print:notice.error',
  'print:notice.migrate',
]);

const countMissing = (notices: readonly BuildNotice[]): number =>
  notices.reduce((sum, n) => sum + (MISSING_NOTICES.has(n.key) ? n.count : 0), 0);

/** Every text in a JSON value, the names of its members not included. */
function textsIn(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') into.add(value);
  else if (typeof value === 'object' && value !== null) {
    for (const inside of Object.values(value)) textsIn(inside, into);
  }
  return into;
}

/** The rules of a type, as the record store takes them. */
const rulesOf = ({ types, all }: AccessPolicy, typeId: string): TypePolicy | undefined =>
  (Object.hasOwn(types, typeId) ? types[typeId] : undefined) ?? all;

/**
 * Whether something of this screen may be left out because the person may read it and not export it;
 * `exporting` is their policy as `exportAccess` narrows it. It looks at the types of the screen and
 * at those the reference fields it names point to, whose labels are read by the same right. For
 * each of them the right to export is not the right to read, or
 * - a link rule lets its records be read through a type of which that is so, or
 * - a field the screen names, or the field of a label, is hidden from the export alone: a formula
 *   over a type that may not be exported.
 * A field counts wherever its id stands in the screen, also in a condition: when in doubt the line
 * stands.
 */
function exportsLess(
  { schema, policy }: Pick<MemberAccess, 'schema' | 'policy'>,
  exporting: AccessPolicy,
  screen: ScreenTree,
): boolean {
  const typeOf = (id: string) => schema.types.find((t) => t.id === id);
  const texts = textsIn(screen.root);
  const shown = new Set(screenTypeIds(screen));
  const fields = new Map<string, string>();
  for (const typeId of [...shown]) {
    for (const field of typeOf(typeId)?.fields ?? []) {
      if (!texts.has(field.id)) continue;
      fields.set(field.id, typeId);
      if (field.targetTypeId !== undefined) shown.add(field.targetTypeId);
    }
  }
  const through = new Set<string>();
  for (const typeId of shown) {
    const type = typeOf(typeId);
    if (type?.labelFieldId !== undefined) fields.set(type.labelFieldId, typeId);
    const rules = rulesOf(policy, typeId);
    const branches = rules
      ? [rules.read, namedRule(rules, 'export')].flatMap((r) => r.via ?? [])
      : [];
    for (const branch of branches) {
      const target = type?.fields.find((f) => f.id === branch.field)?.targetTypeId;
      if (target !== undefined) through.add(target);
    }
  }
  const narrower = (typeId: string): boolean => {
    const rules = rulesOf(policy, typeId);
    return rules !== undefined && !isDeepStrictEqual(namedRule(rules, 'export'), rules.read);
  };
  const hiddenIn = (from: AccessPolicy, typeId: string, fieldId: string): boolean =>
    rulesOf(from, typeId)?.hidden.includes(fieldId) === true;
  return (
    [...shown, ...through].some(narrower) ||
    [...fields].some(
      ([id, typeId]) => hiddenIn(exporting, typeId, id) && !hiddenIn(policy, typeId, id),
    )
  );
}

/** The PDF of `screen` and how many of its parts are not in it. Throws `ScreenCopyError`. */
export async function makeScreenCopy(
  input: ScreenCopyInput,
): Promise<{ pdf: Uint8Array; missing: number }> {
  const { access, db, tenantId, deadline } = input;
  const exporting = exportAccess(db, access, {
    userId: input.userId,
    staffId: null,
    requestId: newId(),
  });
  // One moment for the calendar and for what a condition calls today.
  const now = input.now ?? new Date();
  // The configuration may show a field that the policy alone hides.
  const hidden = hiddenFor({ policy: exporting.policy });
  const { page, notPart } = screenPage(input.screen, {
    title: input.title,
    lang: input.lang,
    exportOnly: exportsLess(access, exporting.policy, input.screen),
    today: todayIn(now, input.timeZone),
    timeZone: input.timeZone,
    recordTypes: access.config.recordTypes.map((type) => ({
      ...type,
      fields: type.fields.filter((field) => !hidden(type.id, field.id)),
    })),
    // The screen converts amounts only in a workspace with the feature `money.currencies`.
    converts: input.features.includes(CONVERT_FEATURE),
  });
  try {
    const built = await buildPrint({
      access: {
        config: access.config,
        schema: access.schema,
        policy: exporting.policy,
        features: input.features,
      },
      store: exporting.store,
      db,
      tenantId,
      userId: input.userId,
      page,
      lang: input.lang,
      timeZone: input.timeZone,
      root: 'report',
      deadline,
      now,
    });
    if (!built.document) throw new Error('screen copy: no document was built');
    // Every read above has ended: the renderer runs with no transaction open, for the time left.
    const left = deadline - Date.now();
    if (left <= 0) throw new ScreenCopyError('too_large');
    const { pdf } = await renderPdf({
      document: built.document,
      timeoutMs: left,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (pdf.byteLength > MAX_ATTACHMENT_BYTES) throw new ScreenCopyError('too_large');
    return { pdf, missing: notPart.length + countMissing(built.notices) };
  } catch (error) {
    if (error instanceof PrintDeadlineError || error instanceof PrintLimitError) {
      throw new ScreenCopyError('too_large');
    }
    if (error instanceof PdfRendererError) throw new ScreenCopyError(error.code);
    throw error;
  }
}
