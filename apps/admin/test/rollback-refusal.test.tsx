// The rollback of a template upgrade that the tenant's own workflows refuse (TUI04S01d): the
// Configuration tab says which workflow refuses it, why and what to do instead, in every language
// the catalog has. The answers go through the real client of the staff API: `fetch` answers what
// `upgrades.rollback` really answers (`packages/server-admin/test/upgrades/upgrades.test.ts`,
// "TUI04S01d rollback", asserts the same body). The server's English is never shown, a code this
// console does not know gets the general text, and the other failures keep their texts.
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Texts {
  open: string;
  confirm: string;
  nothing: string;
  failed: string;
  done: string;
  refused: {
    title: string;
    workspace: string;
    instead: string;
    code: Record<string, string>;
  };
}
const catalogs = Object.fromEntries(
  ['en', 'ar-XB'].map((lang) => [
    lang,
    JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8')) as {
      admin: { rollback: Texts };
    },
  ]),
);

const id = (n: number): string => `01a2aa09-2a58-7462-9596-${String(n).padStart(12, '0')}`;
const TENANT = id(1);
const TELL = id(2);
const COUNT = id(3);

const issue = (path: string, code: string, message: string) => ({ path, code, message });
const refusal = (issues: unknown[]) => ({
  status: 422,
  json: {
    defined: true,
    code: 'VALIDATION',
    status: 422,
    message: 'Invalid input',
    data: { issues },
  },
});
const exceeds = issue(
  `objects.${TELL}`,
  'run_as_exceeds',
  JSON.stringify([{ path: `steps.${id(9)}.body.en`, typeId: id(8), field: 'updatedBy' }]),
);

/** What `tenants.objectNames` answers: the workflow it knows. */
const configuration = {
  status: 200,
  json: { names: { [TELL]: { name: { en: 'Tell the owner' } } } },
};

let answers: Record<string, { status: number; json: unknown }> = {};
/** What the answer of a procedure waits for. */
let held: Record<string, Promise<void>> = {};
let asked: string[] = [];
/** The input of the last call of each procedure. */
let inputs: Record<string, unknown> = {};
let mounted: { root: Root; host: HTMLElement } | null = null;

// Before the client of the staff API is made: it keeps the `fetch` it finds then.
vi.stubGlobal('fetch', async (input: Request | string | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const name = url.pathname.replace('/api/rpc/', '').replaceAll('/', '.');
  asked.push(name);
  if (input instanceof Request) inputs[name] = JSON.parse(await input.clone().text()).json;
  await held[name];
  const answer = answers[name];
  if (!answer) throw new Error(`no answer for ${name}`);
  return new Response(JSON.stringify({ json: answer.json }), {
    status: answer.status,
    headers: { 'content-type': 'application/json' },
  });
});
const { RollbackUpgrade } = await import('../src/routes/upgrades/rollback');
const { REFUSAL_CODES } = await import('../src/routes/upgrades/workflow-refusal');

beforeEach(() => {
  answers = {};
  held = {};
  asked = [];
  inputs = {};
});
afterAll(() => {
  vi.unstubAllGlobals();
});

afterEach(async () => {
  const { root, host } = mounted ?? {};
  await act(async () => root?.unmount());
  host?.remove();
  mounted = null;
});

const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label);

/** Waits until `check` holds, in turns of their own. */
const until = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    check();
  });

