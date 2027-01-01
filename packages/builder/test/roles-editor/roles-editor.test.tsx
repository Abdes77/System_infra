// The roles editor on a memory source: every change is one `draftApply` of the whole role, and
// what is chosen shows in the role the draft holds.
import type { DraftOp } from '@erp/config';
import { afterEach, describe, expect, it } from 'vitest';
import { allGrants } from '../../src/index.tsx';
import { OWN_RECORDS, ROLE_APPS_FEATURE } from '../../src/roles-editor/model.ts';
import { COMPANY as COMPANY_FIELD, PERSON_A, TITLE, TYPE_ID } from '../condition/cases.ts';
import { byText, choose, rules } from '../condition/kit.tsx';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  ADMIN,
  actionOf,
  COMPANIES_PAGE,
  COMPANY,
  chooseReach,
  HOME_PAGE,
  inDraft,
  live,
  mayPublish,
  memorySource,
  NAME_FIELD,
  openRuleRole,
  openSection,
  RULE_ROLE,
  roleButton,
  ruleRoleIn,
  ruleSource,
  SALES,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

async function open() {
  const opened = await openSection('Roles');
  view = opened.view;
  return opened;
}

const roleOf = (source: Parameters<typeof live>[0], id: string) =>
  live(source).find((o) => o.id === id && o.kind === 'role');

describe('roles editor', () => {
  it('lists the roles and asks for a choice', async () => {
    const { host } = await open();
    expect(
      [...host.querySelectorAll('[data-slot="role-list"] [data-role-key]')].map((b) =>
        b.getAttribute('data-role-key'),
      ),
    ).toEqual(['admin', 'sales']);
    expect(host.querySelector('[data-slot="role-work"]')).toBeNull();
  });

  it('creates a role with no rules and opens it', async () => {
    const { host, source } = await open();
    await click([...host.querySelectorAll('button')].find((b) => b.textContent === 'New role'));
    const form = host.querySelector('[data-slot="role-form"]') as HTMLElement;
    const create = [...form.querySelectorAll('button')].find(
      (b) => b.textContent === 'Create role',
    );
    expect(create?.hasAttribute('disabled')).toBe(true);
    await setValue(form.querySelector('input'), 'Auditor');
    await click(create);
    await settle();
    expect(source.calls).toHaveLength(1);
    const made = live(source).find((o) => o.kind === 'role' && o.key === 'x_auditor');
    expect(made).toMatchObject({ body: { name: { en: 'Auditor' }, grants: {}, rules: {} } });
    expect(host.querySelector('[data-slot="role-work"]')?.getAttribute('data-role-key')).toBe(
      'x_auditor',
    );
  });

  it('sets read, create and delete of a type and a field choice, one call each', async () => {
    const { host, source } = await open();
    await click(roleButton(host, 'sales'));
    expect(select(host, 'Read: Companies').value).toBe('none');
    await setValue(select(host, 'Read: Companies'), 'all');
    await settle();
    await setValue(select(host, 'Create: Companies'), 'own');
    await settle();
    expect(source.calls).toHaveLength(2);
    await click(host.querySelector('[data-slot="role-type"] button[aria-expanded]'));
    await setValue(select(host, 'Name in Companies'), 'hidden');
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({
      body: {
        rules: {
          [COMPANY]: {
            read: { allow: true },
            create: { allow: true, when: OWN_RECORDS },
            fields: { [NAME_FIELD]: 'hidden' },
          },
        },
      },
    });
    await setValue(select(host, 'Name in Companies'), 'visible');
    await setValue(select(host, 'Create: Companies'), 'none');
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({
      body: { rules: { [COMPANY]: { read: { allow: true } } } },
    });
  });

  it('edits a condition with the condition editor and keeps the grants', async () => {
    const { host, source } = await open();
    await click(roleButton(host, 'sales'));
    await setValue(select(host, 'Update: Companies'), 'condition');
    await settle();
    const editor = host.querySelector('[data-slot="condition-editor"]') as HTMLElement;
    expect(editor).not.toBeNull();
    // Nothing is stored before the condition is finished (it was "every record" before).
    expect(source.calls).toHaveLength(0);
    const grants = host.querySelectorAll('[data-slot="role-grants"] input[type="checkbox"]');
    await click(grants[1]);
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({
      body: { grants: { manageMembers: true }, rules: {} },
    });
    expect(roleOf(source, SALES)?.body).not.toHaveProperty(['rules', COMPANY]);
    await click(named(editor, 'Add condition'));
    await setValue(editor.querySelector('input.rule-value'), 'Nordic');
    await settle();
    expect(roleOf(source, SALES)?.body).toMatchObject({
      grants: { manageMembers: true },
      rules: {
        [COMPANY]: {
          update: {
            allow: true,
            when: {
              v: 1,
              root: { op: 'eq', left: { field: NAME_FIELD }, right: { value: 'Nordic' } },
            },
          },
        },
      },
    });
  });

  it('shows the draft as it is when a change is refused', async () => {
    const { host, source } = await open();
    await click(roleButton(host, 'sales'));
    source.refuse = true;
    await setValue(select(host, 'Read: Companies'), 'all');
    await settle();
    expect(select(host, 'Read: Companies').value).toBe('none');
    expect(host.querySelector('[data-slot="builder-error"]')).not.toBeNull();
  });
});

