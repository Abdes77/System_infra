// `/upgrades/change-sets` and `/upgrades/change-sets/$changeSetId` (track TUI19, QU19.6): making a
// change set, previewing it, applying it and going on to the waves, by the pages' addresses against
// the faked staff API. The last part runs the real client with `fetch` faked, for the proof that
// making, previewing and applying really send their requests.
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Answers,
  after,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  gate,
  loadStaff,
  refusal,
  refusalAt,
  renderStaff,
  renderStaffOverFetch,
  settle,
  staffApi,
  tx,
  type,
  until,
} from './care-support';

const fake = vi.hoisted(() => ({ real: false }));
vi.mock('@orpc/client', async (actual) => {
  const mocked = (await import('./care-support')).orpcMock;
  const real = await actual<typeof import('@orpc/client')>();
  return {
    ...real,
    createORPCClient: (...args: Parameters<typeof real.createORPCClient>) =>
      fake.real ? real.createORPCClient(...args) : mocked.createORPCClient(),
  };
});

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/upgrades/change-sets?new=1');

afterEach(async () => {
  await endCase();
  page = null;
  fake.real = false;
});

const OWNER = ['templates.read', 'templates.write', 'upgrades.run'];
const SUPPORT = ['templates.read'];
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '33333333-3333-4333-8333-333333333333';
const T4 = '44444444-4444-4444-8444-444444444444';

const template = (id: string, name: string, more = {}) => ({
  id,
  key: name.toLowerCase(),
  name,
  latestVersion: 3,
  draftOpen: false,
  ...more,
});
const TEMPLATES = [
  template(T1, 'CRM'),
  template(T2, 'Shop', { draftOpen: true }),
  template(T3, 'Fresh', { latestVersion: null }),
  template(T4, 'Desk'),
];

const REMOVE = { op: 'remove' as const, id: 'object-1' };
const REMOVE_TOO = { op: 'remove' as const, id: 'object-2' };
const RESTORE = { op: 'restore' as const, id: 'object-2' };
const UPDATE = { op: 'update' as const, id: 'object-3', body: { appName: 'New name' } };

const SET = {
  id: 's1',
  name: 'Rename the app',
  ops: [UPDATE, REMOVE],
  createdBy: 'staff-1',
  createdAt: '2026-12-23T10:00:00.000Z',
};
const detailOf = (more = {}) => ({ ...SET, runs: [], ...more });

const previewRow = (templateId: string, more = {}) => ({
  templateId,
  ok: true,
  draftOpen: false,
  baseVersion: 3,
  issues: [],
  counts: { added: 0, changed: 1, removed: 2 },
  ...more,
});
const PREVIEWS: Record<string, ReturnType<typeof previewRow>> = {
  [T1]: previewRow(T1),
  [T2]: previewRow(T2, { draftOpen: true }),
  [T3]: previewRow(T3, {
    ok: false,
    baseVersion: null,
    issues: [{ path: 'templateId', code: 'no_published_version' }],
  }),
  [T4]: previewRow(T4, {
    ok: false,
    issues: [{ path: 'objects.page-1', code: 'missing_ref' }],
  }),
};

const answersOf = (more: Answers = {}): Answers => ({
  'changeSets.list': { items: [], nextCursor: null },
  'changeSets.create': { ...SET, id: 'made-1' },
  'changeSets.get': detailOf(),
  'changeSets.preview': ({ templateIds }: { templateIds: string[] }) => ({
    results: templateIds.map((id) => PREVIEWS[id] ?? previewRow(id)),
  }),
  'changeSets.apply': ({ templateIds }: { templateIds: string[] }) => ({
    results: templateIds.map((templateId) => ({ templateId, state: 'applied', version: 4 })),
  }),
  'templates.list': { templates: TEMPLATES },
  'staffUsers.list': { users: [] },
  ...more,
});

const text = () => document.body.textContent ?? '';

async function visit(address: string, answers: Answers = {}, permissions = OWNER) {
  const staff = staffApi(answersOf(answers), permissions);
  page = await renderStaff(address);
  await until(() => expect(page?.host.querySelector('[data-care-page]')).not.toBeNull());
  await settle();
  return { ...page, staff };
}

async function choose(control: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

/** Two clicks in one turn, as a fast hand makes them. */
async function twice(el: HTMLElement) {
  await act(async () => {
    el.click();
    el.click();
  });
  await settle();
}

/** happy-dom animates nothing; a browser keeps a closing drawer or dialog on screen for its fade. */
function fading() {
  const drawn = window.getComputedStyle.bind(window);
  return vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (el, pseudo) =>
      new Proxy(drawn(el, pseudo), {
        get: (of, key) =>
          key === 'animationName'
            ? el.getAttribute('data-state') === 'closed'
              ? 'exit'
              : 'enter'
            : Reflect.get(of, key, of),
      }),
  );
}

// ---------- the form ----------

