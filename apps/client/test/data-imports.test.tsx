// The page "Bring in data" (`/settings/data-imports`, TIMPSCS04) against a server held in memory: who
// may open it, each state, the list and what is done from it, a new import with its options, each
// address, the frame with its steps, what locks it, and a late answer after somebody else signed in.
// The router, the query client and the English catalog are the real ones.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessProblems } from './access-problems';
import {
  button,
  COMPANY,
  click,
  conflict,
  dataCalls,
  dialog,
  en,
  failure,
  fake,
  findButton,
  hold,
  host,
  idOf,
  invalid,
  made,
  meOf,
  modules,
  mount,
  nameField,
  PATH,
  pageState,
  projectOf,
  reset,
  runOf,
  said,
  search,
  select,
  settle,
  stepOf,
  tableOf,
  text,
  type,
  unmount,
  words,
} from './data-imports-fakes';

vi.mock('@orpc/client', async () => (await import('./data-imports-fakes')).orpc);

const phone = { matches: false };
beforeEach(() => {
  reset();
  phone.matches = false;
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: query.includes('max-width') && phone.matches,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
});
afterEach(async () => {
  expect(accessProblems(document)).toEqual([]);
  await unmount();
  vi.restoreAllMocks();
});

const at = (n: number, more = '') => `?project=${idOf(n)}${more}`;
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-import]')];
const cellsOf = (row: Element | undefined) => [...(row?.children ?? [])].map((c) => c.textContent);
const isNotFound = () => text().includes(en.shell.notFoundTitle);
const body = () => host.querySelector('[data-body]')?.textContent ?? null;
const goOn = () => host.querySelector<HTMLButtonElement>('[data-slot="go-on"]');
const lock = () => host.querySelector('[data-slot="import-lock"]');
const isOff = (b: Element | null | undefined) => b?.getAttribute('aria-disabled') === 'true';
const links = () => [...host.querySelectorAll<HTMLAnchorElement>('[data-slot="step-link"]')];
const start = async () => click(button(words.start));
const submit = async () => click(button(words.new.do, dialog()));

describe('who may open it', () => {
  it('is not found without the feature, and nothing is asked', async () => {
    fake.me = meOf('u1', { features: ['core'], grants: { customize: true } });
    for (const where of ['', at(1)]) {
      const { page, queryClient } = await mount(where);
      expect(isNotFound()).toBe(true);
      await act(async () => page.loadData(fake.me as never, queryClient));
      expect(dataCalls()).toEqual([]);
    }
  });

  it('opens for a member without any right', async () => {
    fake.me = meOf('u1', { grants: {} });
    await mount();
    expect(pageState()).toBe('empty');
  });

  it('has read the list, or the import of the address, before it is drawn', async () => {
    fake.projects = [projectOf(1)];
    const { page, queryClient } = await modules();
    queryClient.clear();
    window.history.replaceState(null, '', PATH);
    await page.loadData(fake.me as never, queryClient);
    expect(dataCalls()).toEqual(['intake.projects.list']);
    await mount('', { keep: true });
    expect(rows()).toHaveLength(1);
    expect(dataCalls()).toEqual(['intake.projects.list']);

    await unmount();
    fake.calls = [];
    window.history.replaceState(null, '', PATH + at(1));
    await page.loadData(fake.me as never, queryClient);
    await mount(at(1), { keep: true });
    expect(host.querySelector('h1')?.textContent).toBe('Import 1');
    expect(dataCalls().sort()).toEqual(['intake.plan.get', 'intake.projects.get']);
    // Another step of it: the loader leaves what the frame holds alone.
    await act(async () => page.loadData(fake.me as never, queryClient));
    expect(dataCalls()).toHaveLength(2);
  });
});

