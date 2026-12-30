// KU2a: opening a stored condition hands nothing on, and neither does a new render or another
// language. What the lines cannot show stays as it is until a person acts.

import { parseRoleCondition } from '@erp/config';
import type { Expr } from '@erp/records/expr';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { i18n } from '../forms/helpers.tsx';
import { BRANCH, FIELDS, KEPT_CASES, OPEN, STATUS, TITLE } from './cases.ts';
import { all, byText, click, names, type Shown, setValue, show } from './kit.tsx';

let shown: Shown;
afterEach(async () => {
  shown?.view.unmount();
  await i18n.changeLanguage('en');
});

const kept = () => shown.view.host.querySelector('[data-slot="condition-kept"]');

describe('opening a stored condition', () => {
  it('has at least 40 cases', () => expect(KEPT_CASES.length).toBeGreaterThanOrEqual(40));

  for (const c of KEPT_CASES) {
    it(`hands nothing on: ${c.name}`, async () => {
      const value = c.when as Expr;
      shown = await show({ value, fields: c.fields });
      expect(kept() !== null).toBe(c.shown === 'kept');
      expect(all(shown.view.host, '.queryBuilder').length > 0).toBe(c.shown === 'lines');
      await shown.again({ value: structuredClone(value), fields: [...c.fields] });
      await act(async () => {
        await i18n.changeLanguage('ar-XB');
      });
      await shown.again();
      expect(shown.seen).toEqual([]);
    });
  }
});

describe('a kept condition', () => {
  const value: Expr = {
    v: 1,
    root: { op: 'ne', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' as never } },
  };

  it('is said in words with the reason and two ways on, and no raw id', async () => {
    shown = await show({ value });
    expect(kept()?.textContent).toContain('Branch is not my main unit');
    expect(kept()?.textContent).toContain(
      'This condition was made elsewhere and cannot be shown as lines. It stays as it is until you replace it.',
    );
    expect(kept()?.textContent).toContain('Somebody without a unit reaches every record');
    expect(byText(shown.view.host, 'Edit as text')).not.toBeNull();
    expect(byText(shown.view.host, 'Replace')).not.toBeNull();
  });

  it('"Replace" asks nothing, starts one empty line, and is incomplete until it is finished', async () => {
    shown = await show({ value });
    await click(byText(shown.view.host, 'Replace'));
    expect(shown.seen).toEqual([{ status: 'incomplete', open: 1 }]);
    expect(all(shown.view.host, '.rule')).toHaveLength(1);
    expect(shown.view.host.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(shown.view.host.querySelector('.rule-fields'));
    await setValue(shown.view.host.querySelector('.rule input.rule-value'), 'Roof');
    expect(shown.seen.at(-1)).toEqual({
      status: 'complete',
      value: { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'Roof' } } },
    });
  });

  it('"Edit as text" refuses what the check refuses, with its reason', async () => {
    shown = await show({
      value,
      check: (raw) => {
        parseRoleCondition(raw);
      },
    });
    await click(byText(shown.view.host, 'Edit as text'));
    const area = shown.view.host.querySelector('textarea') as HTMLTextAreaElement;
    expect(area.value).toBe(JSON.stringify(value, null, 2));
    expect(shown.seen).toEqual([]);
    const bad = { v: 1, root: { op: 'eq', left: { field: BRANCH }, right: { var: 'user.team' } } };
    let reason = '';
    try {
      parseRoleCondition(bad);
    } catch (e) {
      reason = (e as Error).message;
    }
    expect(reason).not.toBe('');
    await setValue(area, JSON.stringify(bad));
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    expect(shown.view.host.querySelector('[role="alert"]')?.textContent).toContain(reason);
    await setValue(area, '{"v":1,');
    expect(shown.seen.at(-1)).toEqual({ status: 'incomplete', open: 1 });
    const good = { v: 1, root: { op: 'eq', left: { field: STATUS }, right: { value: OPEN } } };
    await setValue(area, JSON.stringify(good));
    expect(shown.seen.at(-1)).toEqual({ status: 'complete', value: good });
    expect(shown.view.host.querySelector('[role="alert"]')).toBeNull();
    // The person's own text stays: no other view is chosen while they type.
    expect(shown.view.host.querySelector('textarea')).not.toBeNull();
    await setValue(area, '  ');
    expect(shown.seen.at(-1)).toEqual({ status: 'empty' });
  });

  it('the text view says who a condition reaches, and names its errors', async () => {
    const note = () => shown.view.host.querySelector('[data-slot="condition-reach-all"]');
    shown = await show({ value, errors: ['The server says no.'] });
    await click(byText(shown.view.host, 'Edit as text'));
    const area = shown.view.host.querySelector('textarea') as HTMLTextAreaElement;
    expect(note()?.textContent).toBe('Somebody without a unit reaches every record with this.');
    await setValue(area, JSON.stringify(value).replace('"ne"', '"eq"'));
    expect(note()).toBeNull();
    await setValue(area, JSON.stringify(value));
    expect(note()).not.toBeNull();
    await setValue(area, '{');
    expect(note()).toBeNull();
    const described = (el: Element | null) =>
      document.getElementById(el?.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(described(area)).toContain('This is not accepted');
    expect(described(shown.view.host.querySelector('fieldset'))).toBe('The server says no.');
  });

  it('chooses the view again when a value arrives from outside', async () => {
    shown = await show({ value });
    const lines: Expr = { v: 1, root: { op: 'eq', left: { field: TITLE }, right: { value: 'x' } } };
    await shown.again({ value: lines });
    expect(kept()).toBeNull();
    expect((shown.view.host.querySelector('.rule-value') as HTMLInputElement).value).toBe('x');
    await shown.again({ value });
    expect(kept()).not.toBeNull();
    expect(shown.seen).toEqual([]);
  });

  it('read-only shows words and no control', async () => {
    shown = await show({ value, readOnly: true });
    expect(shown.view.host.textContent).toContain('Branch is not my main unit');
    expect(all(shown.view.host, 'button, input, select, textarea')).toEqual([]);
    await shown.again({ value: undefined });
    expect(shown.view.host.textContent).toContain('No condition.');
  });

  it('shows the errors of the caller under the editor', async () => {
    shown = await show({ errors: ['The server says no.'], fields: FIELDS, names });
    expect(shown.view.host.querySelector('[role="alert"]')?.textContent).toBe(
      'The server says no.',
    );
  });
});
