// The part `layout` of the personal layer (track TUP1; docs/design/part-47.md, section 5): how a user
// ordered the app and what they hid. Its rows and the statements on them are those of layouts.ts. It
// has no `sweep`: a layout is cut to the user's app each time it is read, so what they lost shows
// nowhere, and it is there again when they get it back.
import { type PersonalLayout, reconcileLayout } from '@erp/config';
import { stayingIds } from '../keep.ts';
import { forgetLayouts, layoutOf, NAVIGATION, readLayouts } from '../layouts.ts';
import type { PersonalPartEntry } from '../parts.ts';

export const layoutPart: PersonalPartEntry = {
  key: 'layout',
  feature: 'personal.layout',

  /**
   * By target, what is left of each layout in `ctx.config`, the app of this answer. A page that is
   * not in it and a layout of which nothing is left are not told. A row that holds no layout is
   * passed: the app opens without it, and the log says that there is one.
   */
  async load(tx, who, ctx, own) {
    const rows = await readLayouts(tx, who);
    if (rows.length === 0) return {};
    const { navigation, pages } = ctx.config;
    const pageOf = new Map(pages.map((page) => [page.id, page]));
    const keep = await stayingIds(ctx);
    const layouts: [string, PersonalLayout][] = [];
    for (const { target, layout: stored } of rows) {
      const page = pageOf.get(target);
      if (target !== NAVIGATION && page === undefined) continue;
      const layout = layoutOf(stored);
      if (layout === null) {
        const { tenantId } = who;
        console.error('personal.layout_damaged', { tenantId, target: page ? 'page' : NAVIGATION });
        continue;
      }
      const left = reconcileLayout(page ? { page } : { nav: navigation }, layout, own, keep);
      if (Object.keys(left).length > 0) layouts.push([target, left]);
    }
    return Object.fromEntries(layouts);
  },

  forget: forgetLayouts,
};
