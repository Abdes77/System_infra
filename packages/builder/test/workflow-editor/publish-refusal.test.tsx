// A refused publish or rollback (TUI04S09b): one card per workflow with its problem in words and
// the way to its page, the rest in the builder's own line, each problem said once.

import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ConfigObject } from '@erp/config';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allGrants, Builder, type BuilderApi } from '../../src/index.tsx';
import type { VersionEntry } from '../../src/source.ts';
import {
  dialog,
  FEATURES,
  ORDERS,
  object,
  openBuilder,
  ordersBody,
  pressed,
} from '../datasource-editor/helpers.tsx';
import { click, type Mounted, mount } from '../forms/helpers.tsx';
import {
  ALL_FEATURES,
  button,
  DEAL,
  EVERY_MONDAY,
  FOUR,
  focused,
  memorySource,
  ON_DEAL,
  type OpenOptions,
  openMenu,
  openWorkflows,
  press,
  SALES,
  type Source,
  STAGE,
  STEP,
  settle,
  setWidth,
  TITLE,
} from './helpers.tsx';
import { appears, sectionTab } from './wait.ts';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

const HIDDEN = '0190f300-0000-7000-8000-0000000000ee';
const refusal = (...issues: { path: string; code: string; message?: unknown }[]) =>
  Object.assign(new Error('Validation failed'), {
    code: 'VALIDATION',
    data: {
      issues: issues.map((i) =>
        i.message === undefined ? i : { ...i, message: JSON.stringify(i.message) },
      ),
    },
  });
const at = (id: string, code: string, message?: unknown) =>
  message === undefined
    ? { path: `objects.${id}`, code }
    : { path: `objects.${id}`, code, message };

const EIGHT = [
  { kind: 'grant', grant: 'manageMembers' },
  { kind: 'action', typeId: DEAL, action: 'delete' },
  { kind: 'hidden', typeId: DEAL, fieldId: TITLE },
  { kind: 'hidden', typeId: DEAL, fieldId: HIDDEN, action: 'update' },
  { kind: 'readonly', typeId: HIDDEN, fieldId: HIDDEN },
  { step: STEP, action: 'create' },
  { step: STEP, field: STAGE },
  { path: `steps.${STEP}.body.en`, typeId: DEAL, field: 'updatedBy' },
  { path: 'trigger.when' },
];

const q = (host: ParentNode, slot: string) =>
  host.querySelector<HTMLElement>(`[data-slot="${slot}"]`);
const all = (host: ParentNode, slot: string) => [
  ...host.querySelectorAll<HTMLElement>(`[data-slot="${slot}"]`),
];

/** Opens the draft by a change, then publishes and is refused with `error`. */
async function publishRefused(
  error: unknown,
  source: Source = memorySource(),
  asMember: Pick<OpenOptions, 'resolved' | 'formulas'> = {},
) {
  const opened = await openWorkflows({ source, ...asMember });
  view = opened.view;
  await press((await openMenu(opened.host, 'a_deal'))('Turn off'), 'Enter');
  source.publish = vi.fn(async () => {
    throw error;
  });
  await click(button('Publish', opened.host));
  await settle();
  return opened;
}

