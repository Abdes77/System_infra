// The parts the customer's plan pages share (TUI08): the head, the row of links from the server's
// answer, the controls at phone width, the refusal and the access helper itself.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanPage, Refused } from '../src/views/plan-pages/parts';
import { accessProblems, mount } from './plan-page';
import { shellFor } from './shell-of';

const stub = vi.hoisted(() => ({
  me: null as unknown,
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

const links = () =>
  [...(page?.host.querySelectorAll('nav a') ?? [])].map((a) => a.getAttribute('href'));

async function open(
  grants: Record<string, boolean>,
  features = ['core', 'settings.module'],
  locked = false,
  entry: 'billing' | 'usage' | 'modules' = 'billing',
) {
  page?.unmount();
  // A locked workspace has no `shell`.
  stub.me = { locked, ...(locked ? {} : { shell: shellFor({ features, grants }) }) };
  page = await mount(
    <PlanPage page={entry}>
      <p>body</p>
    </PlanPage>,
  );
}

describe('the row of links', () => {
  it('links a holder of manageMembers to usage', async () => {
    await open({ manageMembers: true });
    expect(links()).toEqual(['/settings/usage']);
  });

  it('links a holder of customize to the module settings', async () => {
    await open({ customize: true });
    expect(links()).toEqual(['/settings/modules']);
  });

  it('links a holder of both to usage and the module settings', async () => {
    await open({ manageMembers: true, customize: true });
    expect(links()).toEqual(['/settings/usage', '/settings/modules']);
  });

  it('shows no row to a holder of neither, and billing from another page', async () => {
    await open({});
    expect(page?.host.querySelector('nav')).toBeNull();
    await open({}, ['core'], false, 'usage');
    expect(links()).toEqual(['/billing']);
  });

  it('links to the module settings only while the answer opens them', async () => {
    await open({ customize: true }, ['core']);
    expect(links()).toEqual([]);
    await open({}, ['core', 'settings.module']);
    expect(links()).toEqual([]);
    // Locked: its page sells the module, so no link of this row leads there.
    const locked = { key: 'modules', labelKey: 'billing:links.modules', to: '/module/modules' };
    const shell = {
      ...shellFor({ features: [], grants: {} }),
      settings: [{ ...locked, locked: 'plan' }],
    };
    page?.unmount();
    stub.me = { locked: false, shell };
    page = await mount(<PlanPage page="billing">body</PlanPage>);
    expect(links()).toEqual([]);
  });

  it('has no links in a locked workspace', async () => {
    await open({ manageMembers: true, customize: true }, undefined, true);
    expect(page?.host.querySelector('nav')).toBeNull();
  });
});

describe('the page parts', () => {
  it('has one head with the title, the intro and the one main button', async () => {
    stub.me = { locked: false, shell: shellFor({ features: ['core'], grants: {} }) };
    page = await mount(
      <PlanPage page="usage" intro="What it is" action={<button type="button">Act</button>}>
        <p>body</p>
      </PlanPage>,
    );
    expect(page.host.querySelectorAll('h1')).toHaveLength(1);
    expect(page.host.querySelector('h1')?.textContent).toBe('Usage');
    expect(page.text()).toContain('What it is');
    // The page is a region named by its heading, and the row of links has a name of its own.
    const title = page.host
      .querySelector('[data-slot="plan-page"]')
      ?.getAttribute('aria-labelledby');
    expect(title).toBe(page.host.querySelector('h1')?.id);
    expect(page.host.querySelector('nav')?.getAttribute('aria-label')).toBe('Plan pages');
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
    ['<div role="alertdialog"></div>', 'no name'],
    ['<button role="switch"></button>', 'no name'],
    ['<label><button role="switch"></button></label>', 'no name'],
    ['<span>Beside it</span><button role="checkbox"></button>', 'no name'],
    // A label names one control: the first in it, or the one its `for` says.
    ['<label>One<input><button role="switch"></button></label>', 'no name: <button role="switch"'],
    ['<label for="b">B<button role="switch"></button></label><input id="b">', 'no name: <button'],
    // A plain button is named by what it holds, not by the text around it.
    ['<label>Around<button></button></label>', 'no name'],
    ['<label><select><option>Its own option</option></select></label>', 'no name'],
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

  it.each([
    '<label>Round it <button role="switch"></button></label>',
    '<label for="a">For it</label><button id="a" role="checkbox"></button>',
    '<label>Round it <select><option>One</option></select></label>',
    '<button>Its text</button>',
  ])('finds nothing in %s', (html) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    expect(accessProblems(root)).toEqual([]);
  });
});
