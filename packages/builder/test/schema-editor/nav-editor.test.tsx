// The navigation editor on a memory source: every action is one `draftApply`, template items
// become overrides, and what is added shows in the tree.
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  buttonText,
  byName,
  COMPANIES_PAGE,
  live,
  NAV_COMPANIES,
  NAV_HOME,
  NAV_SALES,
  openSection,
  SALES,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const rowKeys = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-slot="nav-row"]')].map((r) => r.getAttribute('data-nav-key'));

async function open() {
  const opened = await openSection('navigation');
  view = opened.view;
  return opened;
}

describe('navigation editor', () => {
  it('shows the tree, groups and page links', async () => {
    const { host } = await open();
    expect(rowKeys(host)).toEqual(['nav_home', 'nav_sales', 'nav_companies']);
    expect(host.querySelector('[data-nav-key="nav_sales"]')?.getAttribute('data-nav-kind')).toBe(
      'group',
    );
    expect(host.querySelector('[data-nav-key="nav_companies"]')?.textContent).toContain(
      'Companies list',
    );
  });

  it('moves an item down in one call', async () => {
    const { host, source } = await open();
    await click(byName(host, 'Move Home down'));
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(rowKeys(host)).toEqual(['nav_sales', 'nav_companies', 'nav_home']);
  });

  it('nests an item into the one above and moves it out again', async () => {
    const { host, source } = await open();
    await click(byName(host, 'Move Sales into the item above'));
    await settle();
    expect(live(source).find((o) => o.id === NAV_SALES)).toMatchObject({
      body: { parentId: NAV_HOME },
    });
    expect(byName(host, 'Move Home into the item above')?.hasAttribute('disabled')).toBe(true);
    await click(byName(host, 'Move Sales out of its group'));
    await settle();
    expect(live(source).find((o) => o.id === NAV_SALES)?.body).not.toHaveProperty('parentId');
    expect(rowKeys(host)).toEqual(['nav_home', 'nav_sales', 'nav_companies']);
  });

  it('adds a group and a page link under it', async () => {
    const { host, source } = await open();
    const add = host.querySelector('[data-slot="nav-add"]') as HTMLElement;
    const kind = add.querySelectorAll('select')[0] as HTMLSelectElement;
    await setValue(kind, 'group');
    await setValue(add.querySelector('input[aria-label="Text in en"]'), 'Support');
    await click(buttonText(add, 'Add item'));
    await settle();
    const group = live(source).find((o) => o.kind === 'nav_item' && o.body.label.en === 'Support');
    expect(group?.kind === 'nav_item' && group.body).toEqual({
      label: { en: 'Support' },
      order: 30,
    });

    await setValue(
      (host.querySelector('[data-slot="nav-add"]') as HTMLElement).querySelectorAll('select')[0],
      'page',
    );
    const form = host.querySelector('[data-slot="nav-add"]') as HTMLElement;
    const [, pageSelect, parentSelect] = [
      ...form.querySelectorAll('select'),
    ] as HTMLSelectElement[];
    await setValue(pageSelect, COMPANIES_PAGE);
    await setValue(parentSelect, group?.id ?? '');
    // The label is empty: the link is called after its page.
    await click(buttonText(form, 'Add item'));
    await settle();
    const link = live(source).find((o) => o.kind === 'nav_item' && o.body.parentId === group?.id);
    expect(link?.kind === 'nav_item' && link.body).toMatchObject({
      label: { en: 'Companies list' },
      pageId: COMPANIES_PAGE,
      order: 10,
    });
    expect(rowKeys(host)).toContain(link?.key);
  });

  it('renames an item and limits it to roles', async () => {
    const { host, source } = await open();
    await click(byName(host, 'Change Home'));
    const panel = host.querySelector('[data-slot="nav-item-settings"]') as HTMLElement;
    await setValue(panel.querySelector('input[aria-label="Text in en"]'), 'Start');
    const sales = [...panel.querySelectorAll('label')].find((l) => l.textContent === 'Sales');
    await click(sales?.querySelector('input'));
    await click(buttonText(panel, 'Save'));
    await settle();
    expect(live(source).find((o) => o.id === NAV_HOME)).toMatchObject({
      body: { label: { en: 'Start' }, roles: [SALES], pageId: expect.any(String) },
    });
    expect(host.querySelector('[data-slot="nav-item-settings"]')).toBeNull();
    expect(rowKeys(host)[0]).toBe('nav_home');
    expect(host.querySelector('[data-nav-key="nav_home"]')?.textContent).toContain('Start');
  });

  it('removes a group with the items below it', async () => {
    const { host, source } = await open();
    const confirm = window.confirm;
    window.confirm = () => true;
    try {
      await click(byName(host, 'Remove Sales'));
      await settle();
    } finally {
      window.confirm = confirm;
    }
    expect(rowKeys(host)).toEqual(['nav_home']);
    const ids = live(source).map((o) => o.id);
    expect(ids).not.toContain(NAV_SALES);
    expect(ids).not.toContain(NAV_COMPANIES);
  });

  it('shows the reason when the draft refuses a change', async () => {
    const { host, source } = await open();
    source.refuse = true;
    await click(byName(host, 'Move Home down'));
    await settle();
    expect(host.querySelector('[data-slot="builder-error"]')?.textContent).toContain('refused');
    expect(rowKeys(host)).toEqual(['nav_home', 'nav_sales', 'nav_companies']);
  });
});
