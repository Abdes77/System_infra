// The buttons of a page (TUI01S05): where `MainAction` and `PageAction` are drawn in the shell, on
// a desktop and on a phone, which main button moves when several are mounted, and the content that
// keeps its buttons (`InlineActions`). And the "Ask" button of the header.
import { act, createContext, type ReactNode, useContext } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppShell,
  InlineActions,
  MainAction,
  NAV_ICONS,
  PageAction,
  PageHeader,
  type ShellNavigation,
} from '../src';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const innerWidth = window.innerWidth;
const setWidth = (value: number) =>
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value });

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setWidth(innerWidth);
});

const render = (node: ReactNode) => act(() => root.render(node));

const text = {
  toggleLabel: 'Toggle',
  sidebarTitle: 'Sidebar',
  sidebarDescription: 'Mobile sidebar',
  closeLabel: 'Close',
};
const nav = [{ key: 'main', items: [{ key: 'home', label: 'Home', href: '/p/home' }] }];

interface ShellOptions {
  navigation?: ShellNavigation;
  lang?: string;
  ask?: { label: string; onSelect: () => void };
}
const shell = (children: ReactNode, options: ShellOptions = {}) =>
  render(
    <AppShell {...text} nav={nav} user={{ name: 'Sam Lee' }} {...options}>
      {children}
    </AppShell>,
  );

const q = (selector: string) => host.querySelector<HTMLElement>(selector);
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);
/** Where a button stands: a place of the page, or the block that wrote it. */
const placeOf = (name: string) =>
  button(name)
    ?.closest('[data-action-place], [data-block]')
    ?.getAttributeNames()
    .filter((n) => n === 'data-action-place' || n === 'data-block')
    .map((n) => button(name)?.closest(`[${n}]`)?.getAttribute(n))[0];

/** A block with a main button of its name. */
const Block = ({ name, suggested }: { name: string; suggested?: boolean }) => (
  <div data-block={`in ${name}`}>
    <MainAction {...(suggested ? { suggested } : {})}>{name}</MainAction>
  </div>
);

