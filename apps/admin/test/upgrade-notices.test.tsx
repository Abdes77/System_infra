// What an upgrade or a rollback says and does not refuse (TUI04S01e): a role's own condition that
// starts to pick records by a value hidden from the role. The three screens of the console that
// make or undo an upgrade say it, in every language the catalog has: which workflow, which role,
// which field, that the write went through (or can be made), and what to do; the same for an API key
// and an outgoing webhook that acts as the role (TUI04S01f). The answers go through
// the real client of the staff API: `fetch` answers what `upgrades.plan`, `upgrades.apply` and
// `upgrades.rollback` really answer (`packages/server-admin/test/upgrades/upgrades.test.ts`,
// "TUI04S01e", asserts the same notice whole).
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Texts {
  planned: string;
  upgraded: string;
  rolledBack: string;
  code: Record<string, string>;
  action: Record<string, string>;
  todo: Record<string, string>;
  acting: Record<string, string>;
  actingTodo: Record<string, string>;
}
interface Admin {
  upgradeNotices: Texts;
  rollback: { open: string; confirm: string; done: string };
  upgradeReview: { apply: string; setBack: string };
  upgradesPage: { showChanges: string; select: string; apply_one: string; upgraded: string };
}
const catalogs = Object.fromEntries(
  ['en', 'ar-XB'].map((lang) => [
    lang,
    JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')) as { admin: Admin },
  ]),
);
const textsOf = (lang: string) => (catalogs[lang] as { admin: Admin }).admin;

const id = (n: number): string => `01a2aa09-2a58-7462-9596-${String(n).padStart(12, '0')}`;
const TENANT = id(1);
const TELL = id(2);
const SVC = id(3);
const TOTAL = id(4);
const SECRET = id(5);
const TEMPLATE = id(6);
const TICKET = id(8);
const LATER = id(12);
const ACTING = id(13);

const notice = (more: Record<string, unknown> = {}) => ({
  code: 'role_condition_hidden',
  workflowId: TELL,
  roleId: SVC,
  typeId: TICKET,
  action: 'read',
  fieldId: TOTAL,
  reaches: [{ typeId: TICKET, fieldId: SECRET }],
  ...more,
});
/** The same of an API key or a webhook that acts as the role. */
const actingNotice = (kind: string, more: Record<string, unknown> = {}) => {
  const { workflowId: _, ...rest } = notice();
  return { ...rest, acting: { kind, id: ACTING, name: 'Shop sync' }, ...more };
};
const object = (objectId: string, kind: string, key: string, body: unknown) => ({
  id: objectId,
  kind,
  key,
  rev: 1,
  body,
});
const field = (name: string) => ({ typeId: TICKET, name: { en: name }, type: 'text', order: 1 });
/** What `tenantConfig.draftGet` answers: the draft and the documents of its template layers. */
const configuration = {
  draft: {
    open: false,
    rev: 0,
    baseVersion: 3,
    doc: {
      schemaVersion: 2,
      objects: [
        object(TICKET, 'record_type', 'ticket', {
          name: { en: 'Ticket' },
          pluralName: { en: 'Tickets' },
          storage: 'json',
        }),
        object(TOTAL, 'field', 'total', field('Total')),
        object(SECRET, 'field', 'secret', field('Secret')),
        object(SVC, 'role', 'svc', { name: { en: 'Service' }, grants: {}, rules: {} }),
        object(TELL, 'workflow', 'tell', {
          name: { en: 'Tell the owner' },
          enabled: true,
          trigger: { kind: 'record', typeId: TICKET, on: ['created'] },
          runAs: { kind: 'role', roleId: SVC },
          start: id(9),
          steps: [{ id: id(9), type: 'notify', to: { roles: [SVC] }, title: { en: 'New' } }],
        }),
      ],
    },
  },
  layers: [{ templateId: TEMPLATE, version: 2, doc: { schemaVersion: 2, objects: [] } }],
};
const me = (...more: string[]) => ({
  staffId: id(20),
  name: 'Ada Staff',
  email: 'ada@staff.test',
  roleKey: 'owner',
  permissions: ['tenants.read', 'templates.read', 'upgrades.run', ...more],
});
const pins = {
  from: { templateId: TEMPLATE, version: 1 },
  to: { templateId: TEMPLATE, version: 2 },
};
const planOf = (notices?: unknown[]) => ({
  results: [
    {
      tenantId: TENANT,
      ok: true,
      ...pins,
      items: [{ id: TOTAL, kind: 'field', key: 'total', change: 'changed', fromRev: 1, toRev: 2 }],
      issues: [],
      hasDraft: false,
      draftIssues: [],
      ...(notices ? { notices } : {}),
    },
  ],
});
const applied = (notices?: unknown[]) => ({
  results: [
    { tenantId: TENANT, ok: true, version: 3, ...pins, items: [], ...(notices ? { notices } : {}) },
  ],
});