describe('a condition beside links, and one that is "own records"', () => {
  /** A role with this rule for changing deals, opened. */
  async function openRule(update: unknown, features?: string[]) {
    const source = await ruleSource({ update });
    const opened = await openSection('Roles', source, features);
    view = opened.view;
    await openRuleRole(opened.host);
    return { host: opened.host, source };
  }
  it('a finished condition chosen over links replaces them, and only once it is finished', async () => {
    const via = [{ field: COMPANY_FIELD }];
    const { host, source } = await openRule({ allow: true, via }, [
      'core',
      'builder',
      'access.rules',
    ]);
    await chooseReach(host, 'update', 'condition');
    await click(byText(actionOf(host, 'update'), 'Add condition'));
    const row = rules(actionOf(host, 'update'))[0] as HTMLElement;
    await choose(row, '.rule-fields', TITLE);
    await settle();
    expect(source.calls).toEqual([]);
    expect(mayPublish(host)).toBe(false);
    await setValue(row.querySelector('input.rule-value'), 'Roof');
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]?.update).toStrictEqual({
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } },
    });
  });

  it('that is "own records" stays on screen as a condition while it is made', async () => {
    const own = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };
    const { host, source } = await openRule({
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { value: PERSON_A } } },
    });
    await setValue(
      actionOf(host, 'update').querySelector('select[aria-label="Compare with"]'),
      'user.id',
    );
    await settle();
    expect(ruleRoleIn(source).rules[TYPE_ID]?.update).toStrictEqual({ allow: true, when: own });
    expect(actionOf(host, 'update').querySelector('select')?.value).toBe('condition');
    expect(rules(actionOf(host, 'update'))).toHaveLength(1);
    expect(mayPublish(host)).toBe(true);
  });
});

describe('a half-typed condition when another person changes the draft', () => {
  const when = { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } };
  const note = (host: ParentNode) => actionOf(host, 'update').textContent ?? '';

  /** A second line is begun; meanwhile the draft gets `update`, which a refused change brings in. */
  async function changedMeanwhile(update: unknown) {
    const source = await ruleSource({ update: { allow: true, when } });
    const opened = await openSection('Roles', source);
    view = opened.view;
    const { host } = opened;
    await openRuleRole(host);
    await click(byText(actionOf(host, 'update'), 'Add condition'));
    expect(rules(actionOf(host, 'update'))).toHaveLength(2);
    const body = { ...ruleRoleIn(source), rules: { [TYPE_ID]: { update } } };
    await source.apply(source.state(), [{ op: 'update', id: RULE_ROLE, body } as DraftOp]);
    await click(host.querySelector('[data-slot="role-grants"] input[type="checkbox"]'));
    await settle();
    expect(host.querySelector('[data-slot="builder-error"]')?.textContent).toContain('stale');
    return host;
  }

  it('goes when only the links of the rule are others: never on screen without its hold', async () => {
    const host = await changedMeanwhile({ allow: true, when, via: [{ field: COMPANY_FIELD }] });
    // The rule is now one the choices do not stand for: words, no lines and no hold.
    expect(rules(actionOf(host, 'update'))).toHaveLength(0);
    expect(actionOf(host, 'update').querySelector('[data-slot="role-kept"]')).not.toBeNull();
    expect(note(host)).not.toContain('Not stored yet');
    expect(mayPublish(host)).toBe(true);
  });

  it('stays, with its hold, when the rule is the same in another order of members', async () => {
    const host = await changedMeanwhile({ when: { root: when.root, v: 1 }, allow: true });
    expect(rules(actionOf(host, 'update'))).toHaveLength(2);
    expect(note(host)).toContain('Not stored yet');
    expect(mayPublish(host)).toBe(false);
  });
});