describe.each([
  ['a desktop', 1200, 'main'],
  ['a phone', 390, 'bar'],
] as const)('the main button on %s', (_, width, place) => {
  beforeEach(() => setWidth(width));

  it('moves to its place, and goes from it when its block goes', () => {
    shell([<PageHeader key="h" title="Deals" />, <Block key="b" name="Save" />]);
    expect(placeOf('Save')).toBe(place);
    expect(host.querySelectorAll('button[data-variant="default"]')).toHaveLength(1);
    shell([<PageHeader key="h" title="Deals" />]);
    expect(button('Save')).toBeUndefined();
    // Every place is empty, which takes it off the page.
    for (const empty of host.querySelectorAll('[data-action-place]')) {
      expect(empty.childNodes).toHaveLength(0);
      expect(empty.className).toContain('empty:hidden');
    }
  });

  it('of several, the last mounted one that is not suggested moves', () => {
    const page = (names: string[]) =>
      shell([
        <PageHeader key="h" title="Deals" />,
        <Block key="s" name="New" suggested />,
        ...names.map((name) => <Block key={name} name={name} />),
      ]);
    page([]);
    expect(placeOf('New')).toBe(place);
    page(['Save']);
    expect([placeOf('New'), placeOf('Save')]).toEqual(['in New', place]);
    // Mounted later, though written before "Save".
    page(['Send', 'Save']);
    expect([placeOf('New'), placeOf('Send'), placeOf('Save')]).toEqual([
      'in New',
      place,
      'in Save',
    ]);
    page(['Save']);
    expect([placeOf('New'), placeOf('Save')]).toEqual(['in New', place]);
    page([]);
    expect(placeOf('New')).toBe(place);
  });

  it('of two suggested ones none moves, until one goes', () => {
    const page = (names: string[]) =>
      shell([
        <PageHeader key="h" title="Deals" />,
        ...names.map((name) => <Block key={name} name={name} suggested />),
      ]);
    page(['New', 'Add']);
    expect([placeOf('New'), placeOf('Add')]).toEqual(['in New', 'in Add']);
    page(['Add']);
    expect(placeOf('Add')).toBe(place);
  });

  it('that changes to suggested keeps its turn', () => {
    const page = (suggested: boolean) =>
      shell([
        <PageHeader key="h" title="Deals" />,
        <Block key="a" name="First" suggested={suggested} />,
        <Block key="b" name="Second" />,
      ]);
    page(true);
    page(false);
    expect([placeOf('First'), placeOf('Second')]).toEqual(['in First', place]);
  });

  it('keeps its events, its context and its disabled state', () => {
    const Name = createContext('none');
    const seen = vi.fn();
    const Inner = ({ disabled }: { disabled: boolean }) => {
      const name = useContext(Name);
      return (
        <MainAction disabled={disabled} onClick={() => seen(name)}>
          Save
        </MainAction>
      );
    };
    const onBlock = vi.fn();
    const page = (disabled: boolean) =>
      shell([
        <PageHeader key="h" title="Deals" />,
        <Name.Provider key="b" value="the block">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: hears the click of its button */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: hears the click of its button */}
          <div onClick={onBlock}>
            <Inner disabled={disabled} />
          </div>
        </Name.Provider>,
      ]);
    page(false);
    act(() => button('Save')?.click());
    expect(seen).toHaveBeenCalledExactlyOnceWith('the block');
    expect(onBlock).toHaveBeenCalledOnce();
    page(true);
    expect(button('Save')?.disabled).toBe(true);
    act(() => button('Save')?.click());
    expect(seen).toHaveBeenCalledOnce();
  });

  it('submits the form it names', () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    shell([
      <PageHeader key="h" title="Deals" />,
      <form key="f" id="deal" onSubmit={onSubmit}>
        <MainAction type="submit" form="deal">
          Save
        </MainAction>
      </form>,
    ]);
    expect(placeOf('Save')).toBe(place);
    act(() => button('Save')?.click());
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('stays where it is written inside `InlineActions`, and does not count there', () => {
    shell([
      <PageHeader key="h" title="Deals" />,
      <Block key="s" name="New" suggested />,
      <InlineActions key="i">
        {/* A page inside it (a preview) has a head of its own, which is no place for buttons. */}
        <PageHeader title="Inner" />
        <Block name="Save" />
        <div data-block="further">
          <PageAction>PDF</PageAction>
        </div>
      </InlineActions>,
    ]);
    expect([placeOf('New'), placeOf('Save'), placeOf('PDF')]).toEqual([
      place,
      'in Save',
      'further',
    ]);
  });

  it('has its place right to left too', () => {
    shell([<PageHeader key="h" title="Deals" />, <Block key="b" name="Save" />], { lang: 'ar-XB' });
    expect(q('[data-slot="app-shell"]')?.dir).toBe('rtl');
    expect(placeOf('Save')).toBe(place);
    // No class names a physical side, so the row and the bar mirror.
    const classes = [...host.querySelectorAll('[data-slot="page-header"], [data-action-place]')]
      .flatMap((el) => [el, ...el.querySelectorAll('*')])
      .flatMap((el) => [...el.classList]);
    expect(
      classes.filter((c) => /(^|:)(-?(ml|mr|pl|pr|left|right)-|text-(left|right))/.test(c)),
    ).toEqual([]);
  });
});

