// The menu "New page" in the builder: offered by feature, asking the record type, adding the page
// to the draft and opening it; a refused draft keeps the dialog; the keyboard and the focus.

import type { ConfigDoc, PageBody } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  byText,
  DEAL,
  memorySource,
  openBuilder,
  recordType,
  settle,
  waitFor,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  document.body.innerHTML = '';
});

async function open(features: string[], source = memorySource()) {
  const opened = await openBuilder(['core', 'builder', ...features], source);
  view = opened.view;
  return opened;
}

const trigger = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('[data-slot="new-page"] button');
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

const key = async (el: Element | null, name: string) => {
  if (!el) throw new Error(`no element for ${name}`);
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
  await settle();
};

async function choose(host: HTMLElement, starter: string) {
  await key(trigger(host), 'Enter');
  await click(items().find((i) => i.dataset.starter === starter));
  await settle();
}

const typeSelect = () => dialog()?.querySelector('select');
const create = () => click(dialog()?.querySelector('button[type="submit"]'));
const titles = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-slot="page-list"] li button')].map((b) => b.textContent);
const current = (host: HTMLElement) =>
  host.querySelector('[data-slot="page-list"] [aria-current="page"]')?.textContent;

describe('the menu "New page"', () => {
  it('is not there with both features off', async () => {
    const { host } = await open([]);
    expect(host.querySelector('[data-slot="new-page"]')).toBeNull();
  });

  it.each([
    ['print.templates', ['Print template']],
    ['print.emails', ['E-mail template']],
  ])('offers with %s alone only its starter', async (feature, labels) => {
    const { host } = await open([feature]);
    await key(trigger(host), 'Enter');
    expect(items().map((i) => i.textContent)).toEqual(labels);
  });

  it('adds a print template for the chosen record type, open and selected', async () => {
    const { host, source } = await open(['print.templates', 'print.emails']);
    await choose(host, 'print');
    await create();
    // No record type chosen: the dialog says so and nothing is sent.
    expect(dialog()?.textContent).toContain('Choose a record type.');
    expect(source.calls).toHaveLength(0);
    await setValue(typeSelect(), DEAL);
    await create();
    await waitFor(() => dialog() === null);
    expect(source.calls).toHaveLength(1);
    expect(current(host)).toBe('Deal (print)');
    expect(titles(host)).toContain('Deal (print)');
    // The focus is on the new page, not left behind on the button.
    await settle();
    expect(document.activeElement).toBe(host.querySelector('[data-slot="page-heading"]'));
    const tree = [...host.querySelectorAll('[data-slot="block-row"]')].map((r) =>
      r.getAttribute('data-block-type'),
    );
    expect(tree).toEqual(['print.document', 'print.text', 'print.fields', 'print.pageNumber']);
    expect(host.textContent).not.toContain('cannot be shown');
  });

  it('adds an e-mail template about no record', async () => {
    const { host, source } = await open(['print.emails']);
    await choose(host, 'email');
    await create();
    await waitFor(() => dialog() === null);
    expect(current(host)).toBe('E-mail');
    const added = source.live().find((o) => o.kind === 'page' && o.key === 'x_email');
    expect((added?.body as PageBody | undefined)?.root.settings).toEqual({
      subject: { en: 'E-mail' },
    });
  });

  it('offers the report page only with the feature `reports.pages`', async () => {
    const { host } = await open(['print.emails', 'reports.export']);
    await key(trigger(host), 'Enter');
    expect(items().map((i) => i.textContent)).toEqual(['E-mail template']);
  });

  it.each([
    ['on', true, 1],
    ['off', false, 0],
  ])('adds a report page with "Add to the menu" %s', async (_, ticked, inMenu) => {
    const { host, source } = await open(['reports.pages', 'reports.export']);
    await choose(host, 'report');
    const tick = () => dialog()?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(tick()?.checked).toBe(true);
    expect(tick()?.labels?.[0]?.textContent).toBe('Add to the menu');
    const later = 'You can add it to the menu later, under the tab Navigation.';
    expect(dialog()?.textContent).not.toContain(later);
    if (!ticked) {
      await click(tick());
      expect(dialog()?.textContent).toContain(later);
      const said = tick()?.getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(said)?.textContent).toBe(later);
    }
    await setValue(typeSelect(), DEAL);
    await create();
    await waitFor(() => dialog() === null);
    // One change to the draft: the page and its item together, or neither.
    expect(source.calls).toHaveLength(1);
    expect(current(host)).toBe('Deal (report)');
    expect(source.live().filter((o) => o.kind === 'nav_item')).toHaveLength(inMenu);
    const tree = [...host.querySelectorAll('[data-slot="block-row"]')].map((r) =>
      r.getAttribute('data-block-type'),
    );
    expect(tree).toEqual(['text', 'report.params', 'report.table', 'report.export']);
    expect(host.textContent).not.toContain('cannot be shown');
  });

  it('asks a template nothing about the menu', async () => {
    const { host } = await open(['print.emails']);
    await choose(host, 'email');
    expect(dialog()?.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('says so when there is no record type for a print template', async () => {
    const source = memorySource();
    const load = source.load;
    source.load = async () => {
      const state = await load();
      const layer = state.layers[0];
      if (layer) {
        const doc = layer.doc as ConfigDoc;
        doc.objects = doc.objects.filter((o) => o.kind === 'page');
      }
      return state;
    };
    const { host } = await open(['print.templates'], source);
    await choose(host, 'print');
    expect(dialog()?.textContent).toContain('There is no record type yet.');
    expect(dialog()?.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(
      true,
    );
  });

  it('keeps the dialog with the error when the draft refuses', async () => {
    const source = memorySource([recordType('0190f400-0000-7000-8000-000000000012', 'b', 'B')]);
    const { host } = await open(['print.templates'], source);
    await choose(host, 'print');
    await setValue(typeSelect(), DEAL);
    source.refuse = Object.assign(new Error('refused'), {
      data: { issues: [{ path: 'ops.0', code: 'pageNodes' }] },
    });
    await create();
    await waitFor(() => dialog()?.querySelector('[role="alert"]') != null);
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('pageNodes');
    expect(typeSelect()?.value).toBe(DEAL);
    expect(current(host)).toBeUndefined();
    // Once the draft takes it, the same dialog adds the page.
    source.refuse = null;
    await create();
    await waitFor(() => dialog() === null);
    expect(current(host)).toBe('Deal (print)');
  });

  it('stays open while the page is sent: what cannot be called back is not cancelled', async () => {
    const source = memorySource();
    const apply = source.apply;
    let answer = () => {};
    const waiting = new Promise<void>((done) => {
      answer = done;
    });
    source.apply = async (now, ops) => {
      await waiting;
      return apply(now, ops);
    };
    const { host } = await open(['print.emails'], source);
    await choose(host, 'email');
    await create();
    await key(dialog(), 'Escape');
    expect(dialog()).not.toBeNull();
    const cancel = byText(dialog() as HTMLElement, 'button', 'Cancel') as HTMLButtonElement;
    expect(cancel.disabled).toBe(true);
    answer();
    await waitFor(() => dialog() === null);
    expect(current(host)).toBe('E-mail');
    expect(source.calls).toHaveLength(1);
    // The next one opens and closes as before.
    await settle();
    await choose(host, 'email');
    await key(dialog(), 'Escape');
    await waitFor(() => dialog() === null);
    expect(source.calls).toHaveLength(1);
  });

  it('works by keyboard: the focus goes into the dialog and back to the button', async () => {
    const { host, source } = await open(['print.templates']);
    trigger(host)?.focus();
    await key(trigger(host), 'Enter');
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    await key(document.activeElement, 'Enter');
    await waitFor(() => dialog() !== null);
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    expect(dialog()?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(dialog()?.getAttribute('aria-describedby')).toBeTruthy();
    expect(typeSelect()?.labels?.[0]?.textContent).toBe('Record type');
    await key(document.activeElement, 'Escape');
    await waitFor(() => dialog() === null);
    await settle();
    expect(document.activeElement).toBe(trigger(host));
    expect(source.calls).toHaveLength(0);
    // And "Cancel" closes it too.
    await choose(host, 'print');
    await click(byText(dialog() as HTMLElement, 'button', 'Cancel'));
    await waitFor(() => dialog() === null);
    expect(source.calls).toHaveLength(0);
  });
});
