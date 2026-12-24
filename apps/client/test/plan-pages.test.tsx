// The parts the customer's plan pages share (TUI08): the entries, the head, the row of links by
// feature and grant, the controls at phone width, the refusal and the access helper itself.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLAN_ENTRIES } from '../src/views/plan-pages/entries';
import { mayOpenEntry, PlanPage, Refused } from '../src/views/plan-pages/parts';
import { accessProblems, mount } from './plan-page';

const stub = vi.hoisted(() => ({
  me: { features: [] as string[], grants: {} as Record<string, boolean>, locked: false },
}));

vi.mock('../src/api', async () => {
  const { queryOptions } = await import('@tanstack/react-query');
  return { meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => stub.me }) };
});

let page: Awaited<ReturnType<typeof mount>> | undefined;
afterEach(() => {
  page?.unmount();
  page = undefined;
});

const [BILLING, USAGE, MODULES] = PLAN_ENTRIES;
const links = () =>
  [...(page?.host.querySelectorAll('nav a') ?? [])].map((a) => a.getAttribute('href'));

async function open(
  grants: Record<string, boolean>,
  features = ['core', 'settings.module'],
  locked = false,
  entry = BILLING,
) {
  page?.unmount();
  stub.me = { features, grants, locked };
  page = await mount(
    <PlanPage entry={entry}>
      <p>body</p>
    </PlanPage>,
  );
}

describe('the row of links', () => {
  it('links a holder of manageMembers to usage', async () => {
    await open({ manageMembers: true });
    expect(links()).toEqual(['/settings/usage']);
  });

  // The module settings page is built by TUI08S15, which adds its link.
  it('links a holder of customize to nothing yet', async () => {
    await open({ customize: true });
    expect(page?.host.querySelector('nav')).toBeNull();
  });

  it('links a holder of both to usage', async () => {
    await open({ manageMembers: true, customize: true });
    expect(links()).toEqual(['/settings/usage']);
  });

  it('shows no row to a holder of neither, and billing from another page', async () => {
    await open({});
    expect(page?.host.querySelector('nav')).toBeNull();
    await open({}, ['core'], false, USAGE);
    expect(links()).toEqual(['/billing']);
  });

  it('opens the module settings to a holder of customize, only with settings.module on', () => {
    const me = { features: ['core', 'settings.module'], grants: { customize: true } };
    expect(mayOpenEntry(MODULES, me)).toBe(true);
    expect(mayOpenEntry(MODULES, { ...me, features: ['core'] })).toBe(false);
    expect(mayOpenEntry(MODULES, { ...me, grants: {} })).toBe(false);
  });

  it('has no links in a locked workspace', async () => {
    await open({ manageMembers: true, customize: true }, undefined, true);
    expect(page?.host.querySelector('nav')).toBeNull();
  });
});

describe('the page parts', () => {
  it('has one head with the title, the intro and the one main button', async () => {
    stub.me = { features: ['core'], grants: {}, locked: false };
    page = await mount(
      <PlanPage entry={USAGE} intro="What it is" action={<button type="button">Act</button>}>
        <p>body</p>
      </PlanPage>,
    );
    expect(page.host.querySelectorAll('h1')).toHaveLength(1);
    expect(page.host.querySelector('h1')?.textContent).toBe('Usage');
    expect(page.text()).toContain('What it is');
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('gives 44 px to the controls and the links at phone width', async () => {
    await open({ manageMembers: true });
    const classes = page?.host.querySelector('[data-slot="plan-page"]')?.className ?? '';
    // A switch, checkbox or radio button is not stretched: its `label` row is the 44 px.
    for (const control of [
      'button:not([role=switch]):not([role=checkbox]):not([role=radio])',
      'a[data-slot=button]',
      'input:not([type=checkbox]):not([type=radio])',
      'select',
    ]) {
      expect(classes.split(' ')).toContain(`max-md:[&_${control}]:min-h-11`);
    }
    expect(classes).not.toMatch(/\[&_(button|input)\]/);
    expect(page?.host.querySelector('nav')?.className).toContain('max-md:[&_a]:min-h-11');
  });

  it('Refused is the not-found page, with nothing a screen reader misses', async () => {
    page = await mount(<Refused />);
    expect(page.text()).toContain('Page not found');
    expect(accessProblems(page.host)).toEqual([]);
  });
});

describe('accessProblems', () => {
  it.each([
    ['<button></button>', 'no name'],
    ['<div role="dialog"></div>', 'no name'],
    ['<p id="a"></p><p id="a"></p>', 'id used twice'],
    ['<p aria-labelledby="gone">x</p>', 'aria-labelledby points nowhere'],
    ['<p aria-describedby="gone">x</p>', 'aria-describedby points nowhere'],
    ['<input aria-label="x" aria-invalid="true">', 'invalid without a reason'],
    ['<table><tbody><tr><td>x</td></tr></tbody></table>', 'a table without column headers'],
    ['<img src="x.png">', 'a picture without alt'],
    ['<p tabindex="2">x</p>', 'positive tabindex'],
  ])('finds the fault of %s', (html, fault) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    expect(accessProblems(root).join('\n')).toContain(fault);
  });
});
