// A role condition offers no field calculated when shown: no condition can read it.
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  COMPANY,
  live,
  memorySource,
  NAME_FIELD,
  openSection,
  roleButton,
  SALES,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => view?.unmount());

describe('the fields of a role condition', () => {
  it('QU05.33 leaves out a field calculated when shown, and offers one calculated when saved', async () => {
    const source = memorySource();
    const [shownNow, stored] = [newId(), newId()];
    const add = (id: string, key: string, computed: { formula: string; stored?: boolean }) => ({
      op: 'add' as const,
      object: {
        id,
        kind: 'field' as const,
        key,
        body: { typeId: COMPANY, type: 'date' as const, name: { en: key }, order: 50, computed },
      },
    });
    await source.apply(await source.load(), [
      add(shownNow, 'x_shown_now', { formula: 'TODAY()' }),
      add(stored, 'x_stored', { formula: 'DATE(2026, 1, 1)', stored: true }),
    ]);
    const opened = await openSection('Roles', source);
    view = opened.view;
    await click(roleButton(opened.host, 'sales'));
    await setValue(select(opened.host, 'Read: Companies'), 'condition');
    await settle();
    const editor = () => opened.host.querySelector('[data-slot="condition-editor"]') as HTMLElement;
    await click(editor().querySelector('.ruleGroup-addRule'));
    await settle();
    const offered = [...editor().querySelectorAll('select.rule-fields option')].map((o) =>
      o.getAttribute('value'),
    );
    expect(offered).toContain(NAME_FIELD);
    expect(offered).toContain(stored);
    expect(offered).not.toContain(shownNow);
  });

  it('QU05.33 a stored condition on such a field is kept as it is, in words that name the field', async () => {
    const source = memorySource();
    const shownNow = newId();
    const when = {
      v: 1,
      root: { op: 'lt', left: { field: shownNow }, right: { value: '2026-01-01' } },
    };
    const role = () =>
      live(source).find((o) => o.id === SALES)?.body as { rules: Record<string, unknown> };
    await source.apply(await source.load(), [
      {
        op: 'add',
        object: {
          id: shownNow,
          kind: 'field',
          key: 'x_shown_now',
          body: {
            typeId: COMPANY,
            type: 'date',
            name: { en: 'Shown now' },
            order: 50,
            computed: { formula: 'TODAY()' },
          },
        },
      },
    ]);
    await source.apply(await source.load(), [
      {
        op: 'update',
        id: SALES,
        body: { ...role(), rules: { [COMPANY]: { read: { allow: true, when } } } },
      } as never,
    ]);
    const opened = await openSection('Roles', source);
    view = opened.view;
    await click(roleButton(opened.host, 'sales'));
    const kept = () =>
      opened.host.querySelector(
        '[data-type-key="company"] [data-action="read"] [data-slot="role-kept"]',
      )?.textContent;
    expect(kept()).toContain('Shown now');
    // Another part of the role is saved: the condition goes with it unchanged.
    await click(opened.host.querySelector('[data-slot="role-grants"] input'));
    await settle();
    expect(role().rules[COMPANY]).toEqual({ read: { allow: true, when } });
    expect(kept()).toContain('Shown now');
  });
});
