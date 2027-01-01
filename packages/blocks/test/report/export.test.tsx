// `report.export` on the page (QU10.12, QU10.14): what is sent is what the page shows, every state,
// every refusal and failure by its text, one download by itself, and nothing for the next person.
import { readFileSync } from 'node:fs';
import type { BlockNode } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { withInitialPeriods } from '../../../print/src/report/periods.ts';
import { REPORT_FAILURE_CODES } from '../../../server/src/jobs/reports-export.ts';
import { REPORTS_EXPORT_REFUSALS } from '../../../server/src/procedures/reports.ts';
import type { BlockDataError } from '../../src';
import { reportExportBlock } from '../../src/blocks/report.export/definition.ts';
import { reportParamsBlock } from '../../src/blocks/report.params/definition.ts';
import { i18n } from '../contract/helpers.tsx';
import {
  at,
  button,
  exporting,
  field,
  type OpenedPage,
  openPage,
  PAGE_ID,
  type PageOptions,
  params,
  period,
  press,
  type,
  type Vars,
} from './page.tsx';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const errors = en.reports.error as Record<string, string | Record<string, string>>;
const say = en.reports.export as Record<string, string>;

let page: OpenedPage;
const open = async (nodes: BlockNode[] = [exporting()], options: PageOptions = {}) => {
  page = await openPage(nodes, options);
  return page;
};
beforeAll(async () => {
  await reportExportBlock.component();
  await reportParamsBlock.component();
});
afterEach(async () => {
  page?.view.unmount();
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
  await i18n.changeLanguage('en');
});

const status = () => page.host.querySelector('[role="status"]')?.textContent;
const alertText = () =>
  page.host.querySelector('[data-slot="report-export-block"] [role="alert"]')?.textContent;
const pdf = () => button(page.host, 'Export PDF');
const xlsx = () => button(page.host, 'Export spreadsheet');
const refusal = (code: string, path?: string, issue?: string): BlockDataError => ({
  code,
  message: 'server words that never show',
  ...(path && issue ? { issues: [{ path, code: issue }] } : {}),
});