let answers: Record<string, unknown> = {};
let asked: string[] = [];
let mounted: { root: Root; host: HTMLElement } | null = null;

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<object>()),
  Link: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
// Before the client of the staff API is made: it keeps the `fetch` it finds then.
vi.stubGlobal('fetch', async (input: Request | string | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const name = url.pathname.replace('/api/rpc/', '').replaceAll('/', '.');
  asked.push(name);
  const answer = answers[name];
  const refused = { defined: true, code: 'FORBIDDEN', status: 403, message: 'Forbidden' };
  return new Response(JSON.stringify({ json: answer ?? refused }), {
    status: answer === undefined ? 403 : 200,
    headers: { 'content-type': 'application/json' },
  });
});
const { RollbackUpgrade } = await import('../src/routes/upgrades/rollback');
const { ReviewPage } = await import('../src/routes/upgrades/review');
const { UpgradesPage } = await import('../src/routes/upgrades/page');
const { ACTING_KINDS, NOTICE_CODES } = await import('../src/routes/upgrades/upgrade-notices');

beforeEach(() => {
  answers = {
    'staff.me': me('config.edit'),
    'tenants.get': { id: TENANT, name: 'Globex' },
    'tenantConfig.draftGet': configuration,
  };
  asked = [];
});
const unmount = async () => {
  const { root, host } = mounted ?? {};
  await act(async () => root?.unmount());
  host?.remove();
  mounted = null;
};
afterEach(unmount);
afterAll(() => {
  vi.unstubAllGlobals();
});

const all = (name: string) => [...document.querySelectorAll(`[data-slot="${name}"]`)];
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const until = (check: () => void) =>
  vi.waitFor(async () => {
    await settle();
    check();
  });
/** Clicks a button once it can be clicked. */
const click = async (label: string) => {
  await until(() => expect(button(label)?.disabled, label).toBe(false));
  await act(async () => button(label)?.click());
};

async function mount(node: ReactNode, lang = 'en'): Promise<void> {
  const i18n = await initI18n({
    fetcher: async () => ({ ok: true, json: async () => catalogs[lang] }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>{node}</QueryClientProvider>
      </I18nextProvider>,
    ),
  );
}
async function rollBack(lang = 'en', canEdit = true): Promise<void> {
  await mount(<RollbackUpgrade tenantId={TENANT} canEdit={canEdit} />, lang);
  const { rollback } = textsOf(lang);
  await click(rollback.open);
  await click(rollback.confirm);
  await until(() => expect(all('rollback-notice')).toHaveLength(1));
}

/** A catalog text with its placeholders filled in. */
const filled = (template: string | undefined, values: Record<string, string>): string =>
  Object.entries(values).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, v), template ?? '');
const NAMED = { workflow: 'Tell the owner', role: 'Service', field: 'Total' };
/** What the notice shows: its first line, its lines and what to do. */
const shown = () => {
  const [box] = all('upgrade-notices');
  return {
    about: box?.getAttribute('data-about'),
    role: box?.getAttribute('role'),
    title: box?.firstElementChild?.textContent,
    lines: all('upgrade-notice').map((li) => li.textContent),
    todo: all('upgrade-notice-todo').map((p) => p.textContent),
  };
};
const expected = (lang: string, about: 'planned' | 'upgraded' | 'rolledBack', values = NAMED) => {
  const texts = textsOf(lang).upgradeNotices;
  return {
    about,
    role: 'status',
    title: texts[about],
    lines: [
      filled(texts.code.role_condition_hidden, { ...values, action: texts.action.read as string }),
    ],
    todo: [texts.todo.role_condition_hidden],
  };
};
const nothingLeaks = () => {
  // Neither a code nor an id of the answer where the names are known.
  const text = document.body.textContent ?? '';
  for (const raw of ['role_condition_hidden', TELL, SVC, TOTAL, SECRET, '{{']) {
    expect(text).not.toContain(raw);
  }
};

