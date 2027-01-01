// TBLK2S11, the independent review of the module views (design part 60, section 5): one test for each
// finding, red until the finding is repaired. Nothing here changes a test that was there.
import { defineView } from '@erp/module-registry';
import { f } from '@erp/settings-registry';
import { beforeAll, describe, expect, it } from 'vitest';
import { codeSql, sql, sqlView, type ViewHandler } from '../../src/module-views/index.ts';
import { type InboxPlace, inboxPlace } from './inbox.ts';
import { callView, type Statement } from './support.ts';

describe('F1: inbox.leads beside inbox.leads.list, for a person from whom `lastMessageAt` is hidden', () => {
  const VIEW = 'views.inbox.leads';
  let place: InboxPlace;
  beforeAll(async () => {
    place = await inboxPlace(6011, 30);
  }, 180_000);

  it('who gets no list of leads from the twin gets no unread count of a lead from the view', async () => {
    const { timeless, admin } = place.people;
    // The seed has what the test needs: the count is told to who gets the twin's list.
    const open = await admin.ask('inbox.leads.list', {});
    expect(open.status).toBe(200);
    const items = (open.data as { items: { unreadCount: number }[] }).items;
    expect(items.some(({ unreadCount }) => unreadCount > 0)).toBe(true);

    // The twin answers this person nothing, whatever they ask: it is the only procedure of today
    // that tells how much of a lead nobody of the team has read (`tenant.inbox_lead_state`).
    for (const input of [{}, { filter: { unreadOnly: true } }, { filter: { assignee: null } }]) {
      const twin = await timeless.ask('inbox.leads.list', input);
      expect(twin.status, JSON.stringify(input)).not.toBe(200);
    }

    const told: string[] = [];
    for (const dir of ['asc', 'desc']) {
      const view = await timeless.ask(VIEW, { sort: [{ column: 'name', dir }], limit: 100 });
      const rows =
        view.status === 200
          ? (view.data as { rows: { id: string; values: Record<string, unknown> }[] }).rows
          : [];
      told.push(...rows.filter(({ values }) => 'unreadCount' in values).map(({ id }) => id));
    }
    expect(told).toEqual([]);
  }, 120_000);
});

describe('F2: SQL of a view is written in code, before the first call', () => {
  const TENANT = '0190a5e0-0000-7000-8000-00000000000a';
  const ME = '0190a5e0-0000-7000-8000-000000000001';
  const spec = defineView({
    module: 'demo',
    name: 'tagged',
    kind: 'rows',
    labelKey: 'demo:views.any',
    columns: { label: { type: 'text', labelKey: 'demo:columns.any' } },
    title: 'label',
    params: { tag: { field: f.text(), labelKey: 'demo:params.any' } },
  });

  it('`codeSql` makes no fragment while a view answers: a text of the request never becomes SQL', async () => {
    // What the author of a later view can write without any error at start or in a check.
    const view = sqlView(spec, {
      from: sql`demo_things t`,
      id: sql`t.id`,
      columns: { label: { sql: sql`t.label` } },
      where: (_, { tag }) => codeSql(`t.tag = '${tag}'`),
    }) as unknown as ViewHandler<never>;

    const statements: Statement[] = [];
    // No database: the statement is kept and answered with no row.
    const read = (async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        tenantId: TENANT,
        query: async (text: string, params: readonly unknown[] = []) => {
          statements.push({ text, params: [...params] });
          return [];
        },
      })) as never;
    const tag = "x' or tenant_id <> tenant_id or 'a' = 'a";
    const outcome = await callView(view, { read, userId: ME, input: { params: { tag } } }).then(
      () => 'answered',
      () => 'refused',
    );
    expect({
      outcome,
      withTheText: statements.filter(({ text }) => text.includes(tag)).length,
    }).toEqual({ outcome: 'refused', withTheText: 0 });
  });
});