const APPS = ['core', 'builder', ROLE_APPS_FEATURE];
const roleKeys = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-slot="role-list"] [data-role-key]')].map((b) =>
    b.getAttribute('data-role-key'),
  );
const named = (host: ParentNode, name: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  ) as HTMLElement | undefined;

describe('order and home page', () => {
  it('are shown and cannot be changed without the feature builder.role_apps', async () => {
    const opened = await openSection('Roles');
    view = opened.view;
    await click(roleButton(opened.host, 'sales'));
    const app = opened.host.querySelector('[data-slot="role-app"]') as HTMLElement;
    expect(app.textContent).toContain('Place 2 of 2 in the list of roles');
    expect(app.textContent).toContain('Home page: None');
    expect(app.textContent).toContain('Your plan does not include a home page or an order');
    expect(app.querySelector('select')).toBeNull();
    expect(named(app, 'Move earlier')).toBeUndefined();
    expect(named(app, 'Move later')).toBeUndefined();
    // The copy is still offered, in its reduced form.
    expect(named(app, "Copy this role's app")).toBeDefined();
  });

  it('moves a role earlier and later: the list follows `order`, then key', async () => {
    const opened = await openSection('Roles', memorySource(), APPS);
    view = opened.view;
    const { host, source } = opened;
    expect(roleKeys(host)).toEqual(['admin', 'sales']);
    await click(roleButton(host, 'sales'));
    const earlier = named(host, 'Move earlier') as HTMLButtonElement;
    expect((named(host, 'Move later') as HTMLButtonElement).disabled).toBe(true);
    await click(earlier);
    await settle();
    // Both had no order: the roles are numbered, sales first.
    expect(roleKeys(host)).toEqual(['sales', 'admin']);
    expect(roleOf(source, ADMIN)).toMatchObject({ body: { order: 10 } });
    expect(roleOf(source, SALES)?.body).not.toHaveProperty('order');
    expect((named(host, 'Move earlier') as HTMLButtonElement).disabled).toBe(true);
    // Different orders swap.
    await click(named(host, 'Move later'));
    await settle();
    expect(roleKeys(host)).toEqual(['admin', 'sales']);
    expect(roleOf(source, ADMIN)).toMatchObject({ body: { order: 0 } });
    expect(roleOf(source, SALES)).toMatchObject({ body: { order: 10 } });
    expect(host.querySelector('[data-slot="role-app"]')?.textContent).toContain(
      'Place 2 of 2 in the list of roles',
    );
  });

  it('renumbers more roles than one call takes in batches of at most 200', async () => {
    const source = memorySource();
    const key = (n: number) => `x_team_${String(n).padStart(3, '0')}`;
    for (let from = 0; from < 250; from += 100) {
      const ops: DraftOp[] = Array.from({ length: Math.min(100, 250 - from) }, (_, i) => ({
        op: 'add',
        object: {
          id: `0190f600-0000-7000-8000-${String(from + i).padStart(12, '0')}`,
          kind: 'role',
          key: key(from + i),
          body: { name: { en: `Team ${from + i}` }, grants: {}, rules: {} },
        },
      }));
      await source.apply(source.state(), ops);
    }
    const opened = await openSection('Roles', source, APPS);
    view = opened.view;
    const { host } = opened;
    expect(roleKeys(host).slice(-2)).toEqual([key(248), key(249)]);
    await click(roleButton(host, key(249)));
    const before = source.calls.length;
    await click(named(host, 'Move earlier'));
    await settle();
    // No order was set: all 252 roles are numbered anew, 251 of them change.
    expect(source.calls.slice(before).map((ops) => ops.length)).toEqual([200, 51]);
    expect(roleKeys(host)).toHaveLength(252);
    expect(roleKeys(host).slice(-2)).toEqual([key(249), key(248)]);
    expect(host.querySelector('[data-slot="builder-error"]')).toBeNull();
  });

  it('sets the home page from the pages of the draft, and clears it', async () => {
    const opened = await openSection('Roles', memorySource(), APPS);
    view = opened.view;
    const { host, source } = opened;
    await click(roleButton(host, 'sales'));
    const home = host.querySelector('[data-slot="role-home"] select') as HTMLSelectElement;
    expect([...home.options].map((o) => o.textContent)).toEqual(['None', 'Companies list', 'Home']);
    await setValue(home, HOME_PAGE);
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({ body: { homePageId: HOME_PAGE } });
    await setValue(home, COMPANIES_PAGE);
    await settle();
    expect(roleOf(source, SALES)).toMatchObject({ body: { homePageId: COMPANIES_PAGE } });
    await setValue(home, '');
    await settle();
    expect(roleOf(source, SALES)?.body).not.toHaveProperty('homePageId');
  });
});