describe('the sizes and the rest of the places', () => {
  const page = () => [
    <PageHeader key="h" title="Deals" />,
    <div key="b" data-block="block">
      <MainAction size="sm" className="ms-auto" icon={NAV_ICONS.plus}>
        New
      </MainAction>
      <PageAction size="sm" className="ms-auto">
        PDF
      </PageAction>
    </div>,
  ];

  it('on a desktop both stand in the title row, the further one first, 36 px high', () => {
    shell(page());
    const row = q('[data-slot="page-header"]');
    expect(row?.querySelector('h1')?.textContent).toBe('Deals');
    expect([...(row?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([
      'PDF',
      'New',
    ]);
    for (const name of ['New', 'PDF']) {
      expect(button(name)?.className).toContain('h-[2.25rem]');
      // What the block says of its toolbar does not count here.
      expect(button(name)?.className).not.toContain('ms-auto');
      expect(button(name)?.dataset.size).toBe('default');
    }
    expect(button('PDF')?.dataset.variant).toBe('outline');
    expect(button('New')?.querySelector('svg')).not.toBeNull();
    // No bar in a wide window.
    expect(q('[data-slot="shell-bottom"]')).toBeNull();
  });

  it('on a phone the main one fills the bar and the further one has the row under the title', () => {
    setWidth(390);
    shell(page());
    expect([placeOf('New'), placeOf('PDF')]).toEqual(['bar', 'page']);
    expect(button('New')?.className).toContain('w-full');
    expect(q('[data-action-place="page"]')?.className).toContain('max-md:w-full');
    for (const name of ['New', 'PDF']) {
      expect(button(name)?.className).toContain('max-md:min-h-[2.75rem]');
    }
  });

  it('on a phone the bar stands above the bottom bar in one sticky area', () => {
    setWidth(390);
    shell(page(), { navigation: { desktop: 'side', mobile: 'bottom' } });
    const area = q('[data-slot="shell-bottom"]');
    expect(area?.className).toContain('sticky');
    expect([...(area?.children ?? [])].map((c) => c.getAttribute('data-slot'))).toEqual([
      'page-actions-bar',
      'bottom-nav-area',
    ]);
    // After the content, not over it.
    expect(area?.previousElementSibling?.tagName).toBe('MAIN');
    // The bar keeps the safe area free only where it is the last one.
    expect(q('[data-slot="page-actions-bar"]')?.className).toContain(
      'last:pb-[max(0.5rem,env(safe-area-inset-bottom,0px))]',
    );
  });

  it('without a page header: in place on a desktop, the main one in the bar on a phone', () => {
    shell(page().slice(1));
    expect([placeOf('New'), placeOf('PDF')]).toEqual(['block', 'block']);
    expect(button('New')?.className).toContain('ms-auto');
    expect(button('New')?.dataset.size).toBe('sm');
    act(() => {
      setWidth(390);
      root.render(null);
    });
    shell(page().slice(1));
    expect([placeOf('New'), placeOf('PDF')]).toEqual(['bar', 'block']);
  });

  it('may be a link', () => {
    shell([
      <PageHeader key="h" title="Deals" />,
      <PageAction key="p" asChild>
        <a href="/deal.pdf">Download PDF</a>
      </PageAction>,
    ]);
    const link = q('[data-action-place="page"] > a');
    expect(link?.getAttribute('href')).toBe('/deal.pdf');
    expect(link?.className).toContain('h-[2.25rem]');
  });

  it('without the shell both stay in place', () => {
    render(page());
    expect([placeOf('New'), placeOf('PDF')]).toEqual(['block', 'block']);
  });
});

describe('the "Ask" button', () => {
  it('stands before the account, has its name on a phone too, and calls `onSelect`', () => {
    for (const width of [1200, 390]) {
      setWidth(width);
      const onSelect = vi.fn();
      act(() => root.render(null));
      shell(<p>content</p>, { ask: { label: 'Ask', onSelect } });
      const ask = q('header [data-slot="ask-button"]');
      expect(ask?.textContent).toBe('Ask');
      expect(ask?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(ask?.nextElementSibling?.getAttribute('data-slot')).toBe('user-menu');
      act(() => ask?.click());
      expect(onSelect).toHaveBeenCalledOnce();
    }
  });

  it('is not there without `ask`', () => {
    shell(<p>content</p>);
    expect(q('[data-slot="ask-button"]')).toBeNull();
    expect(q('[data-slot="user-menu"]')).not.toBeNull();
  });
});
