// `findTemplate`, `listTemplates` and `hasReportBlocks` (step T10AS04; design part 10, 2.3 to 2.6):
// a template is looked up only in the caller's resolved configuration, so a page the roles do not
// reach is null; the root must be of the asked type with settings that parse; anything else is
// null (callers answer `NOT_FOUND`). Also `printAccess` and the `access` member of
// `recipientAccess` it is built on (2.14).
import type { BlockNode, ResolvedConfig, ResolvedPage } from '@erp/config';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import {
  findTemplate,
  hasReportBlocks,
  listTemplates,
  printAccess,
} from '../../src/print/index.ts';
import { COMPANY, DEAL } from '../procedures/support.ts';
import {
  accessOf,
  type PrintWorkspace,
  printWorkspace,
  TEMPLATES,
  templatePage,
} from './support.ts';

let ws: PrintWorkspace;
let adminConfig: ResolvedConfig;
let viewerConfig: ResolvedConfig;

beforeAll(async () => {
  ws = await printWorkspace();
  adminConfig = (await accessOf(ws, ws.members.admin.userId)).access.config;
  viewerConfig = (await accessOf(ws, ws.members.viewer.userId)).access.config;
}, 120_000);

describe('printAccess', () => {
  it("is the member's access from recipientAccess, with its store and language", async () => {
    const userId = ws.members.sales.userId;
    const recipient = await recipientAccess(ws.db, ws.tenantId, userId, 'print-template-test');
    expect(recipient).not.toBeNull();
    expect(recipient?.access.store).toBe(recipient?.store);
    expect(recipient?.access.config.heldRoleIds.length).toBeGreaterThan(0);
    const found = await printAccess(ws.db, ws.tenantId, userId, 'print-template-test');
    expect(found?.locale).toBe('en');
    expect(found?.store).toBe(found?.access.store);
    expect(found?.access.config.heldRoleIds).toEqual(recipient?.access.config.heldRoleIds);
  });

  it('is null for someone who is not a member', async () => {
    expect(await printAccess(ws.db, ws.tenantId, newId(), 'print-template-test')).toBeNull();
  });
});

describe('findTemplate', () => {
  it('finds a print template with its settings, defaults filled', () => {
    const found = findTemplate(adminConfig, TEMPLATES.deal, 'print.document');
    expect(found?.page.id).toBe(TEMPLATES.deal);
    expect(found?.settings).toMatchObject({ typeId: DEAL, paper: 'A4', orientation: 'portrait' });
    expect(found?.settings.marginsMm).toEqual({ top: 20, end: 15, bottom: 20, start: 15 });
    const email = findTemplate(adminConfig, TEMPLATES.email, 'email.document');
    expect(email?.settings).toEqual({ typeId: DEAL, subject: { en: 'About your deal' } });
  });

  it('gives null for a page the roles do not reach', () => {
    expect(findTemplate(adminConfig, TEMPLATES.adminOnly, 'print.document')).not.toBeNull();
    expect(findTemplate(viewerConfig, TEMPLATES.adminOnly, 'print.document')).toBeNull();
  });

  it('gives null for a page that is no template, an unknown page and settings that do not parse', () => {
    expect(adminConfig.pages.some((p) => p.id === TEMPLATES.plain)).toBe(true);
    expect(findTemplate(adminConfig, TEMPLATES.plain, 'print.document')).toBeNull();
    expect(findTemplate(adminConfig, TEMPLATES.plain, 'email.document')).toBeNull();
    expect(findTemplate(adminConfig, newId(), 'print.document')).toBeNull();
    expect(adminConfig.pages.some((p) => p.id === TEMPLATES.broken)).toBe(true);
    expect(findTemplate(adminConfig, TEMPLATES.broken, 'print.document')).toBeNull();
  });

  it('gives null for an email.document asked as print.document, and the reverse', () => {
    expect(findTemplate(adminConfig, TEMPLATES.email, 'print.document')).toBeNull();
    expect(findTemplate(adminConfig, TEMPLATES.deal, 'email.document')).toBeNull();
  });

  it('gives null for a root of a version the definition does not know', () => {
    const page = (v: number) => {
      const object = templatePage({
        id: newId(),
        key: 'x_v',
        title: { en: 'V' },
        type: 'print.document',
        settings: { typeId: DEAL },
        v,
      });
      return { id: object.id, key: object.key, ...(object.body as object) } as ResolvedPage;
    };
    for (const v of [0, 2, 1.5]) {
      const p = page(v);
      const config = { ...adminConfig, pages: [p] };
      expect(findTemplate(config, p.id, 'print.document'), `v ${v}`).toBeNull();
    }
    const ok = page(1);
    expect(findTemplate({ ...adminConfig, pages: [ok] }, ok.id, 'print.document')).not.toBeNull();
  });
});

describe('listTemplates', () => {
  it('lists the print templates of a type the caller reaches, by title, in the language', () => {
    expect(listTemplates(adminConfig, DEAL, 'en')).toEqual([
      { pageId: TEMPLATES.adminOnly, title: 'Admin sheet' },
      { pageId: TEMPLATES.deal, title: 'Deal sheet' },
    ]);
    expect(listTemplates(adminConfig, DEAL, 'fr')).toEqual([
      { pageId: TEMPLATES.adminOnly, title: 'Fiche admin' },
      { pageId: TEMPLATES.deal, title: 'Fiche affaire' },
    ]);
    // A regional language falls back to its base; an unknown one to English.
    expect(listTemplates(viewerConfig, DEAL, 'fr-CA')).toEqual([
      { pageId: TEMPLATES.deal, title: 'Fiche affaire' },
    ]);
    expect(listTemplates(viewerConfig, DEAL, 'de')).toEqual([
      { pageId: TEMPLATES.deal, title: 'Deal sheet' },
    ]);
    expect(listTemplates(viewerConfig, COMPANY, 'en')).toEqual([
      { pageId: TEMPLATES.company, title: 'Company sheet' },
    ]);
    // No e-mail template, no broken template, nothing for a type without templates.
    expect(listTemplates(adminConfig, newId(), 'en')).toEqual([]);
  });

  it('answers for a language tag Intl refuses', () => {
    expect(listTemplates(viewerConfig, DEAL, 'not a tag')).toEqual([
      { pageId: TEMPLATES.deal, title: 'Deal sheet' },
    ]);
  });
});

describe('hasReportBlocks', () => {
  const node = (type: string, more: Partial<BlockNode> = {}): BlockNode => ({
    id: newId(),
    type,
    v: 1,
    settings: {},
    ...more,
  });
  const pageOf = (root: BlockNode): ResolvedPage => ({
    id: newId(),
    key: 'x_report',
    title: { en: 'Report' },
    params: [],
    vars: [],
    root,
  });

  it('finds a report block at any depth, in children and in slots', () => {
    expect(hasReportBlocks(pageOf(node('report.table')))).toBe(true);
    expect(
      hasReportBlocks(pageOf(node('stack', { children: [node('text'), node('report.chart')] }))),
    ).toBe(true);
    expect(
      hasReportBlocks(
        pageOf(
          node('stack', {
            children: [node('columns', { slots: { start: [node('report.params')] } })],
          }),
        ),
      ),
    ).toBe(true);
  });

  it('is false for a page without one', () => {
    expect(hasReportBlocks(pageOf(node('print.document')))).toBe(false);
    expect(hasReportBlocks(pageOf(node('stack', { children: [node('reporting')] })))).toBe(false);
    const template = adminConfig.pages.find((p) => p.id === TEMPLATES.deal) as ResolvedPage;
    expect(hasReportBlocks(template)).toBe(false);
  });
});