describe('what is sent', () => {
  const DATES = { from: null, to: null };
  const nodes = () => [params(period()), exporting()];
  /** The variables of the export, and that the file starts from no others than the page has. */
  const sent = async (): Promise<Vars> => {
    await press(xlsx());
    const input = page.exportPage.mock.lastCall?.[0];
    expect(input).toMatchObject({ pageId: PAGE_ID, format: 'xlsx' });
    const vars = input?.vars as Vars;
    expect(vars).toEqual(page.vars());
    const root = { id: PAGE_ID, type: 'text', v: 1, settings: {}, children: nodes() } as BlockNode;
    const declared = { ...DATES, ...vars };
    expect(withInitialPeriods(root, declared, '2026-12-29', Object.keys(vars))).toEqual(vars);
    return vars;
  };

  it('is the period the page shows, all time as two empty dates, and cleared dates too', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open(nodes(), { vars: { ...DATES, word: null, n: 0, on: false } });
    const rest = { word: null, n: 0, on: false };
    expect(await sent()).toEqual({ from: '2026-12-01', to: '2026-12-31', ...rest });
    await page.answer('o1', { state: 'done' });
    await type(field(page.host, 'Period'), 'none');
    expect(await sent()).toEqual({ ...DATES, ...rest });
    await page.answer('o2', { state: 'done' });
    await type(field(page.host, 'Period'), 'lastYear');
    await type(field(page.host, 'Period'), 'own');
    await type(field(page.host, 'From'), '');
    expect(await sent()).toEqual({ from: null, to: '2025-12-31', ...rest });
  });

  it('is the period the error of a wrong date says is still shown', async () => {
    at('2026-12-29T12:00:00.000Z');
    await open(nodes(), { vars: DATES });
    await type(field(page.host, 'Period'), 'own');
    await type(field(page.host, 'From'), '2027-03-01');
    expect(page.host.querySelector('search [role="alert"]')?.textContent).toMatch(
      /Still shown: December 1\s–\s31, 2026$/,
    );
    expect(await sent()).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('is the text that was typed a moment before the press', async () => {
    await open([params({ kind: 'text', var: 'word' }), exporting()], { vars: { word: null } });
    const word = field(page.host, 'Text');
    await act(async () => word.focus());
    await type(word, 'now');
    // A press moves the focus first.
    await act(async () => pdf().focus());
    await press(pdf());
    expect(page.exportPage.mock.lastCall?.[0].vars).toEqual({ word: 'now' });
  });

  it.each([
    ['one', { from: null }],
    ['both', {}],
  ])('names no variable the page does not declare (%s of a period)', async (_n, vars) => {
    at('2026-12-29T12:00:00.000Z');
    await open(nodes(), { vars });
    expect(page.host.querySelector('search')).toBeNull();
    await press(pdf());
    expect(page.exportPage.mock.lastCall?.[0].vars).toEqual(vars);
  });
});

describe('the buttons', () => {
  it('are the formats of the settings, in their order, both plain', async () => {
    await open([exporting(['xlsx', 'pdf'])]);
    const all = [...page.host.querySelectorAll('button')];
    expect(all.map((b) => b.textContent)).toEqual(['Export spreadsheet', 'Export PDF']);
    expect(all.map((b) => b.dataset.variant)).toEqual(['outline', 'outline']);
    page.view.unmount();
    await open([exporting(['pdf'])]);
    expect([...page.host.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Export PDF',
    ]);
    await press(pdf());
    expect(page.exportPage.mock.lastCall?.[0].format).toBe('pdf');
  });

  it.each(['reports', 'outputs'] as const)('are absent without %s in the runtime', async (no) => {
    await open([exporting()], { without: [no] });
    expect(page.host.textContent).toBe('');
  });
});

describe('the states', () => {
  it('are waiting, being made and ready; the file is downloaded once by itself', async () => {
    await open();
    expect(status()).toBe('');
    await press(pdf());
    expect(status()).toBe(say.queued);
    expect([pdf().disabled, xlsx().disabled]).toEqual([true, true]);
    await page.answer('o1', { state: 'running' });
    expect(status()).toBe(say.running);
    expect([pdf().disabled, xlsx().disabled]).toEqual([true, true]);
    expect(page.host.querySelector('a')).toBeNull();
    expect(page.download).not.toHaveBeenCalled();
    await page.answer('o1', { state: 'done' });
    expect(status()).toBe(say.done);
    expect([pdf().disabled, xlsx().disabled]).toEqual([false, false]);
    expect(page.download.mock.calls).toEqual([['o1']]);
    await page.answer('o1', { state: 'done', size: 5 });
    expect(page.download).toHaveBeenCalledTimes(1);
    const link = page.host.querySelector('a');
    expect([link?.textContent, link?.getAttribute('href')]).toEqual(['My files', '/outputs']);
    await press(button(page.host, 'Download'));
    expect(page.download.mock.calls).toEqual([['o1'], ['o1']]);
  });

  it('ask once for two presses at the same moment', async () => {
    await open();
    await act(async () => {
      pdf().click();
      xlsx().click();
    });
    expect(page.exportPage).toHaveBeenCalledTimes(1);
  });

  it('a second export starts anew, and only its own file is downloaded', async () => {
    await open();
    await press(pdf());
    await page.answer('o1', { state: 'done', notices: [notice('reports:notice.tooSlow', 1)] });
    await press(xlsx());
    expect(status()).toBe(say.queued);
    expect(page.host.querySelector('ul')).toBeNull();
    expect(button(page.host, 'Download')).toBeUndefined();
    await page.answer('o2', { state: 'done', format: 'xlsx' });
    expect(page.download.mock.calls).toEqual([['o1'], ['o2']]);
  });

  it('gives the focus back to the button, unless the person went on', async () => {
    await open([params({ kind: 'text', var: 'word' }), exporting()], { vars: { word: null } });
    await act(async () => pdf().focus());
    await press(pdf());
    await act(async () => (document.activeElement as HTMLElement | null)?.blur());
    await page.answer('o1', { state: 'done' });
    expect(document.activeElement).toBe(pdf());
    await press(pdf());
    await act(async () => field(page.host, 'Text').focus());
    await page.answer('o2', { state: 'done' });
    expect(document.activeElement).toBe(field(page.host, 'Text'));
  });

  const notice = (k: string, count: number) => ({ key: k, count, strictProblems: [] });
  it('names what the file leaves out, under the state', async () => {
    await open();
    await press(pdf());
    await page.answer('o1', {
      state: 'done',
      notices: [notice('reports:notice.firstRows', 1), notice('reports:notice.refused', 2)],
    });
    expect([...page.host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '1 list shows its first rows only',
      '2 parts could not be read and are left empty',
    ]);
  });

  it('stands in regions a reader hears, and names no side of the screen', async () => {
    await open();
    const regions = () => [...page.host.querySelectorAll('[role="status"], [role="alert"]')];
    expect(regions()).toHaveLength(2);
    const [state, alert] = regions();
    /** `display: none`, also as `empty:hidden`, takes a region away from a reader. */
    const taken = (region: Element | undefined) =>
      /(^|[\s:])hidden(\s|$)/.test(region?.className ?? '');
    expect([taken(state), taken(alert)]).toEqual([false, false]);
    await press(pdf());
    // The first state is put into the region that was there, empty, before the press.
    expect(regions()).toEqual([state, alert]);
    expect(state?.textContent).toBe(say.queued);
    expect([taken(state), taken(alert)]).toEqual([false, false]);
    await page.answer('o1', { state: 'done' });
    expect(page.host.innerHTML).not.toMatch(/[\s":](?:left|right|ml|mr|pl|pr)-/);
  });
});

describe('a refusal and a failure', () => {
  it.each(REPORTS_EXPORT_REFUSALS.map(({ path, code }) => [`${path} ${code}`, path, code]))(
    'says the text of %s',
    async (_name, path, code) => {
      await open();
      page.exportPage.mockRejectedValueOnce(refusal('VALIDATION', path.replace('*', 'from'), code));
      await press(pdf());
      const text = (errors[path.split('.')[0] as string] as Record<string, string>)[code];
      expect(text).toEqual(expect.any(String));
      expect(alertText()).toBe(text);
      expect(status()).toBe('');
      expect([pdf().disabled, xlsx().disabled]).toEqual([false, false]);
      // Nothing was made, so nothing is followed; the next press asks again.
      expect(page.followed.every((id) => id === null)).toBe(true);
      await press(pdf());
      expect(alertText()).toBe('');
      expect(status()).toBe(say.queued);
    },
  );

  it.each([...REPORT_FAILURE_CODES])('says the text of %s', async (code) => {
    await open();
    await press(pdf());
    await page.answer('o1', { state: 'failed', error: code });
    expect(errors[code]).toEqual(expect.any(String));
    expect(alertText()).toBe(errors[code]);
    expect(pdf().disabled).toBe(false);
    expect(page.download).not.toHaveBeenCalled();
    expect(button(page.host, 'Download')).toBeUndefined();
  });

  it.each([
    ['a new code', refusal('VALIDATION', 'pageId', 'brand_new')],
    ['a new path', refusal('VALIDATION', 'format', 'invalid')],
    ['a group of texts', refusal('vars')],
    ['no session', refusal('UNAUTHENTICATED')],
    ['not found', refusal('NOT_FOUND')],
  ])('reads as "could not be made" for %s, never as the words of the server', async (_n, error) => {
    await open();
    page.exportPage.mockRejectedValueOnce(error);
    await press(pdf());
    expect(alertText()).toBe(errors.renderer_failed);
    expect(page.host.textContent).not.toContain('server words');
  });

  it('says so when the file was not ready in time, when asking failed, and when it is gone', async () => {
    await open();
    await press(pdf());
    await page.answer('o1', { state: 'running' }, refusal('print_timeout'));
    expect(alertText()).toBe(errors.print_timeout);
    expect(pdf().disabled).toBe(false);
    await page.answer('o1', { state: 'expired' });
    expect(alertText()).toBe(errors.renderer_failed);
    await page.answer('o1', { state: 'failed', error: null });
    expect(alertText()).toBe(errors.renderer_failed);
  });

  it.each([
    ['print_stale', refusal('VALIDATION', 'outputId', 'print_stale'), 'stale'],
    ['a file that is not theirs', refusal('NOT_FOUND'), 'notAvailable'],
    ['anything else', refusal('OFFLINE'), 'downloadFailed'],
  ])('a refused download says why and can be tried again: %s', async (_name, error, text) => {
    await open();
    page.download.mockRejectedValueOnce(error);
    await press(pdf());
    await page.answer('o1', { state: 'done' });
    expect(status()).toBe(say.done);
    expect(alertText()).toBe(en.print.files[text]);
    await press(button(page.host, 'Download'));
    expect(page.download).toHaveBeenCalledTimes(2);
    expect(alertText()).toBe('');
  });
});

describe('leaving and signing in', () => {
  it('leaves the file in the making: nothing is downloaded once the page is left', async () => {
    await open();
    await press(pdf());
    await page.show(false);
    await page.answer('o1', { state: 'done' });
    expect(page.download).not.toHaveBeenCalled();
    // Back on the page: no old file starts to download.
    await page.show(true);
    expect(page.download).not.toHaveBeenCalled();
    expect(status()).toBe('');
  });

  it('a request answered after the page was left changes nothing', async () => {
    await open();
    let answer = (_: { outputId: string }) => {};
    page.exportPage.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press(pdf());
    await page.show(false);
    await act(async () => answer({ outputId: 'late' }));
    expect(page.followed).not.toContain('late');
  });

  it('follows, shows and downloads nothing for the next person', async () => {
    await open();
    await press(pdf());
    await page.signIn('u2');
    page.followed.length = 0;
    expect(status()).toBe('');
    expect(pdf().disabled).toBe(false);
    await page.answer('o1', { state: 'done' });
    expect(page.followed.every((id) => id === null)).toBe(true);
    expect(page.download).not.toHaveBeenCalled();
    expect(button(page.host, 'Download')).toBeUndefined();
  });

  it('drops the answer of a request the person before made', async () => {
    await open();
    let answer = (_: { outputId: string }) => {};
    page.exportPage.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await press(pdf());
    await page.signIn('u2');
    // The next person waits for nobody.
    await press(xlsx());
    expect(page.exportPage).toHaveBeenCalledTimes(2);
    await page.answer('o1', { state: 'running' });
    await act(async () => answer({ outputId: 'late' }));
    await page.answer('late', { state: 'done' });
    expect(page.followed).not.toContain('late');
    expect(status()).toBe(say.running);
    expect(page.download).not.toHaveBeenCalled();
    await page.answer('o1', { state: 'done' });
    expect(page.download.mock.calls).toEqual([['o1']]);
  });

  it('downloads through the runtime, whose refusal for somebody else is said', async () => {
    await open();
    // `createOutputsRuntime` refuses so once somebody else is signed in.
    page.download.mockRejectedValueOnce(refusal('UNAUTHENTICATED'));
    await press(pdf());
    await page.answer('o1', { state: 'done' });
    expect(alertText()).toBe(en.print.files.downloadFailed);
  });
});
