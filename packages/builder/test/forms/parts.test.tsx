// The errors of a control: an alert around a list. The role on the list itself takes the list away
// from a screen reader, and its items then stand in none (a serious finding of the axe scan).
import { afterEach, expect, it } from 'vitest';
import { ErrorList } from '../../src/forms/parts.tsx';
import { type Mounted, mount } from './helpers.tsx';

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

it('says each error as an item of a list inside the alert, which has the id a control names', async () => {
  mounted = mount();
  await mounted.render(<ErrorList id="name-error" errors={['Too long', 'Not a word']} />);
  const alert = mounted.host.querySelector('[role="alert"]');
  expect(alert?.id).toBe('name-error');
  expect(alert?.tagName).not.toBe('UL');
  const list = alert?.querySelector('ul');
  expect(list?.getAttribute('role')).toBeNull();
  expect([...(list?.children ?? [])].map((li) => `${li.tagName} ${li.textContent}`)).toEqual([
    'LI Too long',
    'LI Not a word',
  ]);
  await mounted.render(<ErrorList id="name-error" errors={[]} />);
  expect(mounted.host.querySelector('[role="alert"]')).toBeNull();
});