describe('a refused publish', () => {
  it('says each missing right in words, by name, and no path, code or id', async () => {
    const { host } = await publishRefused(refusal(at(ON_DEAL, 'run_as_exceeds', EIGHT)));
    const items = [...(q(host, 'missing-rights') as HTMLElement).querySelectorAll('li')].map(
      (li) => li.textContent,
    );
    expect(items).toEqual([
      'The permission “Manage members”',
      'To delete records of “Deal”',
      'To see the field “Title” of “Deal”',
      'To see something you may not see of “Deal”, which decides which records the role may change',
      'To change something you may not see of something you may not see',
      'To create records without any condition, in the step “Wait”',
      'To write the field “Stage”, in the step “Wait”',
      'To read who saved the record of every record of “Deal”, in the step “Wait”',
      'To read on every record something you may not see, in what starts it',
    ]);
    const said = (q(host, 'publish-refusal') as HTMLElement).textContent ?? '';
    for (const part of ['objects.', 'steps.', 'trigger.', 'run_as', '0190f300', 'updatedBy']) {
      expect(said).not.toContain(part);
    }
    expect(q(host, 'builder-error')).toBeNull();
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('says what every record has by its words, not as something hidden', async () => {
    const { host } = await publishRefused(
      refusal(
        at(ON_DEAL, 'run_as_exceeds', [
          { kind: 'hidden', typeId: DEAL, fieldId: 'ownerId', action: 'read' },
          ...Object.keys(SYSTEM_FIELDS).map((field) => ({
            path: 'trigger.when',
            typeId: DEAL,
            field,
          })),
        ]),
      ),
    );
    const items = [...(q(host, 'missing-rights') as HTMLElement).querySelectorAll('li')].map(
      (li) => li.textContent,
    );
    expect(items[0]).toBe(
      'To see who owns the record of “Deal”, which decides which records the role may read',
    );
    expect(items).toContain(
      'To read who owns the record of every record of “Deal”, in what starts it',
    );
    expect(items).toHaveLength(1 + Object.keys(SYSTEM_FIELDS).length);
    expect(items.join()).not.toContain('something you may not see');
    expect(items.join()).not.toContain('right.system');
  });

  it('says two workflows in cards, a role in its list and another object’s problem in the line, each once', async () => {
    const { host } = await publishRefused(
      refusal(
        at(ON_DEAL, 'invalid_formula', [{ path: 'trigger.when', code: 'unknown_name' }]),
        at(ON_DEAL, 'run_as_exceeds', [{ kind: 'grant', grant: 'customize' }]),
        at(EVERY_MONDAY, 'missing_ref', ['trigger.typeId']),
        at(SALES, 'exceeds_own_rights'),
        at(TITLE, 'invalid_formula'),
      ),
    );
    const cards = all(host, 'refused-workflow');
    expect(cards.map((c) => c.querySelector('h3')?.textContent)).toEqual([
      'Tell sales',
      'Weekly summary',
    ]);
    expect(cards[0]?.textContent).toContain('A formula in it does not work');
    expect(cards[0]?.textContent).toContain('Look in what starts it.');
    expect(cards[0]?.textContent).toContain('The permission “Customize”');
    expect(cards[1]?.textContent).toContain('no longer exists, or you may not see it');
    const line = q(host, 'builder-error')?.textContent ?? '';
    expect(line).toContain(`objects.${TITLE}: invalid_formula`);
    expect(line).not.toContain(SALES);
    expect(line).not.toContain('This goes beyond your own permissions');
    expect(q(host, 'roles-refused')?.textContent).toBe('1 role was refusedOpen Sales');
    expect(line).not.toContain(ON_DEAL);
    expect(line).not.toContain(EVERY_MONDAY);
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('draws the line for another object’s problem alone, also in the workflows section', async () => {
    const { host } = await publishRefused(refusal(at(TITLE, 'invalid_formula')));
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'builder-error')?.textContent).toContain('invalid_formula');
    expect(q(host, 'roles-refused')).toBeNull();
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('draws the list for a role’s problem alone, also in the workflows section', async () => {
    const { host } = await publishRefused(refusal(at(SALES, 'exceeds_own_rights')));
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'roles-refused')?.textContent).toBe('1 role was refusedOpen Sales');
    expect(q(host, 'builder-error')).toBeNull();
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('names a role the draft no longer has in the list too, with no note in the workflows section', async () => {
    const removed = '0190f300-0000-7000-8000-00000000f001';
    const { host } = await publishRefused(
      refusal(at(ON_DEAL, 'run_as_exceeds'), at(removed, 'exceeds_own_rights')),
      memorySource(),
      {
        resolved: vi.fn(async () => ({
          version: 1,
          config: {
            recordTypes: [],
            roles: [{ id: removed, key: 'buyers', name: { en: 'Buyers' } }],
          },
        })),
      },
    );
    await settle(50);
    expect(all(host, 'refused-workflow')).toHaveLength(1);
    expect(q(host, 'roles-refused')?.textContent).toContain('Buyers (removed): ');
    expect(host.textContent).not.toContain(removed);
    expect(q(host, 'builder-error')).toBeNull();
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('says the limit of workflows that may be on', async () => {
    const { host } = await publishRefused(
      refusal({ path: 'objects', code: 'too_many_active', message: 'workflows.active' }),
    );
    expect(q(host, 'refusal-too-many')?.textContent).toContain('a limit on how many may be on');
    expect(q(host, 'publish-refusal')?.textContent).not.toContain('workflows.active');
    expect(q(host, 'builder-error')).toBeNull();
    expect(all(host, 'refused-workflow')).toHaveLength(0);
  });

  it('says a general sentence for what cannot be read', async () => {
    const { host } = await publishRefused(
      refusal({ path: `objects.${ON_DEAL}`, code: 'run_as_exceeds', message: 'x' }),
    );
    expect(q(host, 'refused-workflow')?.textContent).toContain(
      'Not all of what is wrong can be shown here.',
    );
  });

  it('is announced, takes the focus, and leads to the workflow by keyboard from any section', async () => {
    const source = memorySource();
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    await click(button('Data', host));
    await settle();
    source.publish = vi.fn(async () => {
      throw refusal(at(EVERY_MONDAY, 'run_as_exceeds'));
    });
    await click(button('Publish', host));
    await settle();
    const alert = q(host, 'publish-refusal') as HTMLElement;
    expect(alert.getAttribute('role')).toBe('alert');
    expect(focused()).toBe(alert.querySelector('h2'));

    const open = () => button('Open the workflow Weekly summary', host);
    await press(open(), 'Enter');
    await appears(() => q(host, 'workflow-page'), 'no page of a workflow');
    await settle();
    const title = () => q(host, 'workflow-page')?.querySelector('h2');
    expect(title()?.textContent).toBe('Weekly summary');
    expect(focused()).toBe(title());
    // Pressed again while the page is open: its name takes the focus.
    await press(open(), 'Enter');
    expect(focused()).toBe(title());
    // The open page stays across another section.
    await click(button('Data', host));
    await settle();
    await click(button('Workflows', host));
    await settle();
    expect(title()?.textContent).toBe('Weekly summary');
  });

  it('is kept by a reload and goes with the next success', async () => {
    const source = memorySource();
    const { host } = await publishRefused(refusal(at(ON_DEAL, 'run_as_exceeds')), source);
    expect(source.load).toHaveBeenCalled();
    await click(button('Data', host));
    await settle();
    expect(all(host, 'refused-workflow')).toHaveLength(1);
    source.publish = vi.fn(async () => undefined);
    await click(button('Publish', host));
    await settle();
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'builder-error')).toBeNull();
  });

  it('is shown in "Versions" too where the document has no version history (a template)', async () => {
    const { host } = await publishRefused(refusal(at(ON_DEAL, 'missing_ref')));
    await click(button('Versions', host));
    await settle();
    expect(q(host, 'versions-none')).not.toBeNull();
    expect(all(host, 'refused-workflow')).toHaveLength(1);
    // Refused while that section is open: the only place that says it.
    await click(button('Publish', host));
    await settle();
    expect(all(host, 'refused-workflow')).toHaveLength(1);
    expect(q(host, 'builder-error')).toBeNull();
  });

  it('says nothing old while the draft is loaded after a publish that succeeds', async () => {
    const source = memorySource();
    const { host } = await publishRefused(
      refusal(at(SALES, 'exceeds_own_rights'), at(TITLE, 'invalid_formula')),
      source,
    );
    expect(q(host, 'builder-error')).not.toBeNull();
    expect(q(host, 'roles-refused')).not.toBeNull();
    source.publish = vi.fn(async () => undefined);
    const { load } = source;
    let answer = () => {};
    source.load = vi.fn(async () => {
      await new Promise<void>((done) => {
        answer = done;
      });
      return load();
    });
    await click(button('Publish', host));
    await settle();
    expect(source.load).toHaveBeenCalledTimes(1);
    expect(q(host, 'workflow-refused')).toBeNull();
    expect(q(host, 'builder-error')).toBeNull();
    expect(q(host, 'roles-refused')).toBeNull();
    await act(async () => answer());
    await settle();
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('has no card for a data source its own editor was refused, though the refusal names a workflow', async () => {
    const own = [
      object(ORDERS, 'data_source', 'x_orders', ordersBody),
      { ...(FOUR[0] as (typeof FOUR)[number]), kind: 'workflow', rev: 1 } as ConfigObject,
    ];
    const opened = await openBuilder({ own, features: [...FEATURES, 'workflows.core'] });
    view = opened.view;
    const { host, source } = opened;
    await pressed('Delete Orders');
    source.refusal = refusal(at(ON_DEAL, 'run_as_exceeds'));
    await pressed('Delete', dialog() as HTMLElement);
    // The editor says it in its question, which stays open.
    expect(dialog()?.textContent).toContain('The change could not be saved. Try again.');
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'builder-error')).toBeNull();
    await click(opened.tab('Workflows'));
    await appears(() => q(host, 'workflows'), 'no list of workflows');
    await settle();
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('says a function that is off in the card, and a field’s old type in the line, with no note beside them', async () => {
    const source = memorySource();
    const { host } = await publishRefused(
      refusal(at(ON_DEAL, 'feature_off', 'workflows.schedule')),
      source,
    );
    expect(q(host, 'refused-workflow')?.textContent).toContain('switched off');
    expect(q(host, 'builder-error')).toBeNull();
    expect(q(host, 'workflow-refused')).toBeNull();

    source.publish = vi.fn(async () => {
      throw refusal(at(TITLE, 'type_changed'));
    });
    await click(button('Publish', host));
    await settle();
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'builder-error')?.textContent).toContain(`objects.${TITLE}: type_changed`);
    expect(q(host, 'workflow-refused')).toBeNull();
  });

  it('offers no way to the workflow to who may publish but not edit workflows', async () => {
    const grants = { ...allGrants(), 'config.edit.workflows': false };
    const source = memorySource({ grants });
    // Somebody else's change is in the draft.
    const load = source.load;
    source.load = vi.fn(async () => ({ ...(await load()), open: true }));
    source.publish = vi.fn(async () => {
      throw refusal(at(ON_DEAL, 'run_as_exceeds', [{ kind: 'grant', grant: 'customize' }]));
    });
    const registry = createRegistry();
    registerStandardBlocks(registry);
    const api = {
      me: { get: vi.fn(async () => ({ features: ALL_FEATURES, stage: 'ok' })) },
      builder: {},
    } as unknown as BuilderApi;
    view = mount();
    const { host } = view;
    await view.render(<Builder api={api} registry={registry} source={source} />);
    const publish = () =>
      [...host.querySelectorAll('button')].find((b) => b.textContent === 'Publish');
    await click(await appears(publish, 'no button "Publish"'));
    await settle();
    const card = q(host, 'refused-workflow');
    expect(card?.textContent).toContain('Tell sales');
    expect(card?.textContent).toContain('The permission “Customize”');
    expect(card?.querySelector('button')).toBeNull();
  });

  it('wraps a long name at 390 px', async () => {
    setWidth(390);
    const { host } = await publishRefused(refusal(at(ON_DEAL, 'run_as_exceeds', EIGHT)));
    const card = q(host, 'refused-workflow') as HTMLElement;
    expect(card.className).toContain('min-w-0');
    expect(
      q(host, 'publish-refusal')?.querySelector('[data-slot="alert-description"]')?.className,
    ).toContain('break-words');
  });
});

const withVersions = (source: Source, list: VersionEntry[]) =>
  Object.assign(source, {
    versions: vi.fn(async () => structuredClone(list)),
    rollback: vi.fn(async () => undefined),
  });

describe('a refused publish names only what this person may see (TUI04S17)', () => {
  const MISSING = [
    { kind: 'action', typeId: DEAL, action: 'delete' },
    { kind: 'hidden', typeId: DEAL, fieldId: STAGE },
    { kind: 'readonly', typeId: DEAL, fieldId: TITLE },
    { step: STEP, field: STAGE },
  ];
  const refused = refusal(at(ON_DEAL, 'run_as_exceeds', MISSING));
  /** `config.resolved` of a member who reads deals with these fields; null: reads none. */
  const seeing = (fields: string[] | null) =>
    vi.fn(async () => ({
      version: 1,
      config: {
        recordTypes: fields
          ? [{ id: DEAL, access: { read: { allow: true } }, fields: fields.map((id) => ({ id })) }]
          : [],
      },
    }));
  const rights = (host: ParentNode) =>
    [...(q(host, 'missing-rights')?.querySelectorAll('li') ?? [])].map((li) => li.textContent);

  it('says "something you may not see" for the field that is hidden from him, and names the others', async () => {
    const { host } = await publishRefused(refused, memorySource(), { resolved: seeing([TITLE]) });
    await appears(() => rights(host)[2]?.includes('Title'), 'the field he sees has no name');
    expect(rights(host)).toEqual([
      'To delete records of “Deal”',
      'To see something you may not see of “Deal”',
      'To change the field “Title” of “Deal”',
      'To write something you may not see, in the step “Wait”',
    ]);
    expect(q(host, 'publish-refusal')?.textContent).not.toContain('Stage');
  });

  it('names no record type he may not read, nor its fields', async () => {
    const resolved = seeing(null);
    const { host } = await publishRefused(refused, memorySource(), { resolved });
    await settle(50);
    expect(resolved).toHaveBeenCalled();
    const said = rights(host).join(' ');
    expect(said).toContain('To delete records of something you may not see');
    for (const name of ['Deal', 'Stage', 'Title', DEAL, STAGE]) expect(said).not.toContain(name);
  });

  it('names nothing before it is known, nor after no answer', async () => {
    const { host } = await publishRefused(refused, memorySource(), {
      resolved: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    });
    await settle(50);
    expect(rights(host)).toHaveLength(4);
    for (const name of ['Deal', 'Stage', 'Title']) {
      expect(rights(host).join(' ')).not.toContain(name);
    }
  });

  it('asks nothing more for a refusal without a record type, once for one with it', async () => {
    const resolved = seeing([TITLE]);
    const { host, source } = await publishRefused(
      refusal(at(ON_DEAL, 'run_as_exceeds', [{ kind: 'grant', grant: 'manageMembers' }])),
      memorySource(),
      { resolved },
    );
    expect(rights(host)).toEqual(['The permission “Manage members”']);
    // What the list of workflows asked for, as it opened.
    const before = resolved.mock.calls.length;
    const again = async (error: unknown) => {
      source.publish = vi.fn(async () => {
        throw error;
      });
      await click(button('Publish', host));
      await settle(50);
    };
    await again(refusal({ path: 'objects', code: 'too_many_active' }));
    expect(q(host, 'refusal-too-many')).not.toBeNull();
    expect(resolved).toHaveBeenCalledTimes(before);
    await again(refused);
    expect(rights(host)).toHaveLength(4);
    expect(resolved).toHaveBeenCalledTimes(before + 1);
  });

  it('asks anew at each refusal, and names nothing of the one before until it is answered', async () => {
    let sees = true;
    let held: Promise<void> | undefined;
    const answers = { yes: seeing([TITLE, STAGE]), no: seeing(null) };
    const resolved = vi.fn(async () => {
      await held;
      return sees ? answers.yes() : answers.no();
    });
    const source = memorySource();
    const opened = await openWorkflows({ source, resolved });
    view = opened.view;
    const { host } = opened;
    await press((await openMenu(host, 'a_deal'))('Turn off'), 'Enter');
    // Away from the list, whose menu takes the focus back when it closes.
    await click(button('Data', host));
    await settle();
    source.publish = vi.fn(async () => {
      throw refusal(at(ON_DEAL, 'run_as_exceeds', MISSING));
    });
    await click(button('Publish', host));
    await appears(() => rights(host)[1]?.includes('Stage') || null, 'no names for who sees them');
    const heading = () => q(host, 'publish-refusal')?.querySelector<HTMLElement>('h2');
    expect(focused()).toBe(heading());

    // Drawn again with the same list, in another section: nothing is asked and nothing announced.
    const before = resolved.mock.calls.length;
    const tab = await sectionTab(host, 'Pages');
    await act(async () => {
      tab.focus();
      tab.click();
    });
    await settle(50);
    expect(rights(host)[1]).toContain('Stage');
    expect(resolved).toHaveBeenCalledTimes(before);
    expect(focused()).toBe(tab);

    // His right to read deals is taken away, and the same publish is refused once more.
    sees = false;
    let release = () => {};
    held = new Promise((answered) => {
      release = answered;
    });
    await click(button('Publish', host));
    await settle(50);
    expect(resolved).toHaveBeenCalledTimes(before + 1);
    const unnamed = () => {
      expect(rights(host)).toHaveLength(4);
      for (const name of ['Deal', 'Stage', 'Title']) {
        expect(rights(host).join(' ')).not.toContain(name);
      }
    };
    unnamed();
    // Announced once more, for the new refusal; the answer does not take the focus again.
    expect(focused()).toBe(heading());
    act(() => tab.focus());
    release();
    await settle(50);
    unnamed();
    expect(focused()).toBe(tab);
    expect(resolved).toHaveBeenCalledTimes(before + 1);
  });
});

describe('a refused rollback', () => {
  const versions = [2, 1].map((version) => ({
    version,
    source: 'publish' as const,
    note: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: null,
    author: null,
  }));
  const rollBack = async (host: HTMLElement) => {
    await click(host.querySelector('[aria-label="Roll back to version 1"]'));
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
  };

  it('has the same cards, the rest in its line, and nothing after it succeeds', async () => {
    const source = withVersions(memorySource(), versions);
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    await click(button('Versions', host));
    await settle();
    source.rollback.mockRejectedValueOnce(
      refusal(at(ON_DEAL, 'feature_off', 'workflows.schedule')),
    );
    await rollBack(host);
    expect(all(host, 'publish-refusal')).toHaveLength(1);
    expect(q(host, 'refused-workflow')?.textContent).toContain('switched off');
    expect(q(host, 'publish-refusal')?.textContent).not.toContain('workflows.schedule');
    expect(focused()).toBe(q(host, 'publish-refusal')?.querySelector('h2'));
    expect(q(host, 'versions-error')).toBeNull();
    expect(q(host, 'rollback-confirm')).not.toBeNull();

    source.rollback.mockRejectedValueOnce(
      refusal(
        at(ON_DEAL, 'run_as_exceeds'),
        at(SALES, 'exceeds_own_rights'),
        at(TITLE, 'invalid_formula'),
      ),
    );
    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
    expect(all(host, 'refused-workflow')).toHaveLength(1);
    expect(q(host, 'versions-error')?.textContent).toContain(`objects.${TITLE}`);
    expect(q(host, 'versions-error')?.textContent).not.toContain(ON_DEAL);
    expect(q(host, 'versions-error')?.textContent).not.toContain(SALES);
    expect(q(host, 'versions-refused')?.textContent).toContain('1 role was refusedSales: ');

    await click(
      [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
    );
    await settle();
    expect(q(host, 'publish-refusal')).toBeNull();
    expect(q(host, 'versions-error')).toBeNull();
    expect(q(host, 'versions-refused')).toBeNull();
    expect(q(host, 'versions-done')).not.toBeNull();
  });

  it('after a refused publish shows its cards once, and they go with a rollback that succeeds', async () => {
    const source = withVersions(memorySource(), versions);
    const { host } = await publishRefused(refusal(at(ON_DEAL, 'run_as_exceeds')), source);
    await click(button('Versions', host));
    await settle();
    expect(all(host, 'publish-refusal')).toHaveLength(1);
    await rollBack(host);
    expect(q(host, 'publish-refusal')).toBeNull();
    await click(button('Workflows', host));
    await settle();
    expect(q(host, 'publish-refusal')).toBeNull();
  });

  it('goes, its line too, with a publish or a discard that succeeds after it', async () => {
    const source = withVersions(memorySource(), versions);
    // As the server does: each of the two gives the draft another number.
    let done = 0;
    const { load } = source;
    source.load = vi.fn(async () => {
      const state = await load();
      return { ...state, open: true, rev: state.rev + done };
    });
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    await click(button('Versions', host));
    await settle();
    source.publish = vi.fn(async () => {
      done += 1;
    });
    source.discard = vi.fn(async () => {
      done += 1;
      return source.load();
    });
    for (const press of ['Publish', 'Discard draft']) {
      source.rollback.mockRejectedValueOnce(
        refusal(
          at(ON_DEAL, 'run_as_exceeds'),
          at(SALES, 'exceeds_own_rights'),
          at(TITLE, 'invalid_formula'),
        ),
      );
      const open = host.querySelector('[data-slot="rollback-confirm"]') !== null;
      if (open) await click(button('Cancel', host));
      await rollBack(host);
      expect(all(host, 'refused-workflow')).toHaveLength(1);
      expect(q(host, 'versions-error')).not.toBeNull();
      expect(q(host, 'versions-refused')).not.toBeNull();
      await click(button(press, host));
      await settle();
      expect(q(host, 'publish-refusal'), press).toBeNull();
      expect(q(host, 'versions-error'), press).toBeNull();
      expect(q(host, 'versions-refused'), press).toBeNull();
    }
  });

  it('leaves no line of its own beside the refusal of a later publish', async () => {
    const source = withVersions(memorySource(), versions);
    const { host } = await publishRefused(refusal(at(ON_DEAL, 'run_as_exceeds')), source);
    await click(button('Versions', host));
    await settle();
    const both = () => refusal(at(SALES, 'exceeds_own_rights'), at(TITLE, 'invalid_formula'));
    source.rollback.mockRejectedValueOnce(both());
    await rollBack(host);
    expect(q(host, 'versions-error')).not.toBeNull();
    expect(q(host, 'versions-refused')).not.toBeNull();
    source.publish = vi.fn(async () => {
      throw both();
    });
    await click(button('Publish', host));
    await settle();
    expect(q(host, 'builder-error')?.textContent).toContain(`objects.${TITLE}`);
    expect(q(host, 'roles-refused')?.textContent).toBe('1 role was refusedOpen Sales');
    expect(q(host, 'versions-error')).toBeNull();
    expect(q(host, 'versions-refused')).toBeNull();
    expect(q(host, 'publish-refusal')).toBeNull();
  });

  it('is announced, and leads from "Versions" to the workflow by keyboard', async () => {
    const source = withVersions(memorySource(), versions);
    const opened = await openWorkflows({ source });
    view = opened.view;
    const host = opened.host;
    await click(button('Versions', host));
    await settle();
    source.rollback.mockRejectedValueOnce(refusal(at(EVERY_MONDAY, 'run_as_exceeds')));
    await rollBack(host);
    expect(q(host, 'publish-refusal')?.getAttribute('role')).toBe('alert');
    await press(button('Open the workflow Weekly summary', host), 'Enter');
    await appears(() => q(host, 'workflow-page'), 'no page of a workflow');
    await settle();
    const title = q(host, 'workflow-page')?.querySelector('h2');
    expect(title?.textContent).toBe('Weekly summary');
    expect(focused()).toBe(title);
  });
});