async function openForm(answers: Answers = {}, permissions = OWNER) {
  const seen = await visit('/upgrades/change-sets?new=1', answers, permissions);
  await until(() => expect(dialogs()).toBe(1));
  return seen;
}

const input = (key: string) => field(dialog(), tx(key)) as HTMLInputElement;
const select = (key: string) => field(dialog(), tx(key)) as HTMLSelectElement;
const save = () => click(button(dialog(), 'Save'));
const addPasted = () => click(button(dialog(), tx('changeSets.form.addPasted')));
const addBuilt = () => click(button(dialog(), tx('changeSets.form.addBuilt')));
const paste = async (value: unknown) => {
  await type(
    input('changeSets.form.paste'),
    typeof value === 'string' ? value : JSON.stringify(value),
  );
  await addPasted();
};
const listed = () =>
  [...dialog().querySelectorAll('[data-op] > p:first-child')].map((p) => p.textContent);
const jsonOfList = () =>
  [...dialog().querySelectorAll('[data-op] pre')].map((pre) => JSON.parse(pre.textContent ?? ''));
const act_ = (key: string, number: number) => click(button(dialog(), tx(key, { number })));

describe('making a change set', () => {
  it('sends nothing for a form that was saved untouched', async () => {
    const { staff } = await openForm();
    await save();
    expect(refusalAt(input('changeSets.form.name'))).toBe(tx('pageParts.issue.required'));
    expect(dialog().textContent).toContain(tx('changeSets.form.issue.no_ops'));
    expect(staff.count('changeSets.create')).toBe(0);
  });

  it('takes pasted operations and sends them as they were written', async () => {
    const { staff, router } = await openForm();
    await type(input('changeSets.form.name'), '  Rename the app  ');
    await paste([UPDATE, REMOVE]);
    expect(input('changeSets.form.paste').value).toBe('');
    expect(jsonOfList()).toEqual([UPDATE, REMOVE]);
    // One operation alone is a list of one.
    await paste(REMOVE_TOO);
    await save();
    expect(staff.inputs('changeSets.create')).toEqual([
      { name: 'Rename the app', ops: [UPDATE, REMOVE, REMOVE_TOO] },
    ]);
    await until(() => expect(router.state.location.pathname).toBe('/upgrades/change-sets/made-1'));
    await until(() =>
      expect(text()).toContain(tx('changeSets.one.made', { name: 'Rename the app' })),
    );
  });

  it('refuses broken JSON and a wrong shape, naming the place, and adds nothing', async () => {
    const { staff } = await openForm();
    await paste('[{"op":');
    expect(refusalAt(input('changeSets.form.paste'))).toBe(tx('changeSets.form.issue.broken'));
    const wrong = [
      [
        [REMOVE, { op: 'add', object: { id: 'a', kind: 'nonsense', key: 'k', body: {} } }],
        { number: 2, at: 'object.kind' },
      ],
      // What the schema would drop, the server refuses too.
      [[{ ...REMOVE, extra: 1 }], { number: 1, at: 'extra' }],
      [
        [{ op: 'update', id: 'x', body: { appName: 'A', nope: 1 } }],
        { number: 1, at: 'body.nope' },
      ],
      [[{ op: 'destroy', id: 'x' }], { number: 1, at: 'op' }],
      [[{ op: 'remove' }], { number: 1, at: 'id' }],
    ] as const;
    for (const [value, values] of wrong) {
      await paste(value);
      expect(refusalAt(input('changeSets.form.paste'))).toBe(
        tx('changeSets.form.issue.shape', values),
      );
    }
    await paste([7]);
    expect(refusalAt(input('changeSets.form.paste'))).toBe(
      tx('changeSets.form.issue.shape_whole', { number: 1 }),
    );
    await paste([]);
    expect(refusalAt(input('changeSets.form.paste'))).toBe(tx('changeSets.form.issue.none'));
    expect(listed()).toEqual([]);
    // What stands in the box and not in the list would be left out: it is not sent without it.
    await type(input('changeSets.form.name'), 'x');
    await save();
    expect(refusalAt(input('changeSets.form.paste'))).toBe(tx('changeSets.form.issue.not_added'));
    expect(staff.count('changeSets.create')).toBe(0);
  });

  it('refuses a pasted "restore" at its operation, and says what to do instead', async () => {
    const { staff } = await openForm();
    await paste([UPDATE, REMOVE, RESTORE]);
    expect(refusalAt(input('changeSets.form.paste'))).toBe(
      tx('changeSets.form.issue.restore', { number: 3 }),
    );
    expect(listed()).toEqual([]);
    // What was pasted stays, so that it can be corrected.
    expect(JSON.parse(input('changeSets.form.paste').value)).toEqual([UPDATE, REMOVE, RESTORE]);
    await type(input('changeSets.form.name'), 'x');
    await save();
    expect(staff.count('changeSets.create')).toBe(0);
  });

  it('refuses what stands in the builder at a field that is drawn, and nothing hidden', async () => {
    const { staff } = await openForm();
    await type(input('changeSets.form.name'), 'Mine');
    await paste(REMOVE);
    await choose(select('changeSets.form.op'), 'update');
    await type(input('changeSets.form.id'), 'object-3');
    await save();
    expect(refusalAt(input('changeSets.form.id'))).toBe(tx('changeSets.form.issue.not_added'));
    expect(document.activeElement).toBe(input('changeSets.form.id'));
    await type(input('changeSets.form.id'), '');
    await type(input('changeSets.form.body'), '{}');
    await save();
    expect(refusalAt(input('changeSets.form.body'))).toBe(tx('changeSets.form.issue.not_added'));
    expect(staff.count('changeSets.create')).toBe(0);
    // "Remove" draws no body: nobody could clear it there.
    await choose(select('changeSets.form.op'), 'remove');
    await save();
    expect(staff.inputs('changeSets.create')).toEqual([{ name: 'Mine', ops: [REMOVE] }]);
  });

  it('holds at most 200 operations', async () => {
    await openForm();
    await paste(Array.from({ length: 201 }, () => REMOVE));
    expect(refusalAt(input('changeSets.form.paste'))).toBe(
      tx('changeSets.form.issue.too_many', { max: 200 }),
    );
    expect(listed()).toEqual([]);
    await paste(Array.from({ length: 200 }, () => REMOVE));
    expect(listed()).toHaveLength(200);
    await paste(REMOVE);
    expect(listed()).toHaveLength(200);
    await choose(select('changeSets.form.op'), 'remove');
    await type(input('changeSets.form.id'), 'one-more');
    await addBuilt();
    expect(listed()).toHaveLength(200);
    expect(dialog().textContent).toContain(tx('changeSets.form.issue.too_many', { max: 200 }));
  });

  it('builds each of the three operations, reorders and removes them', async () => {
    const { staff } = await openForm();
    // A template has nothing below it that could be restored.
    expect([...select('changeSets.form.op').options].map((option) => option.value)).toEqual([
      'add',
      'update',
      'remove',
    ]);
    await addBuilt();
    expect(refusalAt(input('changeSets.form.key'))).toBe(tx('pageParts.issue.required'));
    // Nobody saved: the form does not say that nothing was saved.
    expect(dialog().textContent).not.toContain(tx('pageParts.issue.check'));
    await choose(select('changeSets.form.kind'), 'theme');
    await type(input('changeSets.form.key'), 'theme');
    await type(input('changeSets.form.body'), '{"appName":');
    await addBuilt();
    expect(refusalAt(input('changeSets.form.body'))).toBe(tx('changeSets.form.issue.broken'));
    await type(input('changeSets.form.body'), '{"appName":"A","nope":1}');
    await addBuilt();
    expect(refusalAt(input('changeSets.form.body'))).toBe(
      tx('changeSets.form.issue.wrong_at', { at: 'nope' }),
    );
    const newId = () =>
      /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(
        dialog().querySelector('[data-slot="new-id"]')?.textContent ?? '',
      )?.[0] as string;
    const first = newId();
    await type(input('changeSets.form.body'), '{"appName":"A"}');
    await addBuilt();
    // The next new object gets an id of its own.
    expect(newId()).not.toBe(first);

    await choose(select('changeSets.form.op'), 'update');
    await type(input('changeSets.form.id'), 'object-3');
    await type(input('changeSets.form.body'), '{"appName":"New name"}');
    await addBuilt();
    await choose(select('changeSets.form.op'), 'remove');
    await addBuilt();
    expect(refusalAt(input('changeSets.form.id'))).toBe(tx('pageParts.issue.required'));
    await type(input('changeSets.form.id'), 'object-1');
    await addBuilt();
    await type(input('changeSets.form.id'), 'object-2');
    await addBuilt();
    const added = {
      op: 'add',
      object: { id: first, kind: 'theme', key: 'theme', body: { appName: 'A' } },
    };
    expect(jsonOfList()).toEqual([added, UPDATE, REMOVE, REMOVE_TOO]);
    expect(listed()[0]).toBe(
      `1. ${tx('changeSets.ops.add', { kind: tx('changeSets.kind.theme'), key: 'theme' })}`,
    );

    await act_('changeSets.ops.downN', 1);
    expect(jsonOfList()).toEqual([UPDATE, added, REMOVE, REMOVE_TOO]);
    // The focus moves with the row.
    expect(document.activeElement).toBe(
      button(dialog(), tx('changeSets.ops.downN', { number: 2 })),
    );
    await act_('changeSets.ops.upN', 4);
    expect(jsonOfList()).toEqual([UPDATE, added, REMOVE_TOO, REMOVE]);
    await act_('changeSets.ops.removeN', 2);
    expect(jsonOfList()).toEqual([UPDATE, REMOVE_TOO, REMOVE]);
    expect(document.activeElement).toBe(
      button(dialog(), tx('changeSets.ops.removeN', { number: 2 })),
    );
    await type(input('changeSets.form.name'), 'Mine');
    await save();
    expect(staff.inputs('changeSets.create')).toEqual([
      { name: 'Mine', ops: [UPDATE, REMOVE_TOO, REMOVE] },
    ]);
  });

  it('shows the issues of the server at their operation, which they stay with', async () => {
    const { staff } = await openForm({
      'changeSets.create': refusal('VALIDATION', {
        issues: [
          { path: 'ops.1', code: 'invalid_shape' },
          { path: 'name', code: 'invalid_shape' },
        ],
      }),
    });
    await type(input('changeSets.form.name'), 'Mine');
    await paste([UPDATE, REMOVE]);
    await save();
    const refused = () =>
      [...dialog().querySelectorAll('[data-op]')].map(
        (row) => row.querySelector('[data-slot="op-refused"]')?.textContent ?? null,
      );
    await until(() => expect(refused()).toEqual([null, tx('changeSets.issue.op.invalid_shape')]));
    expect(refusalAt(input('changeSets.form.name'))).toBe(
      tx('changeSets.issue.name.invalid_shape'),
    );
    expect(dialog().textContent).toContain(tx('pageParts.issue.check'));
    await act_('changeSets.ops.upN', 2);
    expect(refused()).toEqual([tx('changeSets.issue.op.invalid_shape'), null]);
    await act_('changeSets.ops.removeN', 1);
    expect(refused()).toEqual([null]);
    // The form can be sent again.
    await save();
    expect(staff.count('changeSets.create')).toBe(2);
  });

  it('says that nothing was saved when the call fails', async () => {
    await openForm({ 'changeSets.create': new Error('offline') });
    await type(input('changeSets.form.name'), 'Mine');
    await paste(REMOVE);
    await save();
    await until(() => expect(dialog().textContent).toContain(tx('pageParts.issue.unknown')));
  });

  it('sends once for two clicks, and nothing after Cancel while the drawer fades', async () => {
    const held = gate();
    const { staff } = await openForm({ 'changeSets.create': after(held, SET) });
    await type(input('changeSets.form.name'), 'Mine');
    await paste(REMOVE);
    await twice(button(dialog(), 'Save'));
    expect(staff.count('changeSets.create')).toBe(1);
    await held.open();
    await page?.unmount();

    const spy = fading();
    try {
      const again = await openForm();
      await type(input('changeSets.form.name'), 'Mine');
      await paste(REMOVE);
      await click(button(dialog(), 'Cancel'));
      await click(button(dialog(), tx('pageParts.discard')));
      const drawer = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((d) =>
        d.textContent?.includes(tx('changeSets.form.paste')),
      ) as HTMLElement;
      expect(drawer.dataset.state).toBe('closed');
      await click(button(drawer, 'Save'));
      expect(again.staff.count('changeSets.create')).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('sends nothing more once it was made, while the form is still drawn', async () => {
    const { staff, router } = await openForm();
    // Neither way off the page is taken: the drawer is still there, as while it fades.
    vi.spyOn(router, 'navigate').mockImplementation(async () => {});
    vi.spyOn(router.history, 'push').mockImplementation(() => {});
    await type(input('changeSets.form.name'), 'Mine');
    await paste(REMOVE);
    await save();
    await until(() => expect(button(dialog(), 'Save').getAttribute('aria-busy')).toBe('false'));
    await save();
    expect(staff.count('changeSets.create')).toBe(1);
  });

  it('is not made in the name of somebody else who signed in since', async () => {
    const { staff } = await openForm();
    await type(input('changeSets.form.name'), 'Mine');
    await paste(REMOVE);
    staff.somebodyElse();
    await save();
    await settle(20);
    expect(staff.count('changeSets.create')).toBe(0);
  });

  it('gives the focus to the title when the address opened the form', async () => {
    const { router } = await openForm();
    await click(button(dialog(), tx('pageParts.closeForm')));
    expect(dialogs()).toBe(0);
    expect(router.state.location.search).toEqual({});
    expect(document.activeElement).toBe(document.querySelector('[data-slot="page-title"]'));
  });
});

describe('the list of change sets', () => {
  it('names each with its operations and maker, and reads further pages', async () => {
    const { staff } = await visit('/upgrades/change-sets', {
      'changeSets.list': ({ cursor }: { cursor?: string }) =>
        cursor
          ? { items: [{ ...SET, id: 's2', name: 'Second' }], nextCursor: null }
          : { items: [SET], nextCursor: 'next' },
    });
    await until(() => expect(text()).toContain('Rename the app'));
    const row = document.querySelector('[data-change-set="s1"]');
    expect(row?.textContent).toContain(tx('changeSets.ops.count', { count: 2 }));
    expect(row?.textContent).toContain(tx('changeSets.madeBy', { who: tx('alerts.who.you') }));
    expect(row?.querySelector('a')?.getAttribute('href')).toBe('/upgrades/change-sets/s1');
    await click(button(document.body, tx('changeSets.more')));
    await until(() => expect(text()).toContain('Second'));
    expect(staff.inputs('changeSets.list')).toEqual([{ limit: 20 }, { limit: 20, cursor: 'next' }]);
    const tabs = document.querySelector(`nav[aria-label="${tx('waves.tabs.label')}"]`);
    expect(tabs?.querySelector('[aria-current="page"]')?.textContent).toBe(tx('changeSets.tab'));
  });

  it('says that more could not be loaded, and goes on at the first new one', async () => {
    let fail = true;
    await visit('/upgrades/change-sets', {
      'changeSets.list': ({ cursor }: { cursor?: string }) => {
        if (!cursor) return { items: [SET], nextCursor: 'next' };
        if (fail) throw refusal('ERROR');
        return { items: [{ ...SET, id: 's2', name: 'Second' }], nextCursor: null };
      },
    });
    await until(() => expect(text()).toContain('Rename the app'));
    const more = () => button(document.body, tx('changeSets.more'));
    more().focus();
    await click(more());
    await until(() => expect(text()).toContain(tx('changeSets.moreFailed')));
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    expect(text()).toContain('Rename the app');
    fail = false;
    await click(more());
    await until(() => expect(text()).toContain('Second'));
    // The button is gone with the last page: the focus is not lost with it.
    expect(buttonsIn(document.body, tx('changeSets.more'))).toHaveLength(0);
    expect(document.activeElement).toBe(document.querySelector('[data-change-set="s2"] a'));
  });

  it('has its loading, error and empty states', async () => {
    const held = gate();
    let fail = true;
    await visit('/upgrades/change-sets', {
      'changeSets.list': after(held, () => {
        if (fail) throw refusal('ERROR');
        return { items: [], nextCursor: null };
      }),
    });
    await until(() => expect(text()).toContain(tx('changeSets.loading')));
    await held.open();
    await until(() => expect(text()).toContain(tx('changeSets.failed')));
    fail = false;
    await click(button(document.body, tx('pageParts.retry')));
    await until(() => expect(text()).toContain(tx('changeSets.emptyText')));
    expect(buttonsIn(document.body, tx('changeSets.new'))).toHaveLength(2);
  });

  it('asks nothing without templates.read, and says why', async () => {
    const { staff } = await visit('/upgrades/change-sets?new=1', {}, ['upgrades.run']);
    await until(() => expect(text()).toContain(tx('pageParts.notAllowed')));
    expect(staff.count('changeSets.list')).toBe(0);
    expect(dialogs()).toBe(0);
    await page?.unmount();
    const one = await visit('/upgrades/change-sets/s1', {}, ['upgrades.run']);
    await until(() => expect(text()).toContain(tx('pageParts.notAllowed')));
    expect(one.staff.count('changeSets.get')).toBe(0);
    expect(one.staff.count('templates.list')).toBe(0);
  });
});

// ---------- one change set ----------

async function openSet(answers: Answers = {}, permissions = OWNER) {
  const seen = await visit('/upgrades/change-sets/s1', answers, permissions);
  await until(() => expect(text()).toContain('CRM (crm)'));
  return seen;
}

const box = (name: string): HTMLElement => {
  const label = [...document.querySelectorAll('label')].find((l) =>
    l.textContent?.startsWith(`${name} (`),
  );
  return label?.querySelector('button') as HTMLElement;
};
async function chooseTemplates(...names: string[]) {
  for (const name of names) await click(box(name));
}
const runPreview = () => click(button(document.body, tx('changeSets.one.preview')));
async function previewOf(...names: string[]) {
  await chooseTemplates(...names);
  await runPreview();
  await until(() => expect(document.querySelectorAll('[data-preview]')).toHaveLength(names.length));
}
const previewText = (id: string) =>
  document.querySelector(`[data-preview="${id}"]`)?.textContent ?? '';
const resultText = (id: string) =>
  document.querySelector(`[data-result="${id}"]`)?.textContent ?? '';
const applyButtons = () =>
  [...document.querySelectorAll('button')].filter((b) => b.textContent?.startsWith('Apply to '));
const askApply = (count: number) =>
  click(button(document.body, tx('changeSets.one.apply', { count })));
const confirmApply = () => click(button(dialog(), tx('changeSets.one.askConfirm')));
const startLinks = () =>
  [...document.querySelectorAll('a')].filter((a) => a.textContent?.startsWith('Start waves'));

describe('the preview', () => {
  it('shows one template: fits, base version and counts, and writes nothing', async () => {
    const { staff } = await openSet();
    await previewOf('CRM');
    expect(previewText(T1)).toContain(tx('changeSets.one.fits'));
    expect(previewText(T1)).toContain(tx('changeSets.one.base', { version: 3 }));
    expect(previewText(T1)).toContain(
      tx('changeSets.one.counts', { added: 0, changed: 1, removed: 2 }),
    );
    expect(staff.inputs('changeSets.preview')).toEqual([{ changeSetId: 's1', templateIds: [T1] }]);
    expect(staff.count('changeSets.apply')).toBe(0);
  });

  it('shows several: an open draft, issues in words, one without a version', async () => {
    await openSet();
    await previewOf('CRM', 'Shop', 'Fresh', 'Desk');
    expect(previewText(T2)).toContain(tx('changeSets.one.draftSkips'));
    expect(previewText(T3)).toContain(tx('changeSets.one.fitsNot'));
    expect(previewText(T3)).toContain(tx('changeSets.issue.no_published_version'));
    expect(previewText(T3)).toContain(tx('changeSets.one.noBase'));
    expect(previewText(T4)).toContain(`${tx('wave.issue.missing_ref')} (objects.page-1)`);
    // The one without a published version is not among those applying names.
    expect(applyButtons().map((b) => b.textContent)).toEqual([
      tx('changeSets.one.apply', { count: 3 }),
    ]);
  });

  it('names the operation of an issue by the number that the list gives it', async () => {
    await openSet({
      'changeSets.preview': {
        results: [previewRow(T1, { ok: false, issues: [{ path: 'ops.1', code: 'not_found' }] })],
      },
    });
    await previewOf('CRM');
    // The second operation is number 2 in the list above, and `ops.1` for the server.
    expect(document.querySelectorAll('[data-op] > p')[1]?.textContent).toMatch(/^2\. /);
    expect(previewText(T1)).toContain(
      `${tx('wave.issue.not_found')} (${tx('changeSets.ops.place', { number: 2 })})`,
    );
    expect(previewText(T1)).not.toContain('ops.1');
  });

  it('offers no apply for a template without a published version alone', async () => {
    await openSet();
    await previewOf('Fresh');
    expect(text()).toContain(tx('changeSets.one.noneApplicable'));
    expect(applyButtons()).toHaveLength(0);
  });

  it('refuses none and more than 50 templates in the form', async () => {
    const many = Array.from({ length: 51 }, (_, i) =>
      template(`t-${i}`, `N${String(i).padStart(2, '0')}`),
    );
    const { staff } = await visit('/upgrades/change-sets/s1', {
      'templates.list': { templates: many },
    });
    await until(() => expect(text()).toContain('N50 (n50)'));
    await runPreview();
    expect(text()).toContain(tx('changeSets.one.chooseOne'));
    await chooseTemplates(...many.map((x) => x.name));
    await runPreview();
    expect(text()).toContain(tx('changeSets.one.tooMany', { max: 50 }));
    expect(staff.count('changeSets.preview')).toBe(0);
    await click(box('N00'));
    await runPreview();
    await until(() => expect(staff.count('changeSets.preview')).toBe(1));
    expect(
      (staff.inputs('changeSets.preview')[0] as { templateIds: string[] }).templateIds,
    ).toHaveLength(50);
  });

  it('is gone when the choice changes, also while its answer is on the way', async () => {
    const held = gate();
    await openSet({ 'changeSets.preview': after(held, { results: [previewRow(T1)] }) });
    await chooseTemplates('CRM');
    await runPreview();
    await chooseTemplates('Desk');
    await held.open();
    expect(document.querySelector('[data-slot="preview"]')).toBeNull();
    expect(applyButtons()).toHaveLength(0);
    await click(box('Desk'));
    await runPreview();
    await until(() => expect(applyButtons()).toHaveLength(1));
    await click(box('CRM'));
    expect(applyButtons()).toHaveLength(0);
  });
});

describe('applying', () => {
  it('asks with the names and the sentence, and applies to the preview alone', async () => {
    const { staff } = await openSet();
    await previewOf('CRM', 'Fresh', 'Desk');
    await askApply(2);
    expect(dialog().textContent).toContain(tx('changeSets.one.askAbout'));
    expect([...dialog().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'CRM',
      'Desk',
    ]);
    expect(staff.count('changeSets.apply')).toBe(0);
    await confirmApply();
    expect(staff.inputs('changeSets.apply')).toEqual([
      { changeSetId: 's1', templateIds: [T1, T4] },
    ]);
    expect(dialogs()).toBe(0);
    // The button that asked is gone with the preview: the title has the focus.
    expect(document.activeElement).toBe(document.querySelector('[data-slot="page-title"]'));
    await until(() =>
      expect(text()).toContain(tx('changeSets.one.applied', { made: 2, total: 2 })),
    );
  });

  it('is not applied as somebody else, nor while it cannot be read who is signed in', async () => {
    const { staff } = await openSet();
    await previewOf('CRM');
    await askApply(1);
    const me = staff.answers['staff.me'];
    staff.answers['staff.me'] = new TypeError('Failed to fetch');
    await confirmApply();
    await until(() =>
      expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
        tx('pageParts.issue.who_unread'),
      ),
    );
    staff.answers['staff.me'] = me;
    staff.somebodyElse();
    await confirmApply();
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count('changeSets.apply')).toBe(0);
  });

  it('calls once for two clicks on the answer, also while the dialog fades', async () => {
    const spy = fading();
    try {
      const held = gate();
      const { staff } = await openSet({ 'changeSets.apply': after(held, { results: [] }) });
      await previewOf('CRM');
      await askApply(1);
      await twice(button(dialog(), tx('changeSets.one.askConfirm')));
      expect(staff.count('changeSets.apply')).toBe(1);
      await held.open();
      expect(dialog().dataset.state).toBe('closed');
      await confirmApply();
      expect(staff.count('changeSets.apply')).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  const FOUR = [
    { templateId: T1, state: 'applied', version: 4 },
    { templateId: T2, state: 'skipped', code: 'draft_open' },
    {
      templateId: T4,
      state: 'failed',
      code: 'issues',
      issues: [{ path: 'objects.page-1', code: 'missing_ref' }],
    },
    { templateId: 'gone', state: 'skipped', code: 'already_applied' },
  ];

  it('says each of the four results and links the waves of a new version', async () => {
    const { router } = await openSet({ 'changeSets.apply': { results: FOUR } });
    await previewOf('CRM', 'Shop', 'Desk');
    await askApply(3);
    await confirmApply();
    await until(() => expect(resultText(T1)).not.toBe(''));
    expect(resultText(T1)).toContain(tx('changeSets.one.newVersion', { version: 4 }));
    expect(resultText(T2)).toContain(tx('changeSets.one.skippedDraft'));
    expect(resultText(T4)).toContain(
      tx('changeSets.one.failedWith', { why: tx('changeSets.why.issues') }),
    );
    expect(resultText(T4)).toContain(tx('wave.issue.missing_ref'));
    expect(resultText('gone')).toContain(tx('changeSets.one.alreadyApplied'));
    expect(text()).toContain(tx('changeSets.one.applied', { made: 1, total: 4 }));
    const [link, ...others] = startLinks();
    expect(others).toEqual([]);
    expect(link?.textContent).toBe(tx('changeSets.one.startWaves', { version: 4 }));
    expect(link?.getAttribute('href')).toBe(`/upgrades/waves?new=1&template=${T1}&version=4`);
    await click(link as HTMLElement);
    expect(router.state.location.pathname).toBe('/upgrades/waves');
    expect(router.state.location.search).toEqual({ new: 1, template: T1, version: 4 });
  });

  it('offers no link to the waves without upgrades.run', async () => {
    await openSet({ 'changeSets.apply': { results: FOUR } }, ['templates.read', 'templates.write']);
    await previewOf('CRM');
    await askApply(1);
    await confirmApply();
    await until(() => expect(resultText(T1)).not.toBe(''));
    expect(startLinks()).toEqual([]);
  });

  it('says what it does not know when no answer comes, and can be asked again', async () => {
    let fail = true;
    const { staff } = await openSet({
      'changeSets.apply': () => {
        if (fail) throw new Error('offline');
        return { results: [] };
      },
    });
    await previewOf('CRM');
    await askApply(1);
    await confirmApply();
    await until(() => expect(dialog().textContent).toContain(tx('changeSets.one.applyUnknown')));
    // Some may have been applied: the runs are read again.
    expect(staff.count('changeSets.get')).toBe(2);
    fail = false;
    await confirmApply();
    expect(staff.count('changeSets.apply')).toBe(2);
    expect(dialogs()).toBe(0);
  });

  it('says that nothing was published after a refusal', async () => {
    await openSet({ 'changeSets.apply': refusal('FORBIDDEN') });
    await previewOf('CRM');
    await askApply(1);
    await confirmApply();
    await until(() =>
      expect(dialog().textContent).toContain(tx('changeSets.one.refused.FORBIDDEN')),
    );
  });
});

describe('reading one change set', () => {
  const RUNS = [
    {
      templateId: T1,
      state: 'applied',
      version: 4,
      code: null,
      issues: [],
      appliedBy: 'staff-9',
      appliedAt: '2026-12-23T11:00:00.000Z',
    },
  ];

  it('lets support read and preview everything and offers no button that writes', async () => {
    const { staff } = await openSet({ 'changeSets.get': detailOf({ runs: RUNS }) }, SUPPORT);
    expect(text()).toContain(
      tx('changeSets.readOnly', { permission: tx('permissions.templates.write.label') }),
    );
    expect(document.querySelectorAll('[data-op]')).toHaveLength(2);
    const run = document.querySelector(`[data-run="${T1}"]`)?.textContent;
    expect(run).toContain(tx('changeSets.one.newVersion', { version: 4 }));
    expect(run).toContain(tx('changeSets.one.appliedBy', { who: tx('alerts.who.colleague') }));
    await previewOf('CRM');
    expect(applyButtons()).toHaveLength(0);
    expect(startLinks()).toEqual([]);
    expect(staff.count('changeSets.apply')).toBe(0);
    await page?.unmount();
    await visit('/upgrades/change-sets?new=1', {}, SUPPORT);
    await until(() => expect(text()).toContain(tx('changeSets.emptyText')));
    expect(buttonsIn(document.body, tx('changeSets.new'))).toHaveLength(0);
    expect(dialogs()).toBe(0);
    expect(text()).toContain(
      tx('changeSets.readOnly', { permission: tx('permissions.templates.write.label') }),
    );
  });

  it('keeps the link of a version that an earlier run published', async () => {
    await openSet({ 'changeSets.get': detailOf({ runs: RUNS }) });
    expect(startLinks().map((a) => a.getAttribute('href'))).toEqual([
      `/upgrades/waves?new=1&template=${T1}&version=4`,
    ]);
  });

  it('keeps it also after a second apply that was skipped as already applied', async () => {
    await openSet({
      'changeSets.get': detailOf({ runs: RUNS }),
      'changeSets.apply': {
        results: [{ templateId: T1, state: 'skipped', code: 'already_applied' }],
      },
    });
    await previewOf('CRM');
    await askApply(1);
    await confirmApply();
    await until(() => expect(resultText(T1)).toContain(tx('changeSets.one.alreadyApplied')));
    expect(document.querySelector(`[data-run="${T1}"]`)?.textContent).toContain(
      tx('changeSets.one.newVersion', { version: 4 }),
    );
    expect(startLinks()).toHaveLength(1);
  });

  it('says that what it shows may be old when it cannot be read again', async () => {
    let reads = 0;
    await openSet({
      'changeSets.get': () => {
        reads += 1;
        if (reads > 1) throw refusal('ERROR');
        return detailOf();
      },
    });
    expect(text()).not.toContain(tx('changeSets.one.stale'));
    await previewOf('CRM');
    await askApply(1);
    await confirmApply();
    await until(() => expect(text()).toContain(tx('changeSets.one.stale')));
    // Said once: the shared part does not say it beside it.
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    expect(resultText(T1)).toContain(tx('changeSets.one.newVersion', { version: 4 }));
  });

  it('has its loading, not-found and error states', async () => {
    const held = gate();
    await visit('/upgrades/change-sets/s1', {
      'changeSets.get': after(held, () => {
        throw refusal('NOT_FOUND');
      }),
    });
    await until(() => expect(text()).toContain(tx('changeSets.one.loading')));
    await held.open();
    await until(() => expect(text()).toContain(tx('changeSets.one.notFound')));
    await page?.unmount();
    let fail = true;
    await visit('/upgrades/change-sets/s1', {
      'changeSets.get': () => {
        if (fail) throw refusal('ERROR');
        return detailOf();
      },
    });
    await until(() => expect(text()).toContain(tx('changeSets.one.failed')));
    fail = false;
    await click(button(document.body, tx('pageParts.retry')));
    await until(() => expect(text()).toContain(tx('changeSets.one.templates')));
  });
});

// ---------- the real client ----------

describe('on the real client', () => {
  it('sends the new change set and says that it was made', async () => {
    fake.real = true;
    const seen = await renderStaffOverFetch('/upgrades/change-sets?new=1', answersOf(), OWNER);
    page = seen;
    await until(() => expect(dialogs()).toBe(1));
    await type(input('changeSets.form.name'), 'Rename the app');
    await paste([UPDATE, REMOVE]);
    await save();
    await until(() =>
      expect(text()).toContain(tx('changeSets.one.made', { name: 'Rename the app' })),
    );
    expect(seen.sent('changeSets/create')).toEqual([
      {
        method: 'POST',
        path: 'changeSets/create',
        input: { name: 'Rename the app', ops: [UPDATE, REMOVE] },
      },
    ]);
  });

  it('sends the preview and the apply, and says what they did', async () => {
    fake.real = true;
    const seen = await renderStaffOverFetch('/upgrades/change-sets/s1', answersOf(), OWNER);
    page = seen;
    await until(() => expect(text()).toContain('CRM (crm)'));
    await previewOf('CRM');
    expect(seen.sent('changeSets/preview')).toEqual([
      {
        method: 'POST',
        path: 'changeSets/preview',
        input: { changeSetId: 's1', templateIds: [T1] },
      },
    ]);
    await askApply(1);
    expect(seen.sent('changeSets/apply')).toEqual([]);
    await confirmApply();
    await until(() =>
      expect(text()).toContain(tx('changeSets.one.applied', { made: 1, total: 1 })),
    );
    expect(seen.sent('changeSets/apply')).toEqual([
      { method: 'POST', path: 'changeSets/apply', input: { changeSetId: 's1', templateIds: [T1] } },
    ]);
  });
});