describe.each(['en', 'ar-XB'])('an upgrade that asks for a look at a condition, in %s', (lang) => {
  it('the rollback says that it went through, for which workflow, role and field, and what to do', async () => {
    answers['upgrades.rollback'] = {
      tenantId: TENANT,
      version: 4,
      pins: [pins.from],
      notices: [notice()],
    };
    await rollBack(lang);
    await until(() => expect(shown()).toEqual(expected(lang, 'rolledBack')));
    expect(all('rollback-notice')[0]?.textContent).toBe(
      filled(textsOf(lang).rollback.done, { version: '4' }),
    );
    expect(all('rollback-refused')).toEqual([]);
    nothingLeaks();
  });

  it('the review of one tenant says it before the upgrade is applied, and once it went through', async () => {
    answers['upgrades.plan'] = planOf([notice()]);
    answers['upgrades.apply'] = applied([notice()]);
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />, lang);
    await until(() => expect(shown()).toEqual(expected(lang, 'planned')));
    await click(textsOf(lang).upgradeReview.apply);
    await until(() => expect(shown()).toEqual(expected(lang, 'upgraded')));
    expect(all('review-result')[0]?.getAttribute('data-status')).toBe('ok');
    nothingLeaks();
  });

  // The answer of `upgrades.apply` in "TUI04S01f plan and apply" of the same file.
  it.each(['api_key', 'webhook'] as const)(
    'the review says it of what acts as the role by the name in the answer, before and after: %s',
    async (kind) => {
      answers['upgrades.plan'] = planOf([actingNotice(kind)]);
      answers['upgrades.apply'] = applied([actingNotice(kind)]);
      await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />, lang);
      const texts = textsOf(lang).upgradeNotices;
      const said = (about: 'planned' | 'upgraded') => ({
        about,
        role: 'status',
        title: texts[about],
        lines: [
          filled(texts.acting[kind], {
            ...{ name: 'Shop sync', role: 'Service', field: 'Total' },
            action: texts.action.read as string,
          }),
        ],
        todo: [texts.actingTodo.role_condition_hidden],
      });
      await until(() => expect(shown()).toEqual(said('planned')));
      await click(textsOf(lang).upgradeReview.apply);
      await until(() => expect(shown()).toEqual(said('upgraded')));
      expect(all('review-result')[0]?.getAttribute('data-status')).toBe('ok');
      nothingLeaks();
      expect(document.body.textContent).not.toContain(ACTING);
    },
  );
});