describe('the list', () => {
  it('shows that it loads, then a sentence and the button when there is none', async () => {
    const release = hold('intake.projects.list');
    await mount();
    expect(pageState()).toBe('loading');
    release();
    await settle();
    expect(pageState()).toBe('empty');
    expect(text()).toContain(words.empty);
    expect(button(words.start)).toBeTruthy();
  });

  it('says that it failed, without the words of the server, and tries again', async () => {
    fake.projects = [projectOf(1)];
    fake.refusals['intake.projects.list'] = failure('INTERNAL_SERVER_ERROR');
    await mount();
    expect(pageState()).toBe('error');
    expect(text()).toContain(words.loadFailed);
    expect(text()).not.toContain('words of the server');
    await click(button(en.common.tryAgain));
    expect(rows()).toHaveLength(1);
  });

  it('has name, state, what was last done and the day, in the order of the server', async () => {
    fake.projects = [
      projectOf(3, { runs: [runOf(31, { state: 'running' }), runOf(30, { kind: 'load' })] }),
      projectOf(1, { runs: [runOf(10, { kind: 'propose', state: 'failed' })] }),
      projectOf(2, { state: 'closed', touchedAt: '2026-11-02T10:00:00.000Z' }),
    ];
    await mount();
    expect(rows().map((r) => cellsOf(r).slice(0, 4))).toEqual([
      ['Import 3', 'Open', 'Reading the files: at work', 'Dec 20, 2026'],
      ['Import 1', 'Open', 'Matching: not finished', 'Dec 20, 2026'],
      ['Import 2', 'Closed', 'Nothing yet', 'Nov 2, 2026'],
    ]);
    const [, , closed] = rows();
    expect([...(closed?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      words.rename,
      words.remove,
    ]);
    expect(closed?.querySelector('a')?.getAttribute('href')).toBe(PATH + at(2));
  });

  it('draws a name as text: no markup, no link, no text of ours by its braces', async () => {
    const name = '<img src=x onerror=alert(1)> {{name}} $t(common:save) https://x.test';
    fake.projects = [projectOf(1, { name })];
    await mount();
    expect(rows()[0]?.querySelector('a')?.textContent).toBe(name);
    expect(host.querySelector('img')).toBeNull();
    await click(button(`${words.close}: ${name}`));
    expect(dialog()?.querySelector('h2')?.textContent).toBe(`Close ${name}?`);
    await click(button(en.common.cancel));
    await mount(at(1));
    expect(host.querySelector('h1')?.textContent).toBe(name);
    expect(document.querySelector('img')).toBeNull();
    expect(window.location.search).not.toContain('img');
  });

  it('shows 25 and then more, and says when more could not be read', async () => {
    fake.projects = Array.from({ length: 30 }, (_, i) => projectOf(i + 1));
    await mount();
    expect(rows()).toHaveLength(25);
    fake.refusals['intake.projects.list'] = failure('INTERNAL_SERVER_ERROR');
    await click(button(words.more));
    expect(text()).toContain(words.moreFailed);
    expect(rows()).toHaveLength(25);
    await click(button(words.more));
    expect(rows()).toHaveLength(30);
    expect(text()).not.toContain(words.moreFailed);
    expect(findButton(words.more)).toBeUndefined();
    expect(made('intake.projects.list')).toEqual([{}, { cursor: '25' }, { cursor: '25' }]);
  });

  it('is cards on a phone, with the same words and buttons', async () => {
    phone.matches = true;
    fake.projects = [projectOf(1, { runs: [runOf(10)] })];
    await mount();
    expect(host.querySelector('table')).toBeNull();
    const [card] = rows();
    expect(card?.tagName).toBe('LI');
    for (const part of ['Import 1', 'Open', 'Reading the files: done', 'Dec 20, 2026']) {
      expect(card?.textContent).toContain(part);
    }
    expect(card?.querySelectorAll('button')).toHaveLength(3);
  });
});

describe('rename, close and delete', () => {
  beforeEach(() => {
    fake.projects = [projectOf(1), projectOf(2)];
  });
  const press = (action: 'rename' | 'close' | 'remove', n = 1) =>
    click(button(`${words[action]}: Import ${n}`));

  it('renames, and refuses a name that is none before the server is asked', async () => {
    await mount();
    await press('rename');
    expect(nameField()?.value).toBe('Import 1');
    for (const wrong of ['  ', 'x'.repeat(101)]) {
      await type(nameField(), wrong);
      await click(button(words.ask.rename.do, dialog()));
      expect(dialog()?.textContent).toContain(words.nameInvalid);
    }
    expect(made('intake.projects.update')).toEqual([]);
    await type(nameField(), ' Customers 2025 ');
    await click(button(words.ask.rename.do, dialog()));
    expect(made('intake.projects.update')).toEqual([
      { projectId: idOf(1), name: 'Customers 2025' },
    ]);
    expect(dialog()).toBeNull();
    expect(rows()[0]?.textContent).toContain('Customers 2025');
    const notice = said(words.done.rename, { name: 'Customers 2025' });
    expect(document.activeElement?.textContent).toBe(notice);
  });

  it('closes only after its question, which says that closing is final', async () => {
    await mount();
    await press('close');
    expect(dialog()?.textContent).toContain('Close Import 1?');
    expect(dialog()?.textContent).toContain(words.ask.close.text);
    expect(words.ask.close.text).toMatch(/final.*read.*cannot be changed or opened again/);
    await click(button(en.common.cancel, dialog()));
    expect(made('intake.projects.update')).toEqual([]);
    expect(document.activeElement).toBe(button(`${words.close}: Import 1`));

    await press('close');
    expect(made('intake.projects.update')).toEqual([]);
    await click(button(words.ask.close.do, dialog()));
    expect(made('intake.projects.update')).toEqual([{ projectId: idOf(1), state: 'closed' }]);
    expect(rows()[0]?.textContent).toContain('Closed');
    expect(findButton(`${words.close}: Import 1`)).toBeUndefined();
  });

  it('deletes only after its question: the records stay, taking back is gone', async () => {
    await mount();
    await press('remove');
    expect(dialog()?.textContent).toContain(words.ask.remove.text);
    expect(words.ask.remove.text).toMatch(/records .* stay.*no longer be taken back/);
    expect(made('intake.projects.remove')).toEqual([]);
    await click(button(words.ask.remove.do, dialog()));
    expect(made('intake.projects.remove')).toEqual([{ projectId: idOf(1) }]);
    expect(rows().map((r) => r.getAttribute('data-import'))).toEqual([idOf(2)]);
    expect(document.activeElement?.textContent).toBe(said(words.done.remove, { name: 'Import 1' }));
  });

  it('says to cancel first while something is at work, and leads there', async () => {
    fake.projects = [projectOf(1, { runs: [runOf(10, { state: 'paused' })] })];
    await mount();
    for (const action of ['close', 'remove'] as const) {
      await press(action);
      const what = words.kind.collect;
      expect(dialog()?.textContent).toContain(said(words.ask.atWork[action], { what }));
      expect(findButton(words.ask[action].do, dialog())).toBeUndefined();
      expect(dialog()?.querySelector('a')?.getAttribute('href')).toBe(PATH + at(1));
      await click(button(en.common.cancel, dialog()));
    }
    // A new name disturbs nothing.
    await press('rename');
    expect(nameField()).not.toBeNull();
    expect(made('intake.projects.update')).toEqual([]);
  });

  it('says the same when the server knows of a start the list does not', async () => {
    await mount();
    for (const action of ['close', 'remove'] as const) {
      fake.projects[0]?.runs.splice(0, 1, runOf(10, { state: 'running' }));
      await press(action, 1);
      const send = findButton(words.ask[action].do, dialog());
      if (send) await click(send);
      const told = dialog()?.textContent ?? '';
      expect(
        told.includes(words.code.run_active) ||
          told.includes(said(words.ask.atWork[action], { what: words.kind.collect })),
      ).toBe(true);
      expect(told).toMatch(/cancel it/i);
      expect(told).not.toContain('words of the server');
      expect(fake.projects[0]?.state).toBe('open');
      await click(button(en.common.cancel, dialog()));
    }
  });
});

describe('a new import', () => {
  const zoneOfBrowser = Intl.DateTimeFormat().resolvedOptions().timeZone;

  it('without a company: no currency, the browser’s time zone said, no country', async () => {
    await mount();
    await start();
    expect(select('defaultCurrency')?.value).toBe('');
    expect(select('defaultCountry')?.value).toBe('');
    expect(select('zone')?.value).toBe(zoneOfBrowser);
    expect(dialog()?.textContent).toContain(words.settings.fromBrowser);
    await type(nameField(), 'Old system');
    await submit();
    expect(made('intake.projects.create')).toEqual([
      { name: 'Old system', options: { zone: zoneOfBrowser } },
    ]);
    // Its first step is open, at an address with ids only.
    expect(search()).toEqual({ project: fake.projects[0]?.id, step: 'files' });
    expect(host.querySelector('h1')?.textContent).toBe('Old system');
    expect(dialog()).toBeNull();
  });

  it('with a company: its currency and time zone, still no country; each can be changed', async () => {
    fake.money = COMPANY;
    await mount();
    await start();
    expect(select('defaultCurrency')?.value).toBe('SEK');
    expect(select('zone')?.value).toBe('Asia/Tokyo');
    expect(select('defaultCountry')?.value).toBe('');
    expect(dialog()?.textContent).toContain(words.settings.fromCompany);
    await type(nameField(), 'Old system');
    await type(select('defaultCountry'), 'NO');
    await type(select('defaultCurrency'), 'NOK');
    // One the person chose is not said to be the company's.
    await type(select('zone'), 'Europe/Oslo');
    expect(dialog()?.textContent).not.toContain(words.settings.fromCompany);
    await type(select('zone'), 'Asia/Tokyo');
    expect(dialog()?.textContent).toContain(words.settings.fromCompany);
    await submit();
    expect(made('intake.projects.create')).toEqual([
      {
        name: 'Old system',
        options: { defaultCurrency: 'NOK', defaultCountry: 'NO', zone: 'Asia/Tokyo' },
      },
    ]);
  });

  it('asks for a name of 1 to 100 characters, and says a refusal in our words', async () => {
    await mount();
    await start();
    await submit();
    expect(dialog()?.textContent).toContain(words.nameInvalid);
    expect(made('intake.projects.create')).toEqual([]);
    await type(nameField(), 'x'.repeat(100));
    fake.refusals['intake.projects.create'] = invalid('invalid', 'options.zone');
    await submit();
    expect(dialog()?.textContent).toContain(words.code.invalid);
    expect(dialog()?.textContent).not.toContain('words of the server');
    expect(nameField()?.value).toBe('x'.repeat(100));
    await submit();
    expect(made('intake.projects.create')).toHaveLength(2);
    expect(search().step).toBe('files');
  });

  it('does not call the person back who has left before the answer came', async () => {
    fake.projects = [projectOf(1)];
    const { router } = await mount();
    await start();
    await type(nameField(), 'Slow one');
    const release = hold('intake.projects.create');
    await submit();
    await act(async () => router.navigate({ to: PATH, search: { project: idOf(1) } } as never));
    await settle();
    release();
    await settle();
    expect(fake.projects).toHaveLength(2);
    expect(search()).toEqual({ project: idOf(1) });
    expect(host.querySelector('h1')?.textContent).toBe('Import 1');
  });

  it('asks before something typed is lost', async () => {
    await mount();
    await start();
    await type(nameField(), 'Half');
    await click(button(en.common.cancel, dialog()));
    expect(text()).toContain(en.common.leave.title);
    await click(button(en.common.leave.leave));
    expect(dialog()).toBeNull();
    expect(made('intake.projects.create')).toEqual([]);
  });

  it('when the workspace is full, offers the own open ones of every page to close', async () => {
    // 104 imports: the open ones are the first and one of the second page of a hundred.
    fake.projects = Array.from({ length: 104 }, (_, i) =>
      projectOf(i + 1, { state: i === 0 || i === 102 ? 'open' : 'closed' }),
    );
    fake.refusals['intake.projects.create'] = invalid('too_many_projects', 'projects');
    await mount();
    await start();
    await type(nameField(), 'One more');
    await submit();
    expect(dialog()?.textContent).toContain(words.code.too_many_projects);
    expect(words.code.too_many_projects).toMatch(/workspace.*open imports.*colleagues/);
    expect(made('intake.projects.list').slice(1)).toEqual([
      { limit: 100 },
      { limit: 100, cursor: '100' },
    ]);
    const open = () =>
      [...document.querySelectorAll('[data-slot="open-imports"] li span')].map(
        (s) => s.textContent,
      );
    expect(open()).toEqual(['Import 1', 'Import 103']);
    expect(document.activeElement).toBe(document.querySelector('[data-slot="open-imports"]'));

    await click(button(`${words.close}: Import 103`));
    expect(dialog()?.textContent).toContain(words.ask.close.text);
    expect(made('intake.projects.update')).toEqual([]);
    await click(button(words.ask.close.do, dialog()));
    expect(made('intake.projects.update')).toEqual([{ projectId: idOf(103), state: 'closed' }]);
    expect(open()).toEqual(['Import 1']);
    // What was typed is still there, and there is room now.
    expect(nameField()?.value).toBe('One more');
    await submit();
    expect(search().step).toBe('files');
  });

  it('says so when every open import is a colleague’s, and when they could not be read', async () => {
    fake.refusals['intake.projects.create'] = invalid('too_many_projects', 'projects');
    await mount();
    await start();
    await type(nameField(), 'One more');
    fake.refusals['intake.projects.list'] = failure('INTERNAL_SERVER_ERROR');
    await submit();
    expect(dialog()?.textContent).toContain(words.tooMany.failed);
    await click(button(en.common.tryAgain, dialog()));
    expect(dialog()?.textContent).toContain(words.tooMany.none);
  });
});

describe('the address', () => {
  it('leaves out each part that is not of its form', async () => {
    const { readAddress } = await modules();
    const id = idOf(1);
    expect(readAddress({ project: id, step: 'match', run: idOf(2), table: 3 })).toEqual({
      project: id,
      step: 'match',
      run: idOf(2),
      table: 3,
    });
    expect(readAddress({ project: id.toUpperCase(), table: '12' })).toEqual({
      project: id,
      table: 12,
    });
    for (const wrong of ['x', '', 7, null, undefined, {}, [id], `${id}0`]) {
      expect(readAddress({ project: wrong, run: wrong }), String(wrong)).toEqual({});
    }
    for (const step of ['', 'Files', '../x', 3, ['files'], 'a'.repeat(41)]) {
      expect(readAddress({ step }), String(step)).toEqual({});
    }
    for (const table of [0, -1, 1.5, 'x', '01', 1e20, null, true, [1]]) {
      expect(readAddress(Array.isArray(table) ? { table: ['x'] } : { table })).toEqual({});
    }
    for (const none of [undefined, null, 'x', 4]) expect(readAddress(none)).toEqual({});
  });

  it('opens an import from the list, and the list again', async () => {
    fake.projects = [projectOf(1), projectOf(2)];
    await mount();
    await click(rows()[1]?.querySelector('a') as HTMLElement);
    expect(search()).toEqual({ project: idOf(2) });
    expect(host.querySelector('h1')?.textContent).toBe('Import 2');
    await click(
      [...host.querySelectorAll('a')].find(
        (a) => a.textContent === words.frame.back,
      ) as HTMLElement,
    );
    expect(search()).toEqual({});
    expect(rows()).toHaveLength(2);
  });

  it('says that an import loads, that it failed, and tries again', async () => {
    fake.projects = [projectOf(1)];
    const release = hold('intake.plan.get');
    fake.refusals['intake.plan.get'] = failure('INTERNAL_SERVER_ERROR');
    await mount(at(1));
    expect(pageState()).toBe('loading');
    release();
    await settle();
    expect(pageState()).toBe('error');
    expect(text()).toContain(words.frame.loadFailed);
    await click(button(en.common.tryAgain));
    expect(pageState()).toBe('ready');
    // Only what had failed was read again.
    expect(dataCalls().sort()).toEqual([
      'intake.plan.get',
      'intake.plan.get',
      'intake.projects.get',
    ]);
  });

  it('is not found for an import that is not there or another’s', async () => {
    await mount(at(7));
    expect(isNotFound()).toBe(true);
    expect(text()).not.toContain(words.frame.loadFailed);
    expect(findButton(en.common.tryAgain)).toBeUndefined();
  });

  const chain = () => {
    const files = stepOf('files');
    const match = stepOf('match', { isReady: false });
    const preview = stepOf('preview', { runKinds: ['preview'] });
    return { files, match, preview, steps: [files.step, match.step, preview.step] };
  };
  const stands = () => links().find((l) => l.getAttribute('aria-current'))?.textContent;

  it('opens the step it names, and stays there when it is read anew', async () => {
    fake.projects = [projectOf(1)];
    const { steps } = chain();
    for (let visit = 0; visit < 2; visit++) {
      await mount(at(1, '&step=match&table=2'), { steps });
      expect(body()).toBe('body of match, free');
      expect(search()).toEqual({ project: idOf(1), step: 'match', table: '2' });
    }
  });

  it('hands the table on by its place', async () => {
    fake.projects = [projectOf(1)];
    const { steps, match } = chain();
    await mount(at(1, '&step=match&table=2'), { steps });
    expect(match.last()).toMatchObject({ projectId: idOf(1), table: 2, locked: null });
    expect(match.last()).not.toHaveProperty('run');
  });

  it.each([
    ['no table is ready', [tableOf('staging')], [], '', 'files'],
    ['a table is ready', [tableOf()], [runOf(9)], '', 'match'],
    ['the step is none of the list', [tableOf()], [], '&step=report', 'match'],
    [
      'the newest run of a kind a step has is a check',
      [tableOf()],
      [runOf(9, { kind: 'propose' }), runOf(8, { kind: 'preview' })],
      '',
      'preview',
    ],
  ])('without a step opens where the import stands: %s', async (_n, objects, runs, more, step) => {
    fake.projects = [projectOf(1, { objects, runs })];
    await mount(at(1, more), { steps: chain().steps });
    expect(body()).toBe(`body of ${step}, free`);
  });

  it('opens a run at the step of its kind, and gives it the run', async () => {
    fake.projects = [projectOf(1, { runs: [runOf(9), runOf(8, { kind: 'preview' })] })];
    const { steps, preview } = chain();
    await mount(at(1, `&run=${idOf(8)}`), { steps });
    expect(body()).toBe('body of preview, free');
    expect(preview.last().run).toBe(idOf(8));
    expect(stands()).toContain(words.step.preview);
  });

  it('opens a run without such a step in the list of what was done', async () => {
    const failed = runOf(8, { kind: 'propose', state: 'failed', errorCode: 'too_wide' });
    fake.projects = [projectOf(1, { runs: [runOf(9), failed] })];
    const { steps, files } = chain();
    await mount(at(1, `&run=${idOf(8)}`), { steps });
    const opened = host.querySelector('[data-run][aria-current="true"]');
    expect(opened?.getAttribute('data-run')).toBe(idOf(8));
    expect(cellsOf(opened as Element).slice(0, 2)).toEqual(['Matching', 'not finished']);
    expect(opened?.textContent).toContain(`${words.code.too_wide} ${words.next.split}`);
    expect(document.activeElement).toBe(opened);
    expect(files.last()).not.toHaveProperty('run');
    expect(made('intake.runs.get')).toEqual([]);
  });

  it('asks for a run that is older than the newest 50 before it says anything', async () => {
    fake.projects = [projectOf(1, { runs: [runOf(9)] })];
    fake.olderRuns[idOf(1)] = [runOf(5, { kind: 'preview' }), runOf(4, { kind: 'load' })];
    const { steps, preview } = chain();
    const release = hold('intake.runs.get');
    await mount(at(1, `&run=${idOf(5)}`), { steps });
    expect(pageState()).toBe('loading');
    expect(isNotFound()).toBe(false);
    release();
    await settle();
    expect(made('intake.runs.get')).toEqual([{ projectId: idOf(1), runId: idOf(5) }]);
    expect(preview.last().run).toBe(idOf(5));

    await mount(at(1, `&run=${idOf(4)}`), { steps });
    const shown = [...host.querySelectorAll('[data-run]')].map((r) => r.getAttribute('data-run'));
    expect(shown).toEqual([idOf(9), idOf(4)]);
  });

  it('is not found for a run that is not there or of another import', async () => {
    fake.projects = [projectOf(1), projectOf(2, { runs: [runOf(9)] })];
    for (const run of [idOf(9), idOf(77)]) {
      await mount(at(1, `&run=${run}`), { steps: chain().steps });
      expect(isNotFound()).toBe(true);
    }
    fake.refusals['intake.runs.get'] = failure('INTERNAL_SERVER_ERROR');
    fake.olderRuns[idOf(1)] = [runOf(77)];
    await mount(at(1, `&run=${idOf(77)}`), { steps: chain().steps });
    expect(pageState()).toBe('error');
    await click(button(en.common.tryAgain));
    expect(pageState()).toBe('ready');
  });
});

describe('the frame', () => {
  const three = (over: { isReady?: boolean } = {}) => {
    const files = stepOf('files', over);
    const match = stepOf('match');
    const preview = stepOf('preview', { isReady: false });
    return { files, match, preview, steps: [files.step, match.step, preview.step] };
  };
  beforeEach(() => {
    fake.projects = [projectOf(1)];
  });

  it('shows its name, its state and no step, as long as there is none', async () => {
    await mount(at(1));
    expect(host.querySelector('h1')?.textContent).toBe('Import 1');
    expect(host.querySelector('[data-slot="badge"]')?.textContent).toBe('Open');
    expect(links()).toEqual([]);
    expect(goOn()).toBeNull();
    expect(text()).toContain(words.history.empty);
  });

  it('draws the steps as links, the open one as step, the done ones said', async () => {
    const { steps } = three();
    await mount(at(1, '&step=match'), { steps });
    expect(links().map((l) => l.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(links().map((l) => l.getAttribute('data-state'))).toEqual(['done', 'current', 'open']);
    expect(links()[0]?.textContent).toContain(words.frame.stepDone);
    expect(links()[0]?.getAttribute('href')).toBe(PATH + at(1, '&step=files'));
    await click(links()[0] as HTMLElement);
    expect(body()).toBe('body of files, free');
    expect(links().map((l) => l.getAttribute('aria-current'))).toEqual(['step', null, null]);
  });

  it('has one button to the next step, which takes the focus along; none at the last', async () => {
    const { steps } = three();
    await mount(at(1, '&step=files'), { steps });
    expect(goOn()?.textContent).toBe('Go on: Match');
    await click(goOn() as HTMLElement);
    expect(search()).toEqual({ project: idOf(1), step: 'match' });
    expect((document.activeElement as HTMLElement).dataset.step).toBe('match');
    await click(goOn() as HTMLElement);
    expect(body()).toBe('body of preview, free');
    expect(goOn()).toBeNull();
  });

  it('keeps that button off, with the reason, until the step is done', async () => {
    const { steps } = three({ isReady: false });
    await mount(at(1, '&step=files'), { steps });
    expect(isOff(goOn())).toBe(true);
    expect(
      document.getElementById(goOn()?.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe(words.frame.notReady);
    await click(goOn() as HTMLElement);
    expect(search().step).toBe('files');
  });

  it('waits for a step that saves, by a function that stays the same', async () => {
    const { steps, files, match } = three();
    await mount(at(1, '&step=files'), { steps });
    const wait = files.last().onWaiting as (waiting: boolean) => void;
    await act(async () => wait(true));
    expect(goOn()?.textContent).toBe(en.common.saving);
    expect(isOff(goOn())).toBe(true);
    await click(goOn() as HTMLElement);
    expect(search().step).toBe('files');
    expect(files.last().onWaiting).toBe(wait);
    await act(async () => wait(false));
    expect(goOn()?.textContent).toBe('Go on: Match');
    expect(isOff(goOn())).toBe(false);

    // Another step gives it back, and hears nothing late of the one before.
    await act(async () => wait(true));
    await click(links()[1] as HTMLElement);
    expect(body()).toBe('body of match, free');
    expect(isOff(goOn())).toBe(false);
    await act(async () => wait(true));
    expect(goOn()?.textContent).toBe('Go on: Check');
    await click(links()[0] as HTMLElement);
    expect(isOff(goOn())).toBe(false);
    expect(files.given.every((g) => typeof g.onWaiting === 'function')).toBe(true);
    expect(match.last().onWaiting).not.toBe(wait);
  });

  it('says when a step could not be loaded, and tries again', async () => {
    let tries = 0;
    const good = stepOf('files');
    const step = {
      ...good.step,
      load: async () => {
        tries += 1;
        if (tries === 1) throw new Error('gone');
        return good.step.load();
      },
    };
    await mount(at(1), { steps: [step] });
    expect(text()).toContain(words.frame.stepFailed);
    expect(host.querySelector('h1')?.textContent).toBe('Import 1');
    await click(button(en.common.tryAgain));
    expect(body()).toBe('body of files, free');
  });

  it('is cards on a phone, too', async () => {
    phone.matches = true;
    fake.projects = [projectOf(1, { runs: [runOf(9)] })];
    await mount(at(1), { steps: three().steps });
    expect(host.querySelector('table')).toBeNull();
    expect(host.querySelector('li[data-run]')?.textContent).toContain('Reading the files: done');
  });
});

describe('the options of an import', () => {
  const change = () => findButton(words.settings.change);
  const shown = () =>
    [...host.querySelectorAll('[data-slot="import-options"] dd')].map((d) => d.textContent);

  it('are shown and can be changed later, with what that means', async () => {
    fake.projects = [projectOf(1)];
    await mount(at(1));
    expect(shown()).toEqual(['Not chosen', 'Not chosen', 'Europe/Stockholm']);
    await click(change() as HTMLElement);
    expect(dialog()?.textContent).toContain(words.settings.keep);
    expect(words.settings.keep).toBe(
      'Columns that already have their own country, currency or time zone keep it. Everywhere else the new choice counts from now on.',
    );
    await type(select('defaultCountry'), 'SE');
    await type(select('defaultCurrency'), 'EUR');
    await click(button(en.common.save, dialog()));
    // Only what was changed is sent, and the answer is what is shown.
    expect(made('intake.projects.update')).toEqual([
      { projectId: idOf(1), options: { defaultCurrency: 'EUR', defaultCountry: 'SE' } },
    ]);
    expect(shown()).toEqual(['Euro (EUR)', 'Sweden', 'Europe/Stockholm']);
    expect(text()).toContain(words.settings.saved);
    expect(made('intake.projects.get')).toHaveLength(1);
    // The server cannot take a value away again, so nothing here offers it.
    await click(change() as HTMLElement);
    expect([...(select('defaultCountry')?.options ?? [])].some((o) => o.value === '')).toBe(false);
  });

  it('say a refusal in our words and keep what was chosen', async () => {
    fake.projects = [projectOf(1)];
    await mount(at(1));
    await click(change() as HTMLElement);
    await type(select('defaultCountry'), 'SE');
    fake.refusals['intake.projects.update'] = conflict('project_removing');
    await click(button(en.common.save, dialog()));
    expect(dialog()?.textContent).toContain(words.code.project_removing);
    expect(select('defaultCountry')?.value).toBe('SE');
    // Nobody is signed in any more: the app says that, and the drawer nothing of its own.
    fake.refusals['intake.projects.update'] = failure('UNAUTHENTICATED');
    await click(button(en.common.save, dialog()));
    expect(made('intake.projects.update')).toHaveLength(2);
    expect(dialog()?.textContent).not.toContain(words.error.general);
  });
});

describe('what locks an import', () => {
  const only = () => stepOf('files');
  const open = async (over: Record<string, unknown>) => {
    fake.projects = [projectOf(1, over)];
    const files = only();
    await mount(at(1), { steps: [files.step, stepOf('match').step] });
    return files;
  };

  it.each([
    ['a reading at work', { runs: [runOf(9, { state: 'running' })] }, 'run_active'],
    ['one that waits', { runs: [runOf(9, { state: 'queued' })] }, 'run_active'],
    ['a paused one', { runs: [runOf(9, { state: 'paused' })] }, 'run_active'],
    ['any other kind', { runs: [runOf(9, { kind: 'extract', state: 'running' })] }, 'run_active'],
    ['a closed import', { state: 'closed' }, 'project_closed'],
    ['one that is deleted', { state: 'removing' }, 'project_removing'],
  ])('%s: the step is told, the options are not changed', async (_name, over, locked) => {
    const files = await open(over);
    expect(files.last().locked).toBe(locked);
    expect(body()).toBe(`body of files, ${locked}`);
    expect(findButton(words.settings.change)).toBeUndefined();
    expect(lock()?.textContent).toBeTruthy();
  });

  it('nothing at work: free, and no sentence', async () => {
    const files = await open({ runs: [runOf(9)] });
    expect(files.last().locked).toBeNull();
    expect(lock()).toBeNull();
    expect(findButton(words.settings.change)).toBeTruthy();
  });

  it('names what is at work and offers to cancel it, or to go on with a paused reading', async () => {
    const what = words.kind.collect;
    await open({ runs: [runOf(9, { state: 'running' })] });
    expect(lock()?.textContent).toContain(said(words.locked.run_active.running, { what }));
    expect([...(lock()?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      words.frame.cancel,
    ]);
    await open({ runs: [runOf(9, { state: 'paused' })] });
    expect(lock()?.textContent).toContain(said(words.locked.run_active.paused, { what }));
    expect([...(lock()?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      words.frame.resume,
      words.frame.cancel,
    ]);
    // Nothing here can let another kind go on, so it is not offered.
    await open({ runs: [runOf(9, { kind: 'load', state: 'paused' })] });
    expect([...(lock()?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      words.frame.cancel,
    ]);
  });

  it('a closed or removed import has its sentence and no button', async () => {
    for (const state of ['closed', 'removing'] as const) {
      await open({ state });
      expect(lock()?.textContent).toBe(words.locked[`project_${state}`]);
      expect(host.querySelector('[data-slot="badge"]')?.textContent).toBe(words.state[state]);
    }
  });
});

describe('somebody else signs in meanwhile', () => {
  const other = async (m: Awaited<ReturnType<typeof mount>>) => {
    fake.me = meOf('u2');
    fake.projects = [];
    await act(async () => m.queryClient.setQueryData(m.meQuery().queryKey, meOf('u2') as never));
    await settle();
  };
  const cached = (m: Awaited<ReturnType<typeof mount>>) =>
    JSON.stringify(
      m.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state.data]),
    );

  it('a late answer about a new import leads nowhere and keeps nothing', async () => {
    const m = await mount();
    await start();
    await type(nameField(), 'Mine alone');
    const release = hold('intake.projects.create');
    await submit();
    await other(m);
    expect(dialog()).toBeNull();
    release();
    await settle();
    expect(search()).toEqual({});
    expect(text()).not.toContain('Mine alone');
    expect(cached(m)).not.toContain('Mine alone');
  });

  it('a late answer about the options or a change is not kept, and nothing of the first is', async () => {
    fake.projects = [projectOf(1, { name: 'Mine alone' })];
    const m = await mount(at(1));
    await click(button(words.settings.change));
    await type(select('defaultCountry'), 'SE');
    const release = hold('intake.projects.update');
    await click(button(en.common.save, dialog()));
    await other(m);
    release();
    await settle();
    expect(isNotFound()).toBe(true);
    expect(text()).not.toContain('Mine alone');
    expect(cached(m)).not.toContain('Mine alone');
  });
});
