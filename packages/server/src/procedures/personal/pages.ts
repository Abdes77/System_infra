// `personal.pages` (docs/design/part-47.md section 6, TUP3S03): a member's own pages. Whose they are
// is what `personalCaller` answers, the first line of each handler; the statements are in
// ../../personal/pages.ts. What is stored is what `checkScreen` made of the input for the member,
// never the input: so nothing they may not see gets into a row. The check reads no database, so it
// runs before the transaction; what it found wrong is handed to the change, which reports it only
// once it knows that the command is no repeat, or that the page is the member's and unchanged.
//
// `get` alone answers what is on a page, and only as `openOwnPage` cuts it for this request.
import { SCREEN_LIMITS, type ScreenDoc } from '@erp/api-contract/screen';
import { PERSONAL_LIMITS } from '@erp/config';
import type { ValidationIssue } from '@erp/db';
import { checkScreen } from '../../assistant/screens.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import { personalCaller } from '../../personal/makers.ts';
import {
  createOwnPage,
  listOwnPages,
  openOwnPage,
  removeOwnPage,
  StalePageError,
  updateOwnPage,
} from '../../personal/pages.ts';
import { jsonbHolds } from '../../share/screen-types.ts';
import { typedText } from '../../typed-text.ts';
import { impl } from '../base.ts';
import { mapped } from '../records.ts';

/** The title as it is kept; null with its issue in `issues` when it is none. */
function pageTitle(input: string, issues: ValidationIssue[]): string | null {
  const title = typedText(input);
  // Characters as the database counts them.
  if (title !== null && [...title].length <= SCREEN_LIMITS.title) return title;
  issues.push({ path: 'title', code: title === null ? 'required' : 'too_long' });
  return null;
}

/** The page as it is kept: checked for the member; null with what is wrong in `issues`. */
function pageScreen(t: TenantContext, root: unknown, issues: ValidationIssue[]): ScreenDoc | null {
  const checked = checkScreen(t, { format: 1, title: '', root });
  if ('issues' in checked) {
    issues.push(...checked.issues.map(({ path, code }) => ({ path: path || 'root', code })));
    return null;
  }
  const { screen } = checked;
  const refuse = (code: string) => {
    issues.push({ path: 'root', code });
    return null;
  };
  if (!jsonbHolds(screen)) return refuse('shape');
  if (Buffer.byteLength(JSON.stringify(screen)) > PERSONAL_LIMITS.pageBytes) {
    return refuse('too_large');
  }
  return screen;
}

export const pages = {
  create: impl.personal.pages.create.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'pages');
    return mapped(errors, async () => {
      const t = tenantContext(context);
      const issues: ValidationIssue[] = [];
      const title = pageTitle(input.title, issues);
      const screen = pageScreen(t, input.root, issues);
      const page = title === null || screen === null ? { issues } : { title, screen };
      return { pageId: await createOwnPage(t.db, t.actor, who, input.commandId, page) };
    });
  }),

  update: impl.personal.pages.update.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'pages');
    return mapped(errors, async () => {
      const t = tenantContext(context);
      const { id, position, expectedVersion } = input;
      const issues: ValidationIssue[] = [];
      const title = input.title === undefined ? null : pageTitle(input.title, issues);
      const screen = input.root === undefined ? null : pageScreen(t, input.root, issues);
      const page = issues.length > 0 ? { issues } : { title, screen };
      try {
        const o = { expectedVersion, position };
        return { version: await updateOwnPage(t.db, t.actor, who, id, page, o) };
      } catch (error) {
        if (error instanceof StalePageError) throw errors.CONFLICT({ data: { reason: 'version' } });
        throw error;
      }
    });
  }),

  remove: impl.personal.pages.remove.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'change', 'pages');
    return mapped(errors, async () => {
      const t = tenantContext(context);
      await removeOwnPage(t.db, t.actor, who, input.id);
      return { ok: true as const };
    });
  }),

  list: impl.personal.pages.list.handler(async ({ context }) => {
    const who = await personalCaller(context, 'read', 'pages');
    return { pages: await tenantContext(context).db.read((tx) => listOwnPages(tx, who)) };
  }),

  get: impl.personal.pages.get.handler(async ({ input, context, errors }) => {
    const who = await personalCaller(context, 'read', 'pages');
    return mapped(errors, () => openOwnPage(tenantContext(context), who, input.id));
  }),
};