describe('an upgrade that asks for a look at a condition', () => {
  const { upgradesPage, upgradeNotices, upgradeReview } = textsOf('en');

  it('the upgrade of several tenants says it per tenant, before and after', async () => {
    answers['templates.list'] = {
      templates: [{ id: TEMPLATE, key: 'crm', name: 'CRM', latestVersion: 2, tenantCount: 1 }],
    };
    answers['templates.versions'] = {
      versions: [2, 1].map((version) => ({
        version,
        createdAt: '2026-12-01T00:00:00.000Z',
        createdBy: null,
        note: null,
      })),
    };
    answers['upgrades.candidates'] = {
      tenants: [{ id: TENANT, name: 'Globex', subdomain: 'globex', version: 1 }],
    };
    answers['upgrades.plan'] = planOf([notice()]);
    answers['upgrades.apply'] = applied([notice()]);
    await mount(<UpgradesPage />);
    await until(() => expect(document.querySelectorAll('select option').length).toBeGreaterThan(1));
    const select = document.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      select.value = TEMPLATE;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const box = `[aria-label="${filled(upgradesPage.select, { name: 'Globex' })}"]`;
    await until(() => expect(document.querySelector(box)).not.toBeNull());
    await act(async () => document.querySelector<HTMLElement>(box)?.click());
    await click(upgradesPage.showChanges);
    await until(() => expect(shown()).toEqual(expected('en', 'planned')));
    await click(upgradesPage.apply_one);
    await until(() => expect(shown()).toEqual(expected('en', 'upgraded')));
    expect(all('upgrade-result')[0]?.getAttribute('data-status')).toBe('ok');
    nothingLeaks();
  });

  // The join of the two things an applied upgrade may say beside its number (TUI04 merge 3): the
  // choices that were set back to the tenant's, and the conditions to look at.
  it('an applied upgrade says both the choices that were set back and the condition to look at', async () => {
    const unit = `/rules/${TICKET}/update`;
    const merged = {
      id: SVC,
      kind: 'role',
      key: 'svc',
      change: 'merged',
      fromRev: 1,
      toRev: 2,
      units: [
        { unit, status: 'both', take: 'tenant', setBack: true },
        { unit: '/grants/export', status: 'both', take: 'template' },
      ],
    };
    answers['upgrades.plan'] = planOf([notice()]);
    answers['upgrades.apply'] = {
      results: [
        { tenantId: TENANT, ok: true, version: 3, ...pins, items: [merged], notices: [notice()] },
      ],
    };
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />);
    await until(() => expect(shown()).toEqual(expected('en', 'planned')));
    expect(all('review-set-back')).toEqual([]);
    await click(upgradeReview.apply);
    await until(() => expect(shown()).toEqual(expected('en', 'upgraded')));
    expect(all('review-result')[0]?.getAttribute('data-status')).toBe('ok');
    const setBack = all('review-set-back');
    expect(setBack).toHaveLength(1);
    expect(setBack[0]?.firstElementChild?.textContent).toBe(textsOf('en').upgradeReview.setBack);
    // Only the unit that was set back, not the one that took the template's value.
    expect(setBack[0]?.querySelectorAll('li')).toHaveLength(1);
    expect(setBack[0]?.querySelector('li')?.textContent).toContain(TICKET.slice(-8));

    // Without a unit set back the line is not there, and the notice still is.
    await unmount();
    answers['upgrades.apply'] = applied([notice()]);
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />);
    await click(upgradeReview.apply);
    await until(() => expect(shown()).toEqual(expected('en', 'upgraded')));
    expect(all('review-set-back')).toEqual([]);
  });

  // The review of TUI04S01e: the notice of the plan is no word on an upgrade that was refused.
  it('an upgrade that is refused says nothing of the conditions it was planned with, on the review and on the page of several tenants', async () => {
    const refused = {
      results: [
        {
          tenantId: TENANT,
          ok: false,
          code: 'VALIDATION',
          message: 'the upgraded workflows have issues',
          issues: [],
        },
      ],
    };
    answers['upgrades.plan'] = planOf([notice()]);
    answers['upgrades.apply'] = refused;
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />);
    await until(() => expect(shown()).toEqual(expected('en', 'planned')));
    await click(upgradeReview.apply);
    await until(() =>
      expect(all('review-result').map((r) => r.getAttribute('data-status'))).toEqual(['failed']),
    );
    expect(all('upgrade-notices')).toEqual([]);
    await unmount();

    answers['templates.list'] = {
      templates: [{ id: TEMPLATE, key: 'crm', name: 'CRM', latestVersion: 2, tenantCount: 1 }],
    };
    answers['templates.versions'] = {
      versions: [2, 1].map((version) => ({
        version,
        createdAt: '2026-12-01T00:00:00.000Z',
        createdBy: null,
        note: null,
      })),
    };
    answers['upgrades.candidates'] = {
      tenants: [{ id: TENANT, name: 'Globex', subdomain: 'globex', version: 1 }],
    };
    await mount(<UpgradesPage />);
    await until(() => expect(document.querySelectorAll('select option').length).toBeGreaterThan(1));
    const select = document.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      select.value = TEMPLATE;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const box = `[aria-label="${filled(upgradesPage.select, { name: 'Globex' })}"]`;
    await until(() => expect(document.querySelector(box)).not.toBeNull());
    await act(async () => document.querySelector<HTMLElement>(box)?.click());
    await click(upgradesPage.showChanges);
    await until(() => expect(shown()).toEqual(expected('en', 'planned')));
    await click(upgradesPage.apply_one);
    await until(() =>
      expect(all('upgrade-result').map((r) => r.getAttribute('data-status'))).toEqual(['failed']),
    );
    expect(all('upgrade-notices')).toEqual([]);
  });

  it('an unknown code gets the general text; an object the configuration does not hold yet shows its id', async () => {
    answers['upgrades.plan'] = planOf([
      notice({ code: 'brand_new', action: 'approve' }),
      notice({ workflowId: LATER, action: 'update' }),
    ]);
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />);
    const { code, action, todo } = upgradeNotices;
    await until(() =>
      expect(shown()).toMatchObject({
        lines: [
          filled(code.other, NAMED),
          filled(code.role_condition_hidden, {
            ...NAMED,
            workflow: LATER,
            action: action.update as string,
          }),
        ],
        todo: [todo.other, todo.role_condition_hidden],
      }),
    );
    expect(document.body.textContent).not.toContain('brand_new');
  });

  it('beside a workflow each kind has its own line and advice once; an unknown kind or code gets the general text, one without a name its id', async () => {
    answers['upgrades.plan'] = planOf([
      notice(),
      actingNotice('api_key'),
      actingNotice('webhook', { acting: { kind: 'webhook', id: ACTING } }),
      actingNotice('robot'),
      actingNotice('api_key', { code: 'brand_new', typeId: LATER }),
    ]);
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />);
    const { code, acting, action, todo, actingTodo } = upgradeNotices;
    const values = { name: 'Shop sync', role: 'Service', field: 'Total' };
    const read = { action: action.read as string };
    await until(() =>
      expect(shown()).toMatchObject({
        lines: [
          filled(code.role_condition_hidden, { ...NAMED, ...read }),
          filled(acting.api_key, { ...values, ...read }),
          filled(acting.webhook, { ...values, ...read, name: ACTING }),
          filled(acting.other, values),
          filled(acting.other, values),
        ],
        todo: [todo.role_condition_hidden, actingTodo.role_condition_hidden, actingTodo.other],
      }),
    );
    expect(document.body.textContent).not.toMatch(/robot|brand_new|\{\{/);
  });

  it('shows the ids without the right to read the configuration, and does not ask for it; also when it cannot be read', async () => {
    const ids = expected('en', 'rolledBack', { workflow: TELL, role: SVC, field: TOTAL });
    answers['upgrades.rollback'] = {
      tenantId: TENANT,
      version: 4,
      pins: [pins.from],
      notices: [notice()],
    };
    await rollBack('en', false);
    await until(() => expect(shown()).toEqual(ids));
    expect(asked).toEqual(['upgrades.rollback']);
    await unmount();
    delete answers['tenantConfig.draftGet'];
    await rollBack();
    await until(() => expect(shown()).toEqual(ids));
  });

  it('says nothing without a notice, and asks for no name', async () => {
    answers['upgrades.plan'] = planOf();
    answers['upgrades.apply'] = applied();
    await mount(<ReviewPage tenantId={TENANT} templateId={TEMPLATE} version={2} />);
    await click(upgradeReview.apply);
    await until(() => expect(all('review-result')).toHaveLength(1));
    expect(all('upgrade-notices')).toEqual([]);
    await unmount();
    answers['upgrades.rollback'] = { tenantId: TENANT, version: 4, pins: [pins.from] };
    await rollBack();
    expect(all('upgrade-notices')).toEqual([]);
    expect(asked).not.toContain('tenantConfig.draftGet');
  });

  it('the runbook says what to do and names every code the screens have a text for', () => {
    const runbook = readFileSync('docs/RUNBOOK.md', 'utf8');
    const from = runbook.indexOf("**An upgrade that asks for a look at a role's condition.**");
    expect(from).toBeGreaterThan(0);
    const section = runbook.slice(from, runbook.indexOf('\n## ', from));
    for (const code of NOTICE_CODES) expect(section, code).toContain(`\`${code}\``);
    const known = [...NOTICE_CODES, 'other'].sort();
    expect(Object.keys(upgradeNotices.code).sort()).toEqual(known);
    expect(Object.keys(upgradeNotices.todo).sort()).toEqual(known);
    for (const kind of ACTING_KINDS) expect(section, kind).toContain(`\`${kind}\``);
    expect(Object.keys(upgradeNotices.acting).sort()).toEqual([...ACTING_KINDS, 'other'].sort());
    expect(Object.keys(upgradeNotices.actingTodo).sort()).toEqual(known);
  });
});