describe("Copy this role's app", () => {
  const dialog = () => document.querySelector('[data-slot="role-copy"]') as HTMLElement;
  const pageOp = (n: number): DraftOp => ({
    op: 'add',
    object: {
      id: `0190f500-0000-7000-8000-${String(n).padStart(12, '0')}`,
      kind: 'page',
      key: `x_bulk_${n}`,
      body: {
        title: { en: `Bulk ${n}` },
        params: [],
        vars: [],
        roles: [SALES],
        root: {
          id: `0190f500-0000-7000-9000-${String(n).padStart(12, '0')}`,
          type: 'text',
          v: 1,
          settings: {},
        },
      },
    },
  });
  /** A tenant with `n` pages limited to sales, added in the draft before the editor opens. */
  async function seeded(n: number, features = APPS) {
    const source = memorySource();
    for (let from = 0; from < n; from += 100) {
      const ops = Array.from({ length: Math.min(100, n - from) }, (_, i) => pageOp(from + i));
      await source.apply(source.state(), ops);
    }
    const opened = await openSection('Roles', source, features);
    view = opened.view;
    await click(roleButton(opened.host, 'sales'));
    return opened;
  }
  const fillAndCopy = async (name: string) => {
    await setValue(dialog().querySelector('input[aria-label="Text in en"]'), name);
    await click(named(dialog(), 'Copy the app'));
    await settle();
  };

  it('copies the role and opens its pages to the new role', async () => {
    const { host, source } = await seeded(3);
    const before = source.calls.length;
    await click(named(host, "Copy this role's app"));
    expect(dialog().getAttribute('role')).toBe('dialog');
    expect(dialog().textContent).toContain('3 pages and navigation items are opened');
    expect(dialog().textContent).toContain('4 changes in 1 batches');
    expect((named(dialog(), 'Copy the app') as HTMLButtonElement).disabled).toBe(true);
    await fillAndCopy('Sales Berlin');
    expect(source.calls.length).toBe(before + 1);
    const made = live(source).find((o) => o.kind === 'role' && o.key === 'x_sales_berlin');
    expect(made).toBeDefined();
    const pages = live(source).filter((o) => o.kind === 'page' && o.key.startsWith('x_bulk_'));
    expect(pages).toHaveLength(3);
    for (const p of pages) expect(p.body).toMatchObject({ roles: [SALES, made?.id] });
    expect(dialog()).toBeNull();
    // The new role is the one open.
    expect(host.querySelector('[data-slot="role-work"]')?.getAttribute('data-role-key')).toBe(
      'x_sales_berlin',
    );
  });

  it('sends batches of at most 200 and stops at a refused batch, saying what was applied', async () => {
    const { host, source } = await seeded(250);
    const sizes: number[] = [];
    const real = source.apply.bind(source);
    source.apply = async (state, ops) => {
      sizes.push(ops.length);
      if (sizes.length === 2) throw new Error('refused');
      return real(state, ops);
    };
    await click(named(host, "Copy this role's app"));
    expect(dialog().textContent).toContain('251 changes in 2 batches');
    await fillAndCopy('Sales Berlin');
    expect(sizes).toEqual([200, 51]);
    const stopped = dialog().querySelector('[data-slot="role-copy-stopped"]');
    expect(stopped?.getAttribute('role')).toBe('alert');
    expect(stopped?.textContent).toContain('200 of 251 changes were applied');
    // The role is there with the pages of the first batch; the dialog stays for a new try.
    expect(live(source).some((o) => o.kind === 'role' && o.key === 'x_sales_berlin')).toBe(true);
    const done = live(source).filter(
      (o) => o.kind === 'page' && (o.body as { roles?: string[] }).roles?.length === 2,
    );
    expect(done).toHaveLength(199);
    // A new try sends what is missing and adds no second role.
    sizes.length = 0;
    await click(named(dialog(), 'Copy the app'));
    await settle();
    expect(sizes).toEqual([51]);
    expect(
      live(source).filter((o) => o.kind === 'role' && o.key.startsWith('x_sales_')),
    ).toHaveLength(1);
    expect(dialog()).toBeNull();
  });

  it('says so when the first batch is refused, and applies nothing', async () => {
    const { host, source } = await seeded(2);
    const before = live(source).length;
    source.refuse = true;
    await click(named(host, "Copy this role's app"));
    await fillAndCopy('Sales Berlin');
    expect(dialog().querySelector('[data-slot="role-copy-stopped"]')?.textContent).toContain(
      'refused the changes',
    );
    expect(live(source)).toHaveLength(before);
  });

  it('offers the reduced form without the feature: no home page, no order, no blocks', async () => {
    const { host, source } = await seeded(1, ['core', 'builder']);
    await click(named(host, "Copy this role's app"));
    expect(dialog().textContent).toContain('Your plan does not include roles per block');
    await fillAndCopy('Sales Berlin');
    const made = live(source).find((o) => o.kind === 'role' && o.key === 'x_sales_berlin');
    expect(made?.body).not.toHaveProperty('homePageId');
    expect(made?.body).not.toHaveProperty('order');
  });

  it('holds the role alone for a user who may not edit pages', async () => {
    const grants = { ...allGrants(), 'config.edit.pages': false };
    const source = memorySource(grants);
    const opened = await openSection('Roles', source, APPS);
    view = opened.view;
    await click(roleButton(opened.host, 'sales'));
    await click(named(opened.host, "Copy this role's app"));
    expect(dialog().textContent).toContain('You may not edit pages and navigation');
    await fillAndCopy('Sales Berlin');
    expect(source.calls.at(-1)).toHaveLength(1);
  });

  describe('of a role whose rules need a key', () => {
    const UNITS = {
      allow: true,
      when: {
        v: 1,
        root: { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
      },
    };
    const rules = { read: UNITS, tags: { personal: 'hidden' } };
    async function openCopy(typeRule: unknown, features: string[], role = {}) {
      const source = await ruleSource(typeRule);
      await inDraft(source, { role });
      const opened = await openSection('Roles', source, ['core', 'builder', ...features]);
      view = opened.view;
      await openRuleRole(opened.host);
      const button = named(opened.host, "Copy this role's app") as HTMLButtonElement;
      const why = opened.host.querySelector('[data-slot="role-copy-missing"]');
      return { ...opened, button, why };
    }

    it('copies all of them with both keys', async () => {
      const tagRules = { secret: 'readonly' };
      const { source, button, why } = await openCopy(rules, ['access.rules', 'access.tags'], {
        tagRules,
      });
      expect(why).toBeNull();
      await click(button);
      await fillAndCopy('Second');
      const made = live(source).find((o) => o.kind === 'role' && o.key === 'x_second');
      expect(made?.body).toMatchObject({ rules: { [TYPE_ID]: rules }, tagRules });
    });

    it.each([
      ['access.tags', ['access.rules'], 'This role has tag rules', 'by unit'],
      ['access.rules', ['access.tags'], 'This role has rules by unit', 'has tag rules'],
    ])('is off without %s, and says why before the copy', async (_key, on, says, not) => {
      const { source, button, why } = await openCopy(rules, on);
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-describedby')).toBe(why?.id);
      expect(why?.textContent).toContain(says);
      expect(why?.textContent).not.toContain(not);
      await click(button);
      expect(dialog()).toBeNull();
      expect(source.calls).toEqual([]);
    });

    it('is off for tag rules of the whole role, and for a named action by unit', async () => {
      const whole = await openCopy({ read: { allow: true } }, [], {
        tagRules: { personal: 'hidden' },
      });
      expect(whole.button.disabled).toBe(true);
      whole.view.unmount();
      const action = await openCopy({ actions: { export: UNITS } }, []);
      expect(action.why?.textContent).toContain('This role has rules by unit');
    });

    it('stays on without a key that the role does not need, and for a portal role', async () => {
      const plain = await openCopy({ read: { allow: true, when: OWN_RECORDS } }, []);
      expect(plain.button.disabled).toBe(false);
      plain.view.unmount();
      const portal = await openCopy({ read: UNITS }, ['portal'], { audience: 'portal' });
      expect(portal.button.disabled).toBe(false);
    });

    it('says in words that a key went off while the dialog was open', async () => {
      const { host, source, button } = await openCopy(rules, ['access.rules', 'access.tags']);
      await click(button);
      source.apply = async () => {
        const issues = [{ path: 'ops.0', code: 'feature_off', message: 'access.tags' }];
        throw Object.assign(new Error('refused'), { code: 'VALIDATION', data: { issues } });
      };
      await fillAndCopy('Second');
      const stopped = dialog().querySelector('[data-slot="role-copy-stopped"]')?.textContent;
      expect(stopped).toContain('Your plan no longer includes tag rules');
      expect(`${stopped}${host.textContent}`).not.toContain('access.tags');
    });
  });
});