/** Opens the tab part, asks for the rollback and confirms it; waits until the dialog is gone. */
async function rollBack(lang = 'en', canEdit = true): Promise<void> {
  const i18n = await initI18n({
    fetcher: async () => ({ ok: true, json: async () => catalogs[lang] }),
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  mounted = { root, host };
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <RollbackUpgrade tenantId={TENANT} canEdit={canEdit} />
        </QueryClientProvider>
      </I18nextProvider>,
    ),
  );
  await askAgain(lang);
}
/** Asks for the rollback on the page that stands. */
async function askAgain(lang = 'en'): Promise<void> {
  const { open, confirm } = textsOf(lang);
  for (const label of [open, confirm]) {
    await act(async () => button(label)?.click());
  }
  await until(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
}

const textsOf = (lang: string) => (catalogs[lang] as { admin: { rollback: Texts } }).admin.rollback;

describe.each(['en', 'ar-XB'])('a rollback the workflows refuse, in %s', (lang) => {
  it('shows the workflow by name, the reason and the way instead, and nothing of the server’s text', async () => {
    answers = { 'upgrades.rollback': refusal([exceeds]), 'tenants.objectNames': configuration };
    await rollBack(lang);
    const { refused } = textsOf(lang);
    await until(() => expect(slot('rollback-refusal')?.textContent).toContain('Tell the owner'));
    const shown = slot('rollback-refused');
    expect(shown?.getAttribute('role')).toBe('alert');
    const parts = [...(shown?.children ?? [])];
    expect(parts[0]?.textContent).toBe(refused.title);
    expect([...document.querySelectorAll('[data-slot="rollback-refusal"]')]).toHaveLength(1);
    expect(slot('rollback-refusal')?.textContent).toBe(
      `Tell the owner${refused.code.run_as_exceeds} run_as_exceeds`,
    );
    expect(parts.at(-1)?.textContent).toBe(refused.instead);
    expect(shown?.textContent).not.toContain('updatedBy');
    expect(shown?.textContent).not.toContain('Invalid input');
    expect(slot('rollback-notice')).toBeNull();
  });
});

describe('a rollback the workflows refuse', () => {
  const { refused, failed, nothing } = textsOf('en');
  const lines = () =>
    [...document.querySelectorAll('[data-slot="rollback-refusal"]')].map((li) => [
      li.querySelector('span')?.textContent,
      ...[...li.querySelectorAll('li')].map((reason) => reason.textContent),
    ]);

  it('lists every workflow once with each of its reasons; an unknown workflow by its id, the limit for all, an unknown code with the general text', async () => {
    answers = {
      'upgrades.rollback': refusal([
        exceeds,
        issue(`objects.${TELL}`, 'missing_ref', '["trigger.typeId"]'),
        issue(`objects.${COUNT}`, 'invalid_formula', '[{"path":"x","code":"unknown_name"}]'),
        issue(`objects.${COUNT}`, 'brand_new', 'Some English of the server'),
        issue('objects', 'too_many_active', 'workflows.active'),
      ]),
      'tenants.objectNames': configuration,
    };
    await rollBack();
    await until(() => expect(lines()[0]?.[0]).toBe('Tell the owner'));
    expect(lines()).toEqual([
      [
        'Tell the owner',
        `${refused.code.run_as_exceeds} run_as_exceeds`,
        `${refused.code.missing_ref} missing_ref`,
      ],
      [COUNT, `${refused.code.invalid_formula} invalid_formula`, `${refused.code.other} brand_new`],
      [refused.workspace, `${refused.code.too_many_active} too_many_active`],
    ]);
    // Each workflow once, and no id for the workspace as a whole.
    expect(inputs['tenants.objectNames']).toEqual({ tenantId: TENANT, ids: [TELL, COUNT] });
    expect(document.body.textContent).not.toContain('Some English of the server');
  });

  it('shows the id when the names cannot be read, and does not ask for them without the right to', async () => {
    const byId = [[TELL, `${refused.code.run_as_exceeds} run_as_exceeds`]];
    answers = {
      'upgrades.rollback': refusal([exceeds]),
      'tenants.objectNames': {
        status: 403,
        json: { defined: true, code: 'FORBIDDEN', status: 403, message: 'Forbidden' },
      },
    };
    await rollBack();
    expect(lines()).toEqual(byId);
    await act(async () => mounted?.root.unmount());
    mounted?.host.remove();
    asked = [];
    await rollBack('en', false);
    expect(lines()).toEqual(byId);
    expect(asked).toEqual(['upgrades.rollback']);
  });

  it('shows the refusal at once with the id, and the name when it comes', async () => {
    let answer = () => {};
    held['tenants.objectNames'] = new Promise((resolve) => {
      answer = resolve;
    });
    answers = { 'upgrades.rollback': refusal([exceeds]), 'tenants.objectNames': configuration };
    await rollBack();
    const reason = `${refused.code.run_as_exceeds} run_as_exceeds`;
    await until(() => expect(asked).toContain('tenants.objectNames'));
    expect(lines()).toEqual([[TELL, reason]]);
    answer();
    await until(() => expect(lines()).toEqual([['Tell the owner', reason]]));
  });

  it('a name that comes after a second refusal changes nothing of it', async () => {
    let late = () => {};
    held['tenants.objectNames'] = new Promise((resolve) => {
      late = resolve;
    });
    answers = { 'upgrades.rollback': refusal([exceeds]), 'tenants.objectNames': configuration };
    await rollBack();
    await until(() => expect(asked).toContain('tenants.objectNames'));

    // The second is refused for another workflow, whose name comes at once.
    delete held['tenants.objectNames'];
    answers = {
      'upgrades.rollback': refusal([issue(`objects.${COUNT}`, 'missing_ref', '[]')]),
      'tenants.objectNames': {
        status: 200,
        json: { names: { [COUNT]: { name: { en: 'Count' } } } },
      },
    };
    await askAgain();
    const second = [['Count', `${refused.code.missing_ref} missing_ref`]];
    await until(() => expect(lines()).toEqual(second));

    answers['tenants.objectNames'] = configuration;
    late();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(lines()).toEqual(second);
  });

  it('asks for no name when only the workspace as a whole refuses', async () => {
    answers = {
      'upgrades.rollback': refusal([issue('objects', 'too_many_active', 'workflows.active')]),
    };
    await rollBack();
    expect(lines()).toEqual([
      [refused.workspace, `${refused.code.too_many_active} too_many_active`],
    ]);
    expect(asked).toEqual(['upgrades.rollback']);
  });

  it.each([
    [
      'the newest version is no upgrade',
      {
        status: 409,
        json: {
          defined: true,
          code: 'CONFLICT',
          status: 409,
          message: 'Conflict',
          data: { reason: 'not_upgraded' },
        },
      },
      nothing,
    ],
    ['another refusal of the input', refusal([{ path: 'tenantId', code: 'invalid_id' }]), failed],
    [
      'an error of the server',
      {
        status: 500,
        json: { defined: false, code: 'INTERNAL_SERVER_ERROR', status: 500, message: 'Oops' },
      },
      failed,
    ],
  ])('keeps the text of the other failures: %s', async (_label, answer, expected) => {
    answers = { 'upgrades.rollback': answer };
    await rollBack();
    expect(slot('rollback-notice')?.textContent).toBe(expected);
    expect(slot('rollback-notice')?.getAttribute('role')).toBe('alert');
    expect(slot('rollback-refused')).toBeNull();
    expect(asked).toEqual(['upgrades.rollback']);
  });

  it('the runbook says what to do and names every code the screen has a text for', () => {
    const runbook = readFileSync('docs/RUNBOOK.md', 'utf8');
    const from = runbook.indexOf(
      '**Rollback refused for a customer: why, and what to do instead.**',
    );
    expect(from).toBeGreaterThan(0);
    const section = runbook.slice(from, runbook.indexOf('\n## ', from));
    for (const code of REFUSAL_CODES) {
      expect(section, code).toContain(`\`${code}\``);
      expect(refused.code[code], code).toBeTruthy();
    }
    expect(Object.keys(refused.code).sort()).toEqual([...REFUSAL_CODES, 'other'].sort());
  });
});
